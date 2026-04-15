import { Icon } from "@rivet-gg/icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	memo,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { z } from "zod";
import {
	cn,
	getConfig,
	ShimmerLine,
	Tabs,
	TabsList,
	TabsTrigger,
	WithTooltip,
} from "@/components";
import {
	actorMetadataQueryOptions,
	isVersionAtLeast,
} from "./actor-inspector-context";
import { ActorDetailsLegacy } from "./actor-details-legacy";
import {
	CLOUD_TABS,
	SKELETON_INSPECTOR_TABS,
	useHasManagedPool,
	useShowTabLabels,
} from "./actor-details-shared";
import { ActorDetailsSkeleton } from "./actor-details-skeleton";
import { useDataProvider } from "./data-provider";
import { resolveInspectorTabIcon } from "./inspector-tab-icons";
import type { InspectorTabDescriptor } from "./inspector-tab-registry";
import type { ActorId } from "./queries";
import { useRivetToken } from "./use-rivet-token";

interface ActorDetailsProps {
	actorId: ActorId;
	tab?: string;
	onTabChange?: (tab: string) => void;
}

// Engines below this RivetKit version don't serve the bundled inspector UI
// at `/inspector/ui/`, so the iframe would 404. The dashboard falls back to
// rendering the inspector inline for those actors (the legacy path).
//
// This must be updated to the actual release tag whenever the iframe bundle
// first ships. For development before the first release that includes
// the iframe route, the threshold is high enough to force the legacy path
// in default test setups; override via MSW to verify the iframe path.
export const IFRAME_INSPECTOR_MIN_VERSION = "2.1.7";

/**
 * Dashboard right panel for a selected actor.
 *
 * Fetches the actor's metadata and dispatches between two implementations:
 *
 *   • engines new enough to serve `/inspector/ui/` → render the inspector
 *     inside an iframe (`ActorDetailsIframePath`); the dashboard owns only
 *     the tab strip and lets the iframe own everything else.
 *   • older engines → render the inspector inline in the dashboard
 *     (`ActorDetailsLegacy`); the dashboard mounts ActorInspectorProvider
 *     and the tab components itself.
 *
 * Both paths render the same tab content components — the only thing that
 * differs is where they're hosted.
 */
export const ActorsActorDetails = memo(function ActorsActorDetails({
	actorId,
	tab,
	onTabChange,
}: ActorDetailsProps) {
	const engineUrl = getConfig().apiUrl;
	const rivetToken = useRivetToken();
	const inspectorTokenQuery = useQuery(
		useDataProvider().actorInspectorTokenQueryOptions(actorId),
	);

	const credentials = useMemo(
		() =>
			inspectorTokenQuery.data
				? {
						url: engineUrl,
						inspectorToken: inspectorTokenQuery.data,
						token: rivetToken,
					}
				: null,
		[engineUrl, inspectorTokenQuery.data, rivetToken],
	);

	const metadataQuery = useQuery({
		...actorMetadataQueryOptions({
			actorId,
			// biome-ignore lint/style/noNonNullAssertion: gated by enabled
			credentials: credentials!,
		}),
		enabled: !!credentials,
	});

	// While credentials or metadata are loading, show a skeleton. Once
	// metadata resolves we know which renderer to dispatch.
	if (!credentials || !metadataQuery.data) {
		return (
			<div className="flex flex-col h-full flex-1 min-h-0">
				<ActorDetailsSkeleton shimmer />
			</div>
		);
	}

	const useIframe = isVersionAtLeast(
		metadataQuery.data.version,
		IFRAME_INSPECTOR_MIN_VERSION,
	);

	if (useIframe) {
		return (
			<ActorDetailsIframePath
				actorId={actorId}
				tab={tab}
				onTabChange={onTabChange}
				inspectorToken={credentials.inspectorToken}
				rivetToken={credentials.token}
			/>
		);
	}

	return (
		<ActorDetailsLegacy
			actorId={actorId}
			tab={tab}
			onTabChange={onTabChange}
			inspectorToken={credentials.inspectorToken}
		/>
	);
});

// ---------------------------------------------------------------------------
// Iframe path: dashboard hosts a single iframe pointed at the actor's
// inspector-ui bundle and owns only the tab strip. All inspector RPCs,
// version-specific decoding, and tab content rendering live inside the
// iframe.
// ---------------------------------------------------------------------------

const iframeMessageSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("ready"), v: z.literal(1) }),
	z.object({ type: z.literal("token-refresh-needed"), v: z.literal(1) }),
	z.object({
		type: z.literal("tabs-available"),
		v: z.literal(1),
		tabs: z.array(
			z.object({
				id: z.string(),
				label: z.string(),
				icon: z.string(),
			}),
		),
	}),
]);

const SKELETON_TIMEOUT_MS = 8_000;

function ActorDetailsIframePath({
	actorId,
	tab,
	onTabChange,
	inspectorToken,
	rivetToken,
}: ActorDetailsProps & { inspectorToken: string; rivetToken: string }) {
	const engineUrl = getConfig().apiUrl;
	const queryClient = useQueryClient();
	const dataProvider = useDataProvider();
	const hasManagedPool = useHasManagedPool();

	const iframeRef = useRef<HTMLIFrameElement>(null);
	const [iframeListening, setIframeListening] = useState(false);
	const [bootTimedOut, setBootTimedOut] = useState(false);
	const [inspectorTabs, setInspectorTabs] = useState<InspectorTabDescriptor[]>(
		[],
	);

	useEffect(() => {
		setIframeListening(false);
		setBootTimedOut(false);
		setInspectorTabs([]);
	}, [actorId]);

	const expectedOrigin = useMemo(() => {
		try {
			return new URL(engineUrl).origin;
		} catch {
			return engineUrl;
		}
	}, [engineUrl]);

	const src = useMemo(() => {
		const url = new URL(
			`/gateway/${encodeURIComponent(actorId)}/inspector/ui/`,
			engineUrl,
		);
		url.searchParams.set("actorId", actorId);
		url.searchParams.set("shellOrigin", window.location.origin);
		return url.href;
	}, [actorId, engineUrl]);

	const visibleCloudTabs = useMemo(
		() => CLOUD_TABS.filter((t) => t.shouldShow({ hasManagedPool })),
		[hasManagedPool],
	);

	const inSkeletonMode = inspectorTabs.length === 0;
	const displayedInspectorTabs = inSkeletonMode
		? SKELETON_INSPECTOR_TABS
		: inspectorTabs;

	const displayedTabs = useMemo(() => {
		const inspector = displayedInspectorTabs.map((t) => ({
			kind: "inspector" as const,
			...t,
		}));
		const cloud = visibleCloudTabs.map((t) => ({
			kind: "cloud" as const,
			id: t.id,
			label: t.label,
			icon: t.icon,
		}));
		return [...inspector, ...cloud];
	}, [displayedInspectorTabs, visibleCloudTabs]);

	const activeTabSpec = useMemo(() => {
		if (tab) {
			const match = displayedTabs.find((t) => t.id === tab);
			if (match) return match;
		}
		return displayedTabs[0];
	}, [tab, displayedTabs]);

	const activeInspectorTabId =
		activeTabSpec?.kind === "inspector" ? activeTabSpec.id : undefined;

	const postInit = useCallback(() => {
		if (!iframeListening) return;
		const iframe = iframeRef.current;
		if (!iframe?.contentWindow) return;
		iframe.contentWindow.postMessage(
			{
				type: "init",
				v: 1,
				actorId,
				authToken: inspectorToken,
				rivetToken: rivetToken || undefined,
				activeTab: activeInspectorTabId,
			},
			expectedOrigin,
		);
	}, [
		iframeListening,
		actorId,
		inspectorToken,
		rivetToken,
		expectedOrigin,
		activeInspectorTabId,
	]);

	const postSetActiveTab = useCallback(
		(nextTab: string) => {
			if (!iframeListening) return;
			const iframe = iframeRef.current;
			if (!iframe?.contentWindow) return;
			iframe.contentWindow.postMessage(
				{ type: "set-active-tab", v: 1, tab: nextTab },
				expectedOrigin,
			);
		},
		[iframeListening, expectedOrigin],
	);

	useEffect(() => {
		postInit();
	}, [postInit]);

	useEffect(() => {
		if (!activeInspectorTabId) return;
		postSetActiveTab(activeInspectorTabId);
	}, [activeInspectorTabId, postSetActiveTab]);

	useEffect(() => {
		const onMessage = (event: MessageEvent) => {
			if (event.origin !== expectedOrigin) return;
			if (event.source !== iframeRef.current?.contentWindow) return;
			const parsed = iframeMessageSchema.safeParse(event.data);
			if (!parsed.success) return;
			const msg = parsed.data;
			if (msg.type === "ready") {
				setIframeListening(true);
				setBootTimedOut(false);
				return;
			}
			if (msg.type === "tabs-available") {
				setInspectorTabs(msg.tabs);
				return;
			}
			if (msg.type === "token-refresh-needed") {
				queryClient.invalidateQueries({
					queryKey:
						dataProvider.actorInspectorTokenQueryOptions(actorId)
							.queryKey,
				});
				queryClient.invalidateQueries({
					queryKey: ["publishable-token"],
				});
				queryClient.invalidateQueries({
					queryKey: ["engine-admin-token"],
				});
			}
		};
		window.addEventListener("message", onMessage);
		return () => window.removeEventListener("message", onMessage);
	}, [expectedOrigin, dataProvider, actorId, queryClient]);

	useEffect(() => {
		if (iframeListening) return;
		const t = setTimeout(() => setBootTimedOut(true), SKELETON_TIMEOUT_MS);
		return () => clearTimeout(t);
	}, [iframeListening, src]);

	const showIframe = activeTabSpec?.kind === "inspector" || !activeTabSpec;
	const activeCloudTab =
		activeTabSpec?.kind === "cloud"
			? CLOUD_TABS.find((t) => t.id === activeTabSpec.id)
			: undefined;

	const { ref: tabListRef, showLabels } = useShowTabLabels();

	return (
		<Tabs
			value={activeTabSpec?.id}
			onValueChange={onTabChange}
			className="flex-1 min-h-0 min-w-0 flex flex-col"
		>
			<div className="relative flex justify-between items-center border-b h-[45px]">
				<div className="flex flex-1 items-center h-full w-full min-w-0">
					<div
						ref={tabListRef}
						className="flex-1 min-w-0 overflow-hidden h-full"
					>
						<TabsList className="flex border-none h-full items-end min-w-0 overflow-hidden w-full">
							{displayedTabs.map((t) => (
								<WithTooltip
									key={t.id}
									delayDuration={0}
									disabled={showLabels}
									trigger={
										<TabsTrigger
											value={t.id}
											disabled={inSkeletonMode}
											className={cn(
												"text-xs px-2 py-1 pb-2 min-w-0 shrink gap-1",
												inSkeletonMode && "opacity-60",
											)}
										>
											<Icon
												icon={resolveInspectorTabIcon(t.icon)}
												className="shrink-0"
											/>
											<span
												className={
													showLabels ? "truncate" : "hidden"
												}
											>
												{t.label}
											</span>
										</TabsTrigger>
									}
									content={t.label}
								/>
							))}
						</TabsList>
					</div>
				</div>
				{inSkeletonMode && (
					<ShimmerLine className="absolute bottom-0 left-0 right-0" />
				)}
			</div>
			<div className="relative flex-1 min-h-0">
				<iframe
					ref={iframeRef}
					src={src}
					sandbox="allow-scripts allow-same-origin"
					className="absolute inset-0 w-full h-full border-0 bg-card"
					style={{
						visibility:
							showIframe && iframeListening ? "visible" : "hidden",
					}}
					title={`Inspector for actor ${actorId}`}
				/>
				{showIframe && !iframeListening && (
					<div className="absolute inset-0 flex flex-col items-center justify-center bg-card text-sm text-muted-foreground gap-2 px-4 text-center">
						{bootTimedOut ? (
							<span>
								Inspector UI didn't load. Check that the actor
								is running and reachable.
							</span>
						) : (
							<span>Connecting to inspector…</span>
						)}
					</div>
				)}
				{activeCloudTab && (
					<div className="absolute inset-0 bg-card">
						{activeCloudTab.render(actorId)}
					</div>
				)}
			</div>
		</Tabs>
	);
}

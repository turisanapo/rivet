import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { DeploymentLogs } from "@/components/deployment-logs";
import { features } from "@/lib/features";
import { useCloudNamespaceDataProvider } from "./data-provider";
import type { InspectorTabDescriptor } from "./inspector-tab-registry";
import type { ActorId } from "./queries";

// Shared helpers used by both `ActorDetailsIframePath` (the iframe wrapper)
// and `ActorDetailsLegacy` (the dashboard-rendered fallback). The two paths
// differ in where the inspector runs, but they share the surrounding tab
// strip chrome: the same responsive-label logic, the same cloud-tab
// catalog, the same skeleton tab list while waiting for capabilities.

export const TAB_LABEL_THRESHOLD = 300; /* px */

/**
 * Hides the tab labels (icon-only) when the strip is narrower than
 * `TAB_LABEL_THRESHOLD`. Returns a ref to attach to the strip container.
 */
export function useShowTabLabels() {
	const ref = useRef<HTMLDivElement>(null);
	const [showLabels, setShowLabels] = useState(true);
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const observer = new ResizeObserver(() => {
			setShowLabels(el.offsetWidth >= TAB_LABEL_THRESHOLD);
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, []);
	return { ref, showLabels };
}

/**
 * Cloud-only: returns true when the current namespace has a managed pool
 * (i.e. deployment-logs are available). Always false in self-hosted mode.
 */
export function useHasManagedPool(): boolean {
	if (!features.platform) return false;
	// biome-ignore lint/correctness/useHookAtTopLevel: gated by build constant
	const provider = useCloudNamespaceDataProvider();
	// biome-ignore lint/correctness/useHookAtTopLevel: gated by build constant
	const { data } = useQuery({
		...provider.currentNamespaceHasManagedPoolQueryOptions(),
		staleTime: Infinity,
	});
	return data ?? false;
}

/** Dashboard-side tab (not part of the inspector iframe contract). */
export interface CloudTabSpec {
	id: string;
	label: string;
	icon: string;
	render: (actorId: ActorId) => ReactNode;
	shouldShow: (ctx: { hasManagedPool: boolean }) => boolean;
}

/**
 * Cloud tabs the dashboard renders inline next to the inspector tabs.
 * These do NOT live in the iframe — they use cloud-api directly which is
 * unreachable from the engine origin.
 */
export const CLOUD_TABS: readonly CloudTabSpec[] = [
	{
		id: "deployment-logs",
		label: "Logs",
		icon: "logs",
		shouldShow: (ctx) => ctx.hasManagedPool,
		render: (actorId) => (
			<DeploymentLogs pool="default" filter={`actorId=${actorId}`} />
		),
	},
];

/**
 * Skeleton tab list rendered before the iframe's `tabs-available` arrives
 * (or before the legacy path knows the actor's capabilities). Mirrors what
 * the bundled inspector will eventually advertise so there's no layout
 * shift once real data lands.
 */
export const SKELETON_INSPECTOR_TABS: readonly InspectorTabDescriptor[] = [
	{ id: "workflow", label: "Workflow", icon: "workflow" },
	{ id: "database", label: "Database", icon: "database" },
	{ id: "state", label: "State", icon: "state" },
	{ id: "queue", label: "Queue", icon: "queue" },
	{ id: "connections", label: "Connections", icon: "plug" },
	{ id: "console", label: "Console", icon: "terminal" },
	{ id: "metadata", label: "Metadata", icon: "tag" },
];

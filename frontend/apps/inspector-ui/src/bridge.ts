import { z } from "zod";

// PostMessage protocol between the dashboard shell and this iframe.
//
// The iframe renders the *content* of the currently active inspector tab.
// The dashboard owns the tab strip — it tells the iframe which tab to show
// via `init` (initial) and `set-active-tab` (subsequent switches), and the
// iframe tells the dashboard which tabs are available for this actor via
// `tabs-available` so the strip stays in sync with actor capabilities.
//
// All inspector-protocol concerns (RPC names, payload shapes, feature flags,
// version compatibility) are private to the actor↔iframe pair; only an
// opaque list of `{id, label, icon}` triples crosses the bridge so the
// dashboard can render buttons. New tabs added to a future actor build
// require no dashboard change — they just appear as additional list entries
// (the dashboard's icon registry has a fallback for unknown icon ids).
//
// `v` versions the envelope only. New envelope shapes (e.g. streaming
// responses) get a `v: 2` variant added to the unions below; both peers
// accept any version they recognize.

const inspectorTabSchema = z.object({
	id: z.string(),
	label: z.string(),
	icon: z.string(),
});
export type InspectorTabDescriptor = z.infer<typeof inspectorTabSchema>;

const v1Init = z.object({
	type: z.literal("init"),
	v: z.literal(1),
	actorId: z.string(),
	authToken: z.string(),
	rivetToken: z.string().optional(),
	activeTab: z.string().optional(),
});

const v1SetActiveTab = z.object({
	type: z.literal("set-active-tab"),
	v: z.literal(1),
	tab: z.string(),
});

const v1Ready = z.object({
	type: z.literal("ready"),
	v: z.literal(1),
});

const v1TokenRefreshNeeded = z.object({
	type: z.literal("token-refresh-needed"),
	v: z.literal(1),
});

const v1TabsAvailable = z.object({
	type: z.literal("tabs-available"),
	v: z.literal(1),
	tabs: z.array(inspectorTabSchema),
});

export const shellToIframeMessageSchema = z.discriminatedUnion("type", [
	v1Init,
	v1SetActiveTab,
]);
export const iframeToShellMessageSchema = z.discriminatedUnion("type", [
	v1Ready,
	v1TabsAvailable,
	v1TokenRefreshNeeded,
]);

export type ShellToIframeMessage = z.infer<typeof shellToIframeMessageSchema>;
export type IframeToShellMessage = z.infer<typeof iframeToShellMessageSchema>;

export type InitMessage = z.infer<typeof v1Init>;
export type SetActiveTabMessage = z.infer<typeof v1SetActiveTab>;
export type TabsAvailableMessage = z.infer<typeof v1TabsAvailable>;

export const PROTOCOL_VERSION = 1;

export const SHELL_ORIGIN_PARAM = "shellOrigin";
export const ACTOR_ID_PARAM = "actorId";

// Returns the trusted shell origin for this iframe, or null if no shellOrigin
// was provided in the URL (same-origin shell case).
export function getTrustedShellOrigin(): string | null {
	const param = new URLSearchParams(window.location.search).get(
		SHELL_ORIGIN_PARAM,
	);
	if (!param) return null;
	try {
		return new URL(param).origin;
	} catch {
		return null;
	}
}

export function getInitialActorId(): string | null {
	return new URLSearchParams(window.location.search).get(ACTOR_ID_PARAM);
}

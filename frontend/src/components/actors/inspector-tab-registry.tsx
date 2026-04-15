import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { ActorConfigTab } from "./actor-config-tab";
import { ActorConnectionsTab } from "./actor-connections-tab";
import { ActorDatabaseTab } from "./actor-db-tab";
import { useActorInspector } from "./actor-inspector-context";
import { ActorQueueTab } from "./actor-queue-tab";
import { ActorStateTab } from "./actor-state-tab";
import { ActorConsoleFull } from "./console/actor-console";
import type { ActorId } from "./queries";
import { ActorWorkerContextProvider } from "./worker/actor-worker-context";
import { ActorWorkflowTab } from "./workflow/actor-workflow-tab";

// Public descriptor crossed over the postMessage bridge by the iframe.
export type InspectorTabDescriptor = {
	id: string;
	label: string;
	icon: string;
};

// Capability snapshot the registry consults to decide which tabs are
// available for the currently connected actor. Sourced from the inspector
// context once the WS Init message has populated the relevant queries.
type ActorCapabilities = {
	isWorkflowEnabled: boolean;
	isDatabaseEnabled: boolean;
	isStateEnabled: boolean;
	isQueueSupported: boolean;
};

interface TabRegistration {
	descriptor: InspectorTabDescriptor;
	available: (caps: ActorCapabilities) => boolean;
	render: (actorId: ActorId) => ReactNode;
}

// Tab list — preserved order matches the dashboard tab strip. Adding a new
// inspector tab here automatically advertises it to the dashboard (in the
// iframe path) and renders it inline (in the legacy path).
export const INSPECTOR_TAB_REGISTRATIONS: readonly TabRegistration[] = [
	{
		descriptor: { id: "workflow", label: "Workflow", icon: "workflow" },
		available: (caps) => caps.isWorkflowEnabled,
		render: (actorId) => <ActorWorkflowTab actorId={actorId} />,
	},
	{
		descriptor: { id: "database", label: "Database", icon: "database" },
		available: (caps) => caps.isDatabaseEnabled,
		render: (actorId) => <ActorDatabaseTab actorId={actorId} />,
	},
	{
		descriptor: { id: "state", label: "State", icon: "state" },
		available: (caps) => caps.isStateEnabled,
		render: (actorId) => <ActorStateTab actorId={actorId} />,
	},
	{
		descriptor: { id: "queue", label: "Queue", icon: "queue" },
		available: (caps) => caps.isQueueSupported,
		render: (actorId) => <ActorQueueTab actorId={actorId} />,
	},
	{
		descriptor: { id: "connections", label: "Connections", icon: "plug" },
		available: () => true,
		render: (actorId) => <ActorConnectionsTab actorId={actorId} />,
	},
	{
		descriptor: { id: "console", label: "Console", icon: "terminal" },
		available: () => true,
		render: (actorId) => (
			<ActorWorkerContextProvider actorId={actorId}>
				<ActorConsoleFull actorId={actorId} />
			</ActorWorkerContextProvider>
		),
	},
	{
		descriptor: { id: "metadata", label: "Metadata", icon: "tag" },
		available: () => true,
		render: (actorId) => <ActorConfigTab actorId={actorId} />,
	},
] as const;

/**
 * Returns the descriptors of all inspector tabs available for this actor,
 * filtered by the live capability flags from the inspector context. Returns
 * `null` while the inspector hasn't connected yet — callers should treat
 * that as "don't know yet" rather than "no tabs available".
 *
 * Must be called inside an `ActorInspectorProvider`.
 */
export function useAvailableInspectorTabs(
	actorId: ActorId,
): InspectorTabDescriptor[] | null {
	const inspector = useActorInspector();

	const { data: isWorkflowEnabled = false } = useQuery(
		inspector.actorIsWorkflowEnabledQueryOptions(actorId),
	);
	const { data: isDatabaseEnabled = false } = useQuery(
		inspector.actorDatabaseEnabledQueryOptions(actorId),
	);
	const { data: stateData } = useQuery(
		inspector.actorStateQueryOptions(actorId),
	);
	const isStateEnabled = stateData?.isEnabled ?? false;
	const isQueueSupported = inspector.features.queue.supported;

	const capabilitiesKnown = inspector.isInspectorAvailable;

	return useMemo(() => {
		if (!capabilitiesKnown) return null;
		const caps: ActorCapabilities = {
			isWorkflowEnabled,
			isDatabaseEnabled,
			isStateEnabled,
			isQueueSupported,
		};
		return INSPECTOR_TAB_REGISTRATIONS.filter((t) => t.available(caps)).map(
			(t) => t.descriptor,
		);
	}, [
		capabilitiesKnown,
		isWorkflowEnabled,
		isDatabaseEnabled,
		isStateEnabled,
		isQueueSupported,
	]);
}

/**
 * Renders the active inspector tab's content. Returns `null` if the active
 * tab id isn't in the registry (unknown tab, or no tab selected).
 *
 * Must be called inside an `ActorInspectorProvider`.
 */
export function InspectorTabContent({
	actorId,
	activeTab,
}: {
	actorId: ActorId;
	activeTab: string | undefined;
}) {
	const registration = INSPECTOR_TAB_REGISTRATIONS.find(
		(t) => t.descriptor.id === activeTab,
	);
	if (!registration) return null;
	return (
		<div className="flex flex-col h-full flex-1 min-h-0">
			{registration.render(actorId)}
		</div>
	);
}

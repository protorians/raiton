import type {
    EventEnvelope,
    EventSubscriptionInterface,
    EventTransportCapabilitiesInterface,
    PublishReceiptInterface,
} from "../../../types/events.ts";

export type {
    EventTransportInterface,
    EventTransportCapabilitiesInterface,
    EventSubscriptionInterface,
    EventSubscriptionHandleInterface,
    EventDeliveryInterface,
    EventDeliveryHandlerType,
    TransportStatsInterface,
} from "../../../types/events.ts";

export const MEMORY_TRANSPORT_CAPABILITIES: EventTransportCapabilitiesInterface = {
    fanout: true,
    consumerGroups: false,
    ordering: "key",
    delay: true,
    replay: true,
    deadLetter: true,
};

export const REDIS_TRANSPORT_CAPABILITIES: EventTransportCapabilitiesInterface = {
    fanout: true,
    consumerGroups: true,
    ordering: "key",
    delay: false,
    replay: true,
    deadLetter: true,
};

export const RABBITMQ_TRANSPORT_CAPABILITIES: EventTransportCapabilitiesInterface = {
    fanout: true,
    consumerGroups: true,
    ordering: "key",
    delay: true,
    replay: false,
    deadLetter: true,
};

export const QUEUE_TRANSPORT_CAPABILITIES: EventTransportCapabilitiesInterface = {
    fanout: false,
    consumerGroups: false,
    ordering: "none",
    delay: false,
    replay: false,
    deadLetter: false,
};

export function subscriptionId(subscription: EventSubscriptionInterface): string {
    return subscription.id
        || `${subscription.subscriber}:${subscription.queue}:${subscription.group ?? "broadcast"}`;
}

/** Does a subscription event pattern (`name` or `name@version` or `*`) match? */
export function eventMatches(pattern: string, envelope: Pick<EventEnvelope, "name" | "version">): boolean {
    if (pattern === "*" || pattern === envelope.name) return true;
    return pattern === `${envelope.name}@${envelope.version}`;
}

export function subscriptionMatches(
    events: string[],
    envelope: Pick<EventEnvelope, "name" | "version">,
): boolean {
    return events.some(pattern => eventMatches(pattern, envelope));
}

export function acceptedReceipt(
    envelope: EventEnvelope,
    transport: string,
): PublishReceiptInterface {
    return {
        id: envelope.id,
        name: envelope.name,
        version: envelope.version,
        transport,
        acceptedAt: new Date().toISOString(),
    };
}

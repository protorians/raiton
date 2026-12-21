import type { EventDefinition, EventEnvelope, EventPayload } from "../../types/events.ts";
import type { CqrsContextInterface } from "../../types/cqrs.ts";
import type { OutboxStoreInterface } from "../../types/events.ts";

export interface CqrsEventPublisherOptions {
    correlationId?: string;
    causationId?: string;
    /** Write to the outbox instead of publishing immediately. */
    outbox?: boolean;
}

/**
 * Publish a domain event after a handler. Correlation and causation are
 * propagated so the event graph remains inspectable (spec 009 T020).
 */
export async function publishDomainEvent<E extends EventDefinition<any>>(
    event: E,
    payload: EventPayload<E>,
    context: CqrsContextInterface,
    options: CqrsEventPublisherOptions = {},
): Promise<void> {
    const { EventBus } = await import("../events/bus.ts");
    const bus = EventBus.current;
    await bus.publish(event, payload, {
        correlationId: options.correlationId ?? context.correlationId,
        causationId: options.causationId ?? context.id,
    });
}

/**
 * Outbox hook. When `outbox` is enabled the application supplies a store; this
 * helper keeps the event consistent with the handler result and never silently
 * drops a failed publication.
 */
export async function enqueueDomainEvent<E extends EventDefinition<any>>(
    event: E,
    payload: EventPayload<E>,
    context: CqrsContextInterface,
    store: OutboxStoreInterface,
): Promise<EventEnvelope> {
    const envelope = event.create(payload, {
        correlationId: context.correlationId,
        causationId: context.id,
    });
    await store.enqueue({
        id: envelope.id,
        envelope,
        status: "pending",
        attempts: 0,
        createdAt: new Date().toISOString(),
    });
    return envelope;
}

export class MemoryCqrsResultStore {
    private receipts = new Map<string, import("../../types/cqrs.ts").CqrsAsyncReceiptInterface>();

    async get(id: string) {
        return this.receipts.get(id);
    }

    async set(receipt: import("../../types/cqrs.ts").CqrsAsyncReceiptInterface) {
        this.receipts.set(receipt.id, receipt);
    }

    async delete(id: string) {
        this.receipts.delete(id);
    }

    clear() {
        this.receipts.clear();
    }
}

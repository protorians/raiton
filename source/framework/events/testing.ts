import { EventBus } from "../../core/events/bus.ts";
import { EventBusManager } from "../../core/events/manager.ts";
import { compileEventSubscriber } from "../../core/events/builder.ts";
import { registerEventDefinition } from "../../core/events/registry.ts";
import { resetEventClock, setEventClock } from "../../core/events/retry.ts";
import type {
    DeadLetterRecordInterface,
    EventDefinition,
    EventEnvelope,
    EventHarnessInterface,
    EventHarnessOptionsInterface,
    EventPayload,
    PublishOptionsInterface,
    PublishReceiptInterface,
} from "../../types/events.ts";

/**
 * In-memory harness for subscriber tests. It never contacts a broker.
 *
 * @example
 * ```ts
 * const harness = createEventHarness({subscribers: [UserEvents]});
 * await harness.publish(UserCreated, {userId: "u1"});
 * await harness.drain();
 * expect(harness.handled("user.created")).toHaveLength(1);
 * ```
 */
export function createEventHarness(options: EventHarnessOptionsInterface = {}): EventHarnessInterface {
    let ready = false;
    let preparing: Promise<void> | undefined;

    const ensure = async (): Promise<void> => {
        if (ready) return;
        if (preparing) return preparing;
        preparing = (async () => {
            await EventBusManager.reset();
            if (options.clock) setEventClock(options.clock);
            const manager = EventBusManager.current;
            if (options.outboxStore) manager.registerOutboxStore(options.outboxStore);
            if (options.idempotencyStore) manager.registerIdempotencyStore("harness", options.idempotencyStore);
            manager.configure({
                enabled: true,
                failFast: true,
                defaultTransport: "memory",
                ...(options.config ?? {}),
                retry: {
                    attempts: 0,
                    backoff: "fixed",
                    baseDelayMs: 0,
                    maxDelayMs: 0,
                    jitter: false,
                    ...(options.config?.retry ?? {}),
                },
            });
            for (const contract of options.contracts ?? []) registerEventDefinition(contract);
            for (const subscriber of options.subscribers ?? []) {
                await compileEventSubscriber(subscriber, { origin: "scan" });
            }
            await manager.start();
            ready = true;
        })().finally(() => {
            preparing = undefined;
        });
        return preparing;
    };

    const facade: Partial<EventBus> = {
        publish: (async (...args: any[]) => {
            await ensure();
            return (EventBus.current.publish as any)(...args);
        }) as EventBus["publish"],
        publishByName: (async (...args: any[]) => {
            await ensure();
            return (EventBus.current.publishByName as any)(...args);
        }) as EventBus["publishByName"],
        publishEnvelope: (async (...args: any[]) => {
            await ensure();
            return (EventBus.current.publishEnvelope as any)(...args);
        }) as EventBus["publishEnvelope"],
        publishMany: (async (...args: any[]) => {
            await ensure();
            return (EventBus.current.publishMany as any)(...args);
        }) as EventBus["publishMany"],
        publishLater: (async (...args: any[]) => {
            await ensure();
            return (EventBus.current.publishLater as any)(...args);
        }) as EventBus["publishLater"],
        publishLocal: (async (...args: any[]) => {
            await ensure();
            return (EventBus.current.publishLocal as any)(...args);
        }) as EventBus["publishLocal"],
    };

    return {
        get bus(): EventBus {
            return facade as EventBus;
        },
        get manager(): EventBusManager {
            return EventBusManager.current;
        },
        async publish<E extends EventDefinition<any>>(
            event: E,
            payload: EventPayload<E>,
            publishOptions: PublishOptionsInterface = {},
        ): Promise<PublishReceiptInterface> {
            await ensure();
            return EventBus.current.publish(event, payload, publishOptions);
        },
        async publishLocal<E extends EventDefinition<any>>(
            event: E,
            payload: EventPayload<E>,
            publishOptions: PublishOptionsInterface = {},
        ): Promise<PublishReceiptInterface> {
            await ensure();
            return EventBus.current.publishLocal(event, payload, publishOptions);
        },
        async drain(timeoutMs?: number): Promise<void> {
            await ensure();
            await EventBusManager.current.drain(timeoutMs);
        },
        received(name?: string): EventEnvelope[] {
            return EventBusManager.current.getReceivedEnvelopes(name);
        },
        handled(name?: string): EventEnvelope[] {
            return EventBusManager.current.getHandledEnvelopes(name);
        },
        dlq(): DeadLetterRecordInterface[] {
            return EventBusManager.current.deadLetters.list();
        },
        async reset(): Promise<void> {
            const manager = EventBusManager.current;
            await manager.stop();
            manager.resetRecords();
            manager.deadLetters.reset();
            ready = false;
            await ensure();
        },
        async stop(): Promise<void> {
            resetEventClock();
            await EventBusManager.current.stop();
            ready = false;
        },
    };
}

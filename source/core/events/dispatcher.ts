import { Logger } from "@protorians/logger";
import type {
    EventDefinition,
    EventDeliveryInterface,
    EventHandlerRegistrationInterface,
    EventRuntimeConfigInterface,
    EventSubscriberRegistrationInterface,
    NackOptionsInterface,
} from "../../types/events.ts";
import type { EventTransportInterface } from "../../types/events.ts";
import { EventError } from "./errors.ts";
import {
    createEventContext,
    assertEnvelopeSize,
    resolveOrderingKey,
    currentTraceparent,
    createEventEnvelope,
} from "./context.ts";
import { runWithEventCorrelation } from "./correlation.ts";
import { getEventDefinition } from "./registry.ts";
import { resolveRetryPolicy, retryDelay, waitDelay, withTimeout } from "./retry.ts";
import { idempotencyKey } from "./idempotency.ts";
import type { DeadLetterQueue } from "./dlq.ts";
import { createDeadLetterRecord } from "./dlq.ts";
import type { IdempotencyStoreInterface } from "../../types/events.ts";
import type { EventMiddlewarePipeline } from "./pipeline.ts";
import { metrics } from "../../framework/observability/metrics.ts";
import { parseTraceparent, withSpan } from "../../framework/observability/trace.ts";

export interface EventSubscriberRuntimeInterface {
    name: string;
    registration: EventSubscriberRegistrationInterface;
    instance: any;
    handlers: EventHandlerRegistrationInterface[];
    options: EventSubscriberRegistrationInterface["metadata"]["options"];
    transport: string;
    status: "active" | "paused" | "error" | "draining";
}

export interface EventDispatcherHost {
    readonly config: EventRuntimeConfigInterface;
    readonly deadLetters: DeadLetterQueue;
    readonly metadata?: IdempotencyStoreInterface;
    readonly pipeline: EventMiddlewarePipeline;
    readonly metricsEnabled: boolean;
    increment(name: string, labels?: Record<string, string | number | boolean | undefined>, value?: number): void;
    observe(name: string, value: number, labels?: Record<string, string | number | boolean | undefined>): void;
    publishEnvelope(
        envelope: import("../../types/events.ts").EventEnvelope,
        options?: import("../../types/events.ts").PublishOptionsInterface,
    ): Promise<import("../../types/events.ts").PublishReceiptInterface>;
    transportFor(name: string): EventTransportInterface | undefined;
    idempotencyFor(subscriber: string): IdempotencyStoreInterface | undefined;
    recordReceived?(subscriber: string, envelope: import("../../types/events.ts").EventEnvelope): void;
    recordHandled?(subscriber: string, envelope: import("../../types/events.ts").EventEnvelope): void;
}

function handlerMatches(handler: EventHandlerRegistrationInterface, name: string, version: number): boolean {
    if (handler.eventName !== name) return false;
    return handler.eventVersion === undefined || handler.eventVersion === version;
}

function errorRecord(error: unknown): { name: string; message: string; stack?: string } {
    const value = error as any;
    return {
        name: value?.name ?? "Error",
        message: value?.message ?? String(error),
        ...(value?.stack ? { stack: String(value.stack) } : {}),
    };
}

/**
 * Validates deliveries, runs middlewares and handlers, applies retries,
 * idempotency, ordering, ack/nack and dead-lettering.
 */
export class EventDispatcher {
    private readonly chains = new Map<string, Promise<void>>();

    constructor(private readonly host: EventDispatcherHost) {}

    async handle(runtime: EventSubscriberRuntimeInterface, delivery: EventDeliveryInterface): Promise<void> {
        const envelope = delivery.envelope;
        const transport = this.host.transportFor(runtime.transport);
        if (!transport) {
            Logger.warn(`[events] no transport "${runtime.transport}" for subscriber "${runtime.name}"`);
            return;
        }
        this.host.recordReceived?.(runtime.name, envelope);

        const definition = getEventDefinition(envelope.name, envelope.version);
        const matching = runtime.handlers
            .filter((handler) => handlerMatches(handler, envelope.name, envelope.version))
            .sort((left, right) => left.priority - right.priority);

        if (!matching.length) {
            if (definition) {
                this.host.increment("events_version_ignored_total", {
                    event: envelope.name,
                    version: envelope.version,
                    subscriber: runtime.name,
                });
            } else {
                this.host.increment("events_unknown_total", { event: envelope.name, subscriber: runtime.name });
                Logger.warn(`[events] unknown event "${envelope.name}" delivered to "${runtime.name}"`);
            }
            await this.quarantine(
                runtime,
                delivery,
                new EventError("EVENT_UNKNOWN", {
                    event: envelope.name,
                    subscriber: runtime.name,
                }),
                false,
            );
            return;
        }

        let payload: unknown = envelope.payload;
        if (definition) {
            try {
                assertEnvelopeSize(envelope, this.host.config.payloadLimitBytes);
                const parsed = await definition.parse(envelope);
                payload = parsed.payload;
            } catch (error: any) {
                this.host.increment("events_failed_total", {
                    event: envelope.name,
                    subscriber: runtime.name,
                    reason: error?.code ?? "validation",
                });
                await this.quarantine(runtime, delivery, error, true);
                return;
            }
        }

        const orderingKey = this.orderingKey(runtime, envelope);
        const execute = () => this.process(runtime, transport, delivery, definition, payload, matching);
        if (orderingKey) {
            await this.runOrdered(orderingKey, execute);
        } else {
            await execute();
        }
    }

    private orderingKey(
        runtime: EventSubscriberRuntimeInterface,
        envelope: import("../../types/events.ts").EventEnvelope,
    ) {
        for (const handler of runtime.handlers) {
            const value = handler.options.orderingKey ?? runtime.options.orderingKey;
            const key = resolveOrderingKey(value, envelope);
            if (key) return key;
        }
        return undefined;
    }

    private runOrdered(key: string, callable: () => Promise<void>): Promise<void> {
        const previous = this.chains.get(key) ?? Promise.resolve();
        const next = previous.catch(() => undefined).then(callable);
        this.chains.set(key, next);
        void next
            .finally(() => {
                if (this.chains.get(key) === next) this.chains.delete(key);
            })
            .catch(() => undefined);
        return next;
    }

    private async process(
        runtime: EventSubscriberRuntimeInterface,
        transport: EventTransportInterface,
        delivery: EventDeliveryInterface,
        definition: EventDefinition<any> | undefined,
        payload: unknown,
        handlers: EventHandlerRegistrationInterface[],
    ): Promise<void> {
        const envelope = delivery.envelope;
        const started = performance.now();
        const subscriberOptions = runtime.options;

        const idempotencyEnabled = subscriberOptions.idempotency ?? this.host.config.idempotency.enabled;
        const store = idempotencyEnabled ? this.host.idempotencyFor(runtime.name) : undefined;
        const key = idempotencyKey(envelope.name, envelope.id, runtime.name);
        if (store) {
            const ttl =
                typeof subscriberOptions.idempotency === "object"
                    ? (subscriberOptions.idempotency.ttlMs ?? this.host.config.idempotency.ttlMs)
                    : this.host.config.idempotency.ttlMs;
            const status = await store.begin(key, ttl);
            if (status === "duplicate") {
                this.host.increment("events_duplicate_total", { event: envelope.name, subscriber: runtime.name });
                await transport.ack(delivery);
                return;
            }
            if (status === "in-progress") {
                this.host.increment("events_duplicate_total", { event: envelope.name, subscriber: runtime.name });
                await transport.nack(delivery, { requeue: true, delayMs: 500, reason: "in-progress" });
                return;
            }
        }

        const parent = parseTraceparent(envelope.traceparent);
        const spanName = `event.handle ${envelope.name}`;
        try {
            await withSpan(
                spanName,
                async (span) => {
                    span.setAttribute("event.id", envelope.id);
                    span.setAttribute("event.name", envelope.name);
                    span.setAttribute("event.version", envelope.version);
                    span.setAttribute("event.subscriber", runtime.name);
                    span.setAttribute("event.transport", transport.name);
                    span.setAttribute("event.attempt", delivery.attempt);

                    await runWithEventCorrelation(
                        {
                            correlationId: envelope.correlationId,
                            causationId: envelope.id,
                            traceparent: currentTraceparent(),
                            eventId: envelope.id,
                            eventName: envelope.name,
                            subscriber: runtime.name,
                        },
                        async () => {
                            await this.host.pipeline.run(
                                this.contextFor(runtime, transport, delivery, payload, handlers[0]),
                                async () => {
                                    for (const handler of handlers) {
                                        await this.executeHandler(
                                            runtime,
                                            transport,
                                            delivery,
                                            definition,
                                            payload,
                                            handler,
                                        );
                                    }
                                },
                            );
                        },
                    );
                },
                parent ? { parent } : {},
            );
        } catch (error: any) {
            this.host.increment("events_failed_total", {
                event: envelope.name,
                subscriber: runtime.name,
                reason: error?.code ?? "handler",
            });
            if (store) await store.release(key);
            await this.quarantine(runtime, delivery, error, true);
            return;
        }

        if (store) {
            const ttl =
                typeof subscriberOptions.idempotency === "object"
                    ? (subscriberOptions.idempotency.ttlMs ?? this.host.config.idempotency.ttlMs)
                    : this.host.config.idempotency.ttlMs;
            await store.complete(key, ttl);
        }

        this.host.increment("events_consumed_total", {
            event: envelope.name,
            subscriber: runtime.name,
            transport: transport.name,
        });
        this.host.observe("event_handler_duration_seconds", (performance.now() - started) / 1000, {
            event: envelope.name,
            subscriber: runtime.name,
            status: "ok",
        });
        if ((subscriberOptions.ack ?? "auto") === "auto") {
            await transport.ack(delivery);
        }
        this.host.recordHandled?.(runtime.name, envelope);
        Logger.debug(
            `[events] handled ${envelope.name}@${envelope.version} ` +
                `event_id=${envelope.id} subscriber=${runtime.name} transport=${transport.name}`,
        );
    }

    private async executeHandler(
        runtime: EventSubscriberRuntimeInterface,
        transport: EventTransportInterface,
        delivery: EventDeliveryInterface,
        definition: EventDefinition<any> | undefined,
        payload: unknown,
        handler: EventHandlerRegistrationInterface,
    ): Promise<void> {
        const options = { ...runtime.options, ...handler.options };
        const policy = resolveRetryPolicy(options.retry ?? this.host.config.retry);
        const timeout = options.timeout;
        let attempt = delivery.attempt;

        for (let retry = 0; ; retry++) {
            const controller = new AbortController();
            const context = createEventContext({
                delivery,
                subscriber: runtime.name,
                envelope: delivery.envelope,
                payload,
                attempt,
                transport: transport.name,
                signal: controller.signal,
                ack: () => transport.ack(delivery),
                nack: (nackOptions?: NackOptionsInterface) => transport.nack(delivery, nackOptions),
                extendLease: (ttlMs: number) => transport.extend?.(delivery, ttlMs) ?? Promise.resolve(),
                publish: (event, eventPayload, publishOptions) =>
                    this.host.publishEnvelope(
                        createEventEnvelope(event, eventPayload, {
                            ...(publishOptions ?? {}),
                            correlationId: publishOptions?.correlationId ?? delivery.envelope.correlationId,
                            causationId: publishOptions?.causationId ?? delivery.envelope.id,
                        }),
                        publishOptions,
                    ),
            });

            try {
                const result = withTimeout(
                    handler.handler(context),
                    timeout,
                    `Event handler ${handler.propertyKey} timed out`,
                );
                const abortTimer = timeout
                    ? setTimeout(
                          () => controller.abort(new Error(`Event handler timed out after ${timeout}ms`)),
                          timeout,
                      )
                    : undefined;
                if (abortTimer && typeof (abortTimer as any).unref === "function") (abortTimer as any).unref();
                try {
                    await result;
                } finally {
                    if (abortTimer) clearTimeout(abortTimer);
                }
                return;
            } catch (error: any) {
                if (retry >= policy.attempts) {
                    delivery.attempt = attempt;
                    throw new EventError("EVENT_RETRY_EXHAUSTED", {
                        message: `Event ${delivery.envelope.name} failed after ${retry + 1} attempt(s) in "${runtime.name}.${handler.propertyKey}": ${error?.message ?? error}`,
                        cause: error,
                        event: delivery.envelope.name,
                        subscriber: runtime.name,
                        transport: transport.name,
                    });
                }
                attempt += 1;
                this.host.increment("events_retried_total", {
                    event: delivery.envelope.name,
                    subscriber: runtime.name,
                });
                const delay = retryDelay(policy, retry + 1);
                Logger.warn(
                    `[events] retry ${retry + 1}/${policy.attempts} for ${delivery.envelope.name} ` +
                        `subscriber=${runtime.name} handler=${handler.propertyKey} delay=${delay}ms: ${error?.message ?? error}`,
                );
                await waitDelay(delay);
            }
        }
    }

    private contextFor(
        runtime: EventSubscriberRuntimeInterface,
        transport: EventTransportInterface,
        delivery: EventDeliveryInterface,
        payload: unknown,
        handler: EventHandlerRegistrationInterface,
    ) {
        const controller = new AbortController();
        return createEventContext({
            delivery,
            subscriber: runtime.name,
            envelope: delivery.envelope,
            payload,
            attempt: delivery.attempt,
            transport: transport.name,
            signal: controller.signal,
            ack: () => transport.ack(delivery),
            nack: (options?: NackOptionsInterface) => transport.nack(delivery, options),
            extendLease: (ttlMs: number) => transport.extend?.(delivery, ttlMs) ?? Promise.resolve(),
            publish: (event, eventPayload, options) =>
                this.host.publishEnvelope(
                    createEventEnvelope(event, eventPayload, {
                        ...(options ?? {}),
                        correlationId: options?.correlationId ?? delivery.envelope.correlationId,
                        causationId: options?.causationId ?? delivery.envelope.id,
                    }),
                    options,
                ),
        });
    }

    private async quarantine(
        runtime: EventSubscriberRuntimeInterface,
        delivery: EventDeliveryInterface,
        error: unknown,
        deadLetter: boolean,
    ): Promise<void> {
        const transport = this.host.transportFor(runtime.transport);
        const options = runtime.options;
        const dlq = options.dlq ?? this.host.config.dlq.enabled;
        if (deadLetter && dlq) {
            try {
                this.host.deadLetters.add(
                    createDeadLetterRecord({
                        envelope: delivery.envelope,
                        subscriber: runtime.name,
                        transport: runtime.transport,
                        error,
                        attempts: delivery.attempt,
                        includeStack: process.env.NODE_ENV !== "production",
                    }),
                );
                this.host.increment("events_dlq_total", {
                    event: delivery.envelope.name,
                    subscriber: runtime.name,
                });
            } catch (dlqError: any) {
                throw new EventError("EVENT_DLQ_UNAVAILABLE", {
                    message: `Failed to write ${delivery.envelope.id} to the DLQ: ${dlqError?.message ?? dlqError}`,
                    cause: dlqError,
                    event: delivery.envelope.name,
                    subscriber: runtime.name,
                });
            }
        }
        this.host.observe("event_handler_duration_seconds", 0, {
            event: delivery.envelope.name,
            subscriber: runtime.name,
            status: "error",
        });
        const errorValue: any = error;
        Logger.error(
            `[events] ${deadLetter ? "rejected" : "quarantined"} ${delivery.envelope.name} ` +
                `event_id=${delivery.envelope.id} subscriber=${runtime.name}: ${errorValue?.message ?? error}`,
        );
        await transport?.nack(delivery, {
            requeue: false,
            deadLetter: Boolean(dlq),
            reason: errorValue?.code ?? "handler-error",
        });
    }
}

export { metrics };

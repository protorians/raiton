import type { TSchema } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";
import type { ConstructorType } from "./contruct.ts";
import type { Logger } from "@protorians/logger";

/**
 * Event-driven runtime types (spec 005).
 *
 * The runtime is opt-in: without a contract or a subscriber nothing is
 * connected, allocated or scheduled on the request hot path.
 */

export type EventOrdering = "none" | "key" | "global";

export type EventBackoff = "fixed" | "linear" | "exponential";

export type EventAckMode = "auto" | "manual";

export interface EventRetryPolicyInterface {
    /** Maximum number of retries after the first attempt. @default 3 */
    attempts?: number;
    /** @default 'exponential' */
    backoff?: EventBackoff;
    /** @default 200 */
    baseDelayMs?: number;
    /** @default 30000 */
    maxDelayMs?: number;
    /** @default true */
    jitter?: boolean;
}

export interface EventMetadataInputInterface {
    correlationId?: string;
    causationId?: string;
    traceparent?: string;
    headers?: Record<string, string | undefined>;
    occurredAt?: string;
    id?: string;
    producer?: string;
    payload?: Record<string, unknown>;
}

export interface EventEnvelope<TPayload = unknown> {
    id: string;
    name: string;
    version: number;
    occurredAt: string;
    producer: string;
    correlationId?: string;
    causationId?: string;
    traceparent?: string;
    headers: Record<string, string | undefined>;
    payload: TPayload;
}

export interface EventValidationIssue {
    path: string;
    code: string;
    message: string;
    expected?: string;
    received?: string;
}

export interface EventValidationResult<TPayload = unknown> {
    success: boolean;
    value?: TPayload;
    issues: EventValidationIssue[];
}

export interface EventExample<TPayload = unknown> {
    name: string;
    payload: TPayload;
}

export interface EventDefinition<TPayload = unknown> {
    readonly name: string;
    readonly version: number;
    readonly description?: string;
    readonly schema: TSchema;
    readonly metadataSchema?: TSchema;
    readonly examples?: Array<EventExample<TPayload>>;

    /** Build an envelope without I/O. Payload validation happens in `publish`. */
    create(payload: TPayload, metadata?: EventMetadataInputInterface): EventEnvelope<TPayload>;
    /** Validate an envelope and its payload, then return the normalized value. */
    parse(input: unknown): Promise<EventEnvelope<TPayload>>;
    /** Validate a payload against the contract schema. */
    validate(payload: unknown): Promise<EventValidationResult<TPayload>>;
    /** JSON Schema of the payload, suitable for the manifest and AsyncAPI. */
    jsonSchema(): Record<string, any>;
    /** `name@version` identity used by the registry. */
    readonly key?: string;
}

export type EventPayload<D> = D extends EventDefinition<infer P> ? P : never;

export interface EventRetryResolvedPolicyInterface {
    attempts: number;
    backoff: EventBackoff;
    baseDelayMs: number;
    maxDelayMs: number;
    jitter: boolean;
}

export interface EventIdempotencyOptionsInterface {
    ttlMs?: number;
    store?: string;
}

export interface EventSubscriberOptionsInterface {
    name?: string;
    transport?: string;
    queue?: string;
    group?: string;
    concurrency?: number;
    prefetch?: number;
    maxInFlight?: number;
    retries?: number;
    retry?: EventRetryPolicyInterface | EventRetryResolvedPolicyInterface;
    timeout?: number;
    dlq?: boolean | string;
    idempotency?: boolean | EventIdempotencyOptionsInterface;
    orderingKey?:
        "event-id" | "correlation-id" | "tenant-id" | string | ((envelope: EventEnvelope) => string | undefined);
    ack?: EventAckMode;
    broadcast?: boolean;
    enabled?: boolean;
}

export interface OnEventOptionsInterface extends Partial<EventSubscriberOptionsInterface> {
    filter?: (event: EventEnvelope) => boolean;
    priority?: number;
}

export interface EventHandlerMetadataInterface {
    eventName: string;
    eventVersion?: number;
    propertyKey: string;
    options: OnEventOptionsInterface;
    filter?: (event: EventEnvelope) => boolean;
    priority: number;
}

export interface EventSubscriberMetadataInterface {
    name: string;
    options: EventSubscriberOptionsInterface;
    handlers: EventHandlerMetadataInterface[];
}

export interface EventSubscriberRegistrationInterface {
    name: string;
    construct: ConstructorType;
    metadata: EventSubscriberMetadataInterface;
    instance?: any;
    /** Effective transport, resolved when the runtime starts. */
    transport?: string;
    file?: string;
    origin?: "scan" | "bridge" | "package";
    package?: string;
}

export interface EventHandlerRegistrationInterface {
    subscriber: string;
    eventName: string;
    eventVersion?: number;
    propertyKey: string;
    handler: (context: EventContextInterface<any>) => any;
    options: OnEventOptionsInterface;
    priority: number;
}

export interface NackOptionsInterface {
    requeue?: boolean;
    delayMs?: number;
    reason?: string;
    deadLetter?: boolean;
}

export interface PublishOptionsInterface {
    transport?: string;
    headers?: Record<string, string | undefined>;
    correlationId?: string;
    causationId?: string;
    traceparent?: string;
    delayMs?: number;
    id?: string;
    occurredAt?: string;
    producer?: string;
    outbox?: boolean;
}

export interface PublishReceiptInterface {
    id: string;
    name: string;
    version: number;
    transport: string;
    acceptedAt: string;
}

export interface PublishMessageInterface {
    event: EventDefinition<any>;
    payload: unknown;
    options?: PublishOptionsInterface;
}

export interface EventTransportCapabilitiesInterface {
    fanout: boolean;
    consumerGroups: boolean;
    ordering: EventOrdering;
    delay: boolean;
    replay: boolean;
    deadLetter: boolean;
    maxBatch?: number;
}

export interface EventSubscriptionInterface {
    id: string;
    subscriber: string;
    events: string[];
    queue: string;
    group?: string;
    concurrency: number;
    prefetch?: number;
    maxInFlight?: number;
}

export interface EventDeliveryInterface {
    envelope: EventEnvelope;
    receipt: unknown;
    attempt: number;
    redelivered: boolean;
    transport: string;
}

export type EventDeliveryHandlerType = (delivery: EventDeliveryInterface) => Promise<void> | void;

export interface EventSubscriptionHandleInterface {
    close(): Promise<void>;
    drain(timeoutMs?: number): Promise<void>;
}

export interface TransportStatsInterface {
    connected: boolean;
    queueDepth?: number;
    pending?: number;
    consumers?: number;
    lag?: number;
    reconnects?: number;
}

export interface EventTransportInterface {
    readonly name: string;
    readonly type?: string;
    readonly capabilities: EventTransportCapabilitiesInterface;

    connect(): Promise<void>;
    disconnect(): Promise<void>;
    publish(message: EventEnvelope, options?: PublishOptionsInterface): Promise<PublishReceiptInterface>;
    subscribe(
        subscription: EventSubscriptionInterface,
        handler: EventDeliveryHandlerType,
    ): Promise<EventSubscriptionHandleInterface>;
    ack(delivery: EventDeliveryInterface): Promise<void>;
    nack(delivery: EventDeliveryInterface, options?: NackOptionsInterface): Promise<void>;
    extend?(delivery: EventDeliveryInterface, ttlMs: number): Promise<void>;
    stats?(): Promise<TransportStatsInterface>;
}

export type EventMiddlewareType = (
    context: EventContextInterface<any>,
    next: () => Promise<void>,
) => Promise<void> | void;

export interface EventContextInterface<TPayload = unknown> {
    readonly id: string;
    readonly name: string;
    readonly version: number;
    readonly payload: TPayload;
    readonly envelope: EventEnvelope<TPayload>;
    readonly headers: Readonly<Record<string, string | undefined>>;
    readonly attempt: number;
    readonly subscriber: string;
    readonly transport: string;
    readonly receivedAt: Date;
    readonly signal: AbortSignal;

    ack(): Promise<void>;
    nack(options?: NackOptionsInterface): Promise<void>;
    extendLease(ttlMs: number): Promise<void>;
    publish<E extends EventDefinition<any>>(
        event: E,
        payload: EventPayload<E>,
        options?: PublishOptionsInterface,
    ): Promise<PublishReceiptInterface>;

    readonly logger: Logger;
}

export interface DeadLetterRecordInterface {
    id: string;
    original: EventEnvelope;
    subscriber: string;
    transport: string;
    error: { name: string; message: string; stack?: string };
    attempts: number;
    failedAt: string;
    replayOf?: string;
}

export interface IdempotencyStoreInterface {
    begin(key: string, ttlMs: number): Promise<"acquired" | "duplicate" | "in-progress">;
    complete(key: string, ttlMs?: number): Promise<void>;
    release(key: string): Promise<void>;
    has?(key: string): Promise<boolean>;
}

export type OutboxRecordStatus = "pending" | "claimed" | "sent" | "failed";

export interface OutboxRecordInterface {
    id: string;
    envelope: EventEnvelope;
    status: OutboxRecordStatus;
    attempts: number;
    createdAt: string;
    claimedAt?: string;
    sentAt?: string;
    lastError?: string;
}

export interface OutboxStoreInterface {
    enqueue(record: OutboxRecordInterface): Promise<void>;
    claim(limit: number): Promise<OutboxRecordInterface[]>;
    markSent(id: string): Promise<void>;
    markFailed(id: string, error: string): Promise<void>;
    list?(): Promise<OutboxRecordInterface[]>;
    stats?(): Promise<{ pending: number; sent: number; failed: number }>;
}

export interface EventsRetryConfigInterface extends EventRetryPolicyInterface {}

export interface EventsTransportConfigInterface {
    type: "memory" | "queue" | "redis-streams" | "rabbitmq" | string;
    urlEnv?: string;
    prefix?: string;
    exchange?: string;
    streamMaxLength?: number;
    [key: string]: unknown;
}

export interface EventsConfigInterface {
    enabled?: boolean;
    defaultTransport?: string;
    serviceName?: string;
    defaultConcurrency?: number;
    prefetch?: number;
    maxInFlight?: number;
    payloadLimitBytes?: number;
    failFast?: boolean;

    retry?: EventsRetryConfigInterface;

    dlq?: {
        enabled?: boolean;
        suffix?: string;
    };

    idempotency?: {
        enabled?: boolean;
        ttlMs?: number;
    };

    outbox?: {
        enabled?: boolean;
        intervalMs?: number;
        batchSize?: number;
    };

    shutdown?: {
        drainTimeoutMs?: number;
    };

    transports?: Record<string, EventsTransportConfigInterface>;
}

export interface EventSubscriberInfoInterface {
    name: string;
    events: string[];
    transport: string;
    queue: string;
    group?: string;
    concurrency: number;
    prefetch?: number;
    maxInFlight?: number;
    retries: number;
    retry?: EventRetryResolvedPolicyInterface;
    timeout?: number;
    dlq: boolean;
    idempotency: boolean;
    enabled: boolean;
    status: "active" | "paused" | "error" | "draining";
    file?: string;
    line?: number;
    origin?: "scan" | "bridge" | "package";
    package?: string;
}

export interface EventTransportInfoInterface {
    name: string;
    type: string;
    capabilities: EventTransportCapabilitiesInterface;
    connected: boolean;
}

export interface EventContractInfoInterface {
    name: string;
    version: number;
    description?: string;
    payloadSchema?: Record<string, any>;
    metadataSchema?: Record<string, any>;
    examples?: Array<EventExample<any>>;
    file?: string;
    line?: number;
    origin?: "scan" | "bridge" | "package";
    package?: string;
}

export interface EventCatalogInterface {
    contracts: EventContractInfoInterface[];
    subscribers: EventSubscriberInfoInterface[];
    transports: EventTransportInfoInterface[];
}

export interface EventHealthInterface {
    status: "healthy" | "degraded" | "unhealthy";
    enabled: boolean;
    running: boolean;
    transports: Record<string, TransportStatsInterface & { type: string }>;
    subscribers: {
        active: number;
        paused: number;
        degraded: number;
        total: number;
    };
}

export interface EventRuntimeStatsInterface {
    published: number;
    consumed: number;
    failed: number;
    retried: number;
    dlq: number;
    duplicates: number;
    inFlight: number;
}

export interface EventRuntimeConfigInterface {
    enabled: boolean;
    defaultTransport: string;
    serviceName: string;
    defaultConcurrency: number;
    prefetch: number;
    maxInFlight: number;
    payloadLimitBytes: number;
    failFast: boolean;
    retry: EventRetryResolvedPolicyInterface;
    dlq: { enabled: boolean; suffix: string };
    idempotency: { enabled: boolean; ttlMs: number };
    outbox: { enabled: boolean; intervalMs: number; batchSize: number };
    shutdown: { drainTimeoutMs: number };
    transports: Record<string, EventsTransportConfigInterface>;
}

export interface EventHarnessOptionsInterface {
    subscribers?: ConstructorType[];
    contracts?: EventDefinition<any>[];
    config?: Partial<EventRuntimeConfigInterface>;
    /** Injectable clock, used by retries and delays in tests. */
    clock?: { now(): number; sleep(ms: number): Promise<void> };
    /** Optional outbox store wired into the harness manager. */
    outboxStore?: OutboxStoreInterface;
    /** Optional idempotency store wired into the harness manager. */
    idempotencyStore?: IdempotencyStoreInterface;
}

export interface EventHarnessInterface {
    bus: import("../core/events/bus.ts").EventBus;
    manager: import("../core/events/manager.ts").EventBusManager;
    publish<E extends EventDefinition<any>>(
        event: E,
        payload: EventPayload<E>,
        options?: PublishOptionsInterface,
    ): Promise<PublishReceiptInterface>;
    publishLocal<E extends EventDefinition<any>>(
        event: E,
        payload: EventPayload<E>,
        options?: PublishOptionsInterface,
    ): Promise<PublishReceiptInterface>;
    drain(timeoutMs?: number): Promise<void>;
    received(name?: string): EventEnvelope[];
    handled(name?: string): EventEnvelope[];
    dlq(): DeadLetterRecordInterface[];
    reset(): Promise<void>;
    stop(): Promise<void>;
}

/** Compile-time helper kept exported for generated subscriber code. */
export type EventStatic<S extends TSchema> = Static<S>;

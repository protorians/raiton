import { Injection } from "../injection/index.ts";
import { Logger } from "@protorians/logger";
import { RaitonConfig } from "../config/config.ts";
import { Readiness } from "../../framework/observability/readiness.ts";
import { metrics } from "../../framework/observability/metrics.ts";
import type {
    EventCatalogInterface,
    EventContractInfoInterface,
    EventDefinition,
    EventDeliveryInterface,
    EventEnvelope,
    EventHandlerRegistrationInterface,
    EventHealthInterface,
    EventRuntimeConfigInterface,
    EventRuntimeStatsInterface,
    EventSubscriberInfoInterface,
    EventSubscriberRegistrationInterface,
    EventTransportInfoInterface,
    EventTransportInterface,
    TransportStatsInterface,
    EventsTransportConfigInterface,
    EventsConfigInterface,
    IdempotencyStoreInterface,
    OutboxStoreInterface,
    PublishOptionsInterface,
    PublishReceiptInterface,
    EventMiddlewareType,
} from "../../types/events.ts";
import { EventError } from "./errors.ts";
import { getEventEntries, getEventDefinition } from "./registry.ts";
import {
    getEventSubscriber,
    getEventSubscribers,
    registerEventSubscriber,
    unregisterEventSubscriber,
} from "./metadata.ts";
import { EventDispatcher, type EventDispatcherHost, type EventSubscriberRuntimeInterface } from "./dispatcher.ts";
import { EventMiddlewarePipeline } from "./pipeline.ts";
import { getDeadLetterQueue, type DeadLetterQueue } from "./dlq.ts";
import { MemoryIdempotencyStore } from "./idempotency.ts";
import { OutboxRelay, MemoryOutboxStore, outboxRecord } from "./outbox.ts";
import { MemoryEventTransport } from "./transports/memory.transport.ts";
import { QueueEventTransport } from "./transports/queue.transport.ts";
import { RedisStreamsEventTransport } from "./transports/redis-streams.transport.ts";
import { RabbitMqEventTransport } from "./transports/rabbitmq.transport.ts";
import { subscriptionMatches } from "./transports/transport.ts";
import type { QueueBackendInterface } from "../../types/scheduler.ts";
import { MemoryQueueBackend } from "../scheduler/queue/backend.ts";

function sourceLine(file: string | undefined, needle: string): number | undefined {
    if (!file) return undefined;
    try {
        // Loaded on demand: the manifest/CLI is the only caller, and a static
        // `node:fs` import would slow the framework cold import budget.
        const getBuiltin = (globalThis as any).process?.getBuiltinModule;
        const nodeFs = typeof getBuiltin === "function" ? getBuiltin("fs") : undefined;
        if (!nodeFs?.readFileSync) return undefined;
        const lines = nodeFs.readFileSync(file, "utf-8").split(/\r?\n/);
        const index = lines.findIndex((line: string) => line.includes(`${needle}(`));
        return index >= 0 ? index + 1 : 0;
    } catch {
        return undefined;
    }
}

function envNumber(name: string): number | undefined {
    const value = process.env[name];
    if (value === undefined || value === "") return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

function envBoolean(name: string): boolean | undefined {
    const value = process.env[name];
    if (value === undefined || value === "") return undefined;
    return value === "1" || value.toLowerCase() === "true";
}

function defaults(): EventRuntimeConfigInterface {
    return {
        enabled: true,
        defaultTransport: "memory",
        serviceName: process.env.RAITON_SERVICE_NAME || "raiton",
        defaultConcurrency: 1,
        prefetch: 10,
        maxInFlight: 100,
        payloadLimitBytes: 1_048_576,
        failFast: process.env.NODE_ENV !== "development",
        retry: { attempts: 3, backoff: "exponential", baseDelayMs: 200, maxDelayMs: 30_000, jitter: true },
        dlq: { enabled: true, suffix: ".dlq" },
        idempotency: { enabled: false, ttlMs: 86_400_000 },
        outbox: { enabled: false, intervalMs: 1_000, batchSize: 100 },
        shutdown: { drainTimeoutMs: 15_000 },
        transports: {},
    };
}

export function resolveEventsConfig(
    config: EventsConfigInterface = RaitonConfig.get("events") ?? {},
): EventRuntimeConfigInterface {
    const base = defaults();
    const retry = config.retry ?? {};
    return {
        enabled: envBoolean("RAITON_EVENTS_ENABLED") ?? config.enabled ?? base.enabled,
        defaultTransport: process.env.RAITON_EVENTS_TRANSPORT || config.defaultTransport || base.defaultTransport,
        serviceName: config.serviceName || base.serviceName,
        defaultConcurrency:
            envNumber("RAITON_EVENTS_CONCURRENCY") ?? config.defaultConcurrency ?? base.defaultConcurrency,
        prefetch: config.prefetch ?? base.prefetch,
        maxInFlight: config.maxInFlight ?? base.maxInFlight,
        payloadLimitBytes:
            envNumber("RAITON_EVENTS_PAYLOAD_LIMIT") ?? config.payloadLimitBytes ?? base.payloadLimitBytes,
        failFast: config.failFast ?? base.failFast,
        retry: {
            attempts: retry.attempts ?? base.retry.attempts,
            backoff: retry.backoff ?? base.retry.backoff,
            baseDelayMs: retry.baseDelayMs ?? base.retry.baseDelayMs,
            maxDelayMs: retry.maxDelayMs ?? base.retry.maxDelayMs,
            jitter: retry.jitter ?? base.retry.jitter,
        },
        dlq: {
            enabled: envBoolean("RAITON_EVENTS_DLQ") ?? config.dlq?.enabled ?? base.dlq.enabled,
            suffix: config.dlq?.suffix ?? base.dlq.suffix,
        },
        idempotency: {
            enabled: config.idempotency?.enabled ?? base.idempotency.enabled,
            ttlMs: config.idempotency?.ttlMs ?? base.idempotency.ttlMs,
        },
        outbox: {
            enabled: config.outbox?.enabled ?? base.outbox.enabled,
            intervalMs: config.outbox?.intervalMs ?? base.outbox.intervalMs,
            batchSize: config.outbox?.batchSize ?? base.outbox.batchSize,
        },
        shutdown: {
            drainTimeoutMs: config.shutdown?.drainTimeoutMs ?? base.shutdown.drainTimeoutMs,
        },
        transports: config.transports ?? {},
    };
}

interface EventSubscriptionHandleLike {
    close(): Promise<void>;
    drain(timeoutMs?: number): Promise<void>;
}

interface RuntimeSubscriber extends EventSubscriberRuntimeInterface {
    handle?: EventSubscriptionHandleLike;
    subscriptionId?: string;
}

export interface EventInfrastructureOptions {
    outboxStore?: OutboxStoreInterface;
    idempotencyStore?: IdempotencyStoreInterface;
    deadLetters?: DeadLetterQueue;
}

/**
 * Central runtime: transport registry, subscriber lifecycle, publication
 * routing and health. Only `EventBusManager.current` should be used by apps.
 */
export class EventBusManager implements EventDispatcherHost {
    private static _instance: EventBusManager | null = null;

    static get current(): EventBusManager {
        if (!EventBusManager._instance) EventBusManager._instance = new EventBusManager();
        return EventBusManager._instance;
    }

    static async reset(): Promise<void> {
        const instance = EventBusManager._instance;
        if (instance) await instance.stop().catch(() => undefined);
        EventBusManager._instance = null;
    }

    readonly deadLetters: DeadLetterQueue;
    readonly pipeline = new EventMiddlewarePipeline();
    config: EventRuntimeConfigInterface;
    private readonly subscribers = new Map<string, RuntimeSubscriber>();
    private readonly transports = new Map<string, EventTransportInterface>();
    private readonly idempotencyStores = new Map<string, IdempotencyStoreInterface>();
    private readonly queueBackends = new Map<string, QueueBackendInterface>();
    private readonly connectedTransports = new Set<string>();
    private memory?: MemoryEventTransport;
    private idempotency?: IdempotencyStoreInterface;
    private outboxStore?: OutboxStoreInterface;
    private outboxRelay?: OutboxRelay;
    private _running = false;
    private readonly receivedEnvelopes: Array<{ subscriber: string; envelope: EventEnvelope }> = [];
    private readonly handledEnvelopes: Array<{ subscriber: string; envelope: EventEnvelope }> = [];
    private counters: EventRuntimeStatsInterface = {
        published: 0,
        consumed: 0,
        failed: 0,
        retried: 0,
        dlq: 0,
        duplicates: 0,
        inFlight: 0,
    };
    private readonly dispatcher = new EventDispatcher(this);

    constructor(infrastructure: EventInfrastructureOptions = {}) {
        this.config = resolveEventsConfig();
        this.deadLetters = infrastructure.deadLetters ?? getDeadLetterQueue();
        this.outboxStore = infrastructure.outboxStore;
        this.idempotency = infrastructure.idempotencyStore;
        this.memory = new MemoryEventTransport("memory");
        this.transports.set("memory", this.memory);
    }

    get running(): boolean {
        return this._running;
    }

    get metricsEnabled(): boolean {
        const mode = RaitonConfig.getObservability?.().mode ?? "off";
        return mode === "metrics" || mode === "all";
    }

    get enabled(): boolean {
        return this.config.enabled;
    }

    get outbox(): OutboxStoreInterface | undefined {
        return this.outboxStore;
    }

    configure(config: Partial<EventRuntimeConfigInterface>): this {
        this.config = {
            ...this.config,
            ...config,
            retry: { ...this.config.retry, ...(config.retry ?? {}) },
            dlq: { ...this.config.dlq, ...(config.dlq ?? {}) },
            idempotency: { ...this.config.idempotency, ...(config.idempotency ?? {}) },
            outbox: { ...this.config.outbox, ...(config.outbox ?? {}) },
            shutdown: { ...this.config.shutdown, ...(config.shutdown ?? {}) },
            transports: { ...this.config.transports, ...(config.transports ?? {}) },
        };
        return this;
    }

    configureFromProject(): this {
        return this.configure(resolveEventsConfig());
    }

    registerTransport(name: string, transport: EventTransportInterface): this {
        this.transports.set(name, transport);
        return this;
    }

    getTransport(name: string): EventTransportInterface | undefined {
        return this.transports.get(name);
    }

    registerQueueBackend(name: string, backend: QueueBackendInterface): this {
        this.queueBackends.set(name, backend);
        return this;
    }

    registerOutboxStore(store: OutboxStoreInterface): this {
        this.outboxStore = store;
        return this;
    }

    registerIdempotencyStore(name: string, store: IdempotencyStoreInterface): this {
        this.idempotencyStores.set(name, store);
        return this;
    }

    use(...middlewares: EventMiddlewareType[]): this {
        this.pipeline.use(...middlewares);
        return this;
    }

    hasSubscribers(): boolean {
        return this.subscribers.size > 0;
    }

    getSubscriber(name: string): EventSubscriberRuntimeInterface | undefined {
        return this.subscribers.get(name);
    }

    async registerSubscriber(registration: EventSubscriberRegistrationInterface, instance?: any): Promise<void> {
        const previous = this.subscribers.get(registration.name);
        if (previous) {
            if (previous.registration.construct === registration.construct) return;
            if (previous.registration.file && registration.file && previous.registration.file !== registration.file) {
                throw new EventError("EVENT_SUBSCRIBER_DUPLICATE", {
                    message: `Event subscriber "${registration.name}" is declared by two different files`,
                    subscriber: registration.name,
                    location: registration.file,
                });
            }
            this.unregisterSubscriber(registration.name);
        }

        const resolved = instance ?? this.resolveInstance(registration);
        const handlers: EventHandlerRegistrationInterface[] = registration.metadata.handlers.map((handler) => {
            const callback = resolved?.[handler.propertyKey];
            if (typeof callback !== "function") {
                throw new EventError("EVENT_CONTRACT_INVALID", {
                    message: `Handler method "${handler.propertyKey}" was not found on subscriber "${registration.name}"`,
                    subscriber: registration.name,
                });
            }
            return {
                subscriber: registration.name,
                eventName: handler.eventName,
                ...(handler.eventVersion !== undefined ? { eventVersion: handler.eventVersion } : {}),
                propertyKey: handler.propertyKey,
                handler: callback.bind(resolved),
                options: handler.options,
                priority: handler.priority ?? 0,
            };
        });

        const runtime: RuntimeSubscriber = {
            name: registration.name,
            registration,
            instance: resolved,
            handlers,
            options: registration.metadata.options,
            transport: registration.metadata.options.transport ?? this.config.defaultTransport,
            status: registration.metadata.options.enabled === false ? "paused" : "active",
        };
        this.subscribers.set(runtime.name, runtime);
        if (this._running && runtime.status === "active") {
            await this.activate(runtime);
        }
    }

    registerSubscriberSync(registration: EventSubscriberRegistrationInterface, instance?: any): void {
        void this.registerSubscriber(registration, instance);
    }

    unregisterSubscriber(name: string): void {
        const runtime = this.subscribers.get(name);
        if (!runtime) return;
        runtime.status = "draining";
        if (runtime.handle) {
            void runtime.handle.close().catch(() => undefined);
        }
        this.subscribers.delete(name);
        unregisterEventSubscriber(name);
    }

    async start(): Promise<void> {
        if (!this.config.enabled) {
            Logger.debug("[events] runtime disabled by configuration");
            return;
        }
        if (this._running) return;

        if (this.metricsEnabled) {
            metrics.counter("events_published_total", "Total published events");
            metrics.counter("events_consumed_total", "Total consumed events");
            metrics.counter("events_failed_total", "Total failed event deliveries");
            metrics.counter("events_retried_total", "Total event retries");
            metrics.counter("events_dlq_total", "Total events sent to the DLQ");
            metrics.counter("events_duplicate_total", "Total duplicate events");
            metrics.histogram("event_handler_duration_seconds", "Event handler duration in seconds");
            metrics.histogram("event_publish_duration_seconds", "Event publication duration in seconds");
        }

        if (this.subscribers.size === 0 && !this.config.outbox.enabled) {
            // Nothing to consume: do not connect a transport at all.
            this._running = true;
            return;
        }

        const used = new Set<string>();
        for (const runtime of this.subscribers.values()) {
            if (runtime.status === "paused") continue;
            used.add(runtime.transport || this.config.defaultTransport);
        }

        for (const name of used) {
            try {
                const transport = await this.ensureTransport(name);
                if (transport.type === "memory" && process.env.NODE_ENV === "production") {
                    Logger.warn("[events] the memory transport is not durable and must not be used in production");
                }
                await transport.connect();
                this.connectedTransports.add(name);
            } catch (error: any) {
                const wrapped = new EventError("EVENT_TRANSPORT_UNAVAILABLE", {
                    message: `Cannot connect event transport "${name}": ${error?.message ?? error}`,
                    cause: error,
                    transport: name,
                });
                if (this.config.failFast) throw wrapped;
                Logger.warn(`[events] ${wrapped.message}; starting in degraded mode`);
            }
        }

        for (const runtime of this.subscribers.values()) {
            if (runtime.status === "paused") continue;
            try {
                await this.activate(runtime);
            } catch (error: any) {
                runtime.status = "error";
                if (this.config.failFast) throw error;
                Logger.warn(`[events] subscriber "${runtime.name}" could not start: ${error?.message ?? error}`);
            }
        }

        if (this.config.outbox.enabled && this.outboxStore) {
            this.outboxRelay = new OutboxRelay(this.outboxStore, {
                intervalMs: this.config.outbox.intervalMs,
                batchSize: this.config.outbox.batchSize,
                publish: async (envelope) => {
                    await this.publish(envelope);
                },
            }).start();
        }

        this._running = true;
        if (this.subscribers.size) {
            Logger.info(`[events] runtime started with ${this.subscribers.size} subscriber(s)`);
        }
    }

    async stop(): Promise<void> {
        if (!this._running && !this.outboxRelay) return;
        Readiness.markNotReady("events shutting down");
        this._running = false;

        for (const runtime of this.subscribers.values()) {
            runtime.status = "draining";
            if (runtime.handle) {
                await runtime.handle.close().catch(() => undefined);
            }
        }

        const drainTimeout = this.config.shutdown.drainTimeoutMs;
        await Promise.allSettled(
            [...this.subscribers.values()].map((runtime) => runtime.handle?.drain(drainTimeout) ?? Promise.resolve()),
        );

        if (this.outboxRelay) {
            await this.outboxRelay.stop();
            this.outboxRelay = undefined;
        }

        await Promise.allSettled(
            [...this.transports.values()].map((transport) => transport.disconnect().catch(() => undefined)),
        );
        this.connectedTransports.clear();

        for (const runtime of this.subscribers.values()) {
            runtime.handle = undefined;
            if (runtime.status !== "error") runtime.status = "paused";
        }
        Logger.info("[events] runtime stopped");
    }

    async restart(): Promise<void> {
        await this.stop();
        await this.start();
    }

    pause(subscriber?: string): this {
        const targets = subscriber
            ? ([this.subscribers.get(subscriber)].filter(Boolean) as RuntimeSubscriber[])
            : [...this.subscribers.values()];
        for (const runtime of targets) {
            runtime.status = "paused";
            void runtime.handle?.close().catch(() => undefined);
            runtime.handle = undefined;
        }
        return this;
    }

    resume(subscriber?: string): this {
        const targets = subscriber
            ? ([this.subscribers.get(subscriber)].filter(Boolean) as RuntimeSubscriber[])
            : [...this.subscribers.values()];
        for (const runtime of targets) {
            if (runtime.status !== "paused") continue;
            runtime.status = "active";
            if (this._running) void this.activate(runtime);
        }
        return this;
    }

    private resolveInstance(registration: EventSubscriberRegistrationInterface): any {
        try {
            return Injection.resolve(registration.construct as any);
        } catch {
            try {
                return new (registration.construct as any)();
            } catch (error: any) {
                throw new EventError("EVENT_CONTRACT_INVALID", {
                    message: `Cannot resolve event subscriber "${registration.name}": ${error?.message ?? error}`,
                    subscriber: registration.name,
                });
            }
        }
    }

    private async activate(runtime: RuntimeSubscriber): Promise<void> {
        if (runtime.handle) await runtime.handle.close().catch(() => undefined);
        const transportName = runtime.transport || this.config.defaultTransport;
        if (!transportName) {
            throw new EventError("EVENT_TRANSPORT_UNKNOWN", { subscriber: runtime.name });
        }
        const transport = await this.ensureTransport(transportName);
        try {
            await transport.connect();
            this.connectedTransports.add(transport.name);
        } catch (error: any) {
            if (this.config.failFast) {
                throw new EventError("EVENT_TRANSPORT_UNAVAILABLE", {
                    message: `Cannot connect event transport "${transport.name}": ${error?.message ?? error}`,
                    cause: error,
                    transport: transport.name,
                });
            }
            Logger.warn(`[events] transport "${transport.name}" unavailable: ${error?.message ?? error}`);
        }
        const events = [
            ...new Set(
                runtime.handlers.map((handler) =>
                    handler.eventVersion !== undefined
                        ? `${handler.eventName}@${handler.eventVersion}`
                        : handler.eventName,
                ),
            ),
        ];
        const orderingKey = runtime.options.orderingKey;
        if (orderingKey && transport.capabilities.ordering === "none") {
            throw new EventError("EVENT_ORDERING_UNSUPPORTED", {
                message: `Subscriber "${runtime.name}" requests ordering but transport "${transport.name}" does not provide it`,
                subscriber: runtime.name,
                transport: transport.name,
            });
        }
        const group = runtime.options.broadcast
            ? `${runtime.name}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`
            : runtime.options.group;
        const baseQueue = runtime.options.queue ?? runtime.name;
        const queue = runtime.options.broadcast && group ? `${baseQueue}.${group}` : baseQueue;
        const subscriptionId = `${runtime.name}:${transport.name}:${queue}:${group ?? ""}`;
        const subscription = {
            id: subscriptionId,
            subscriber: runtime.name,
            events,
            queue,
            ...(group ? { group } : {}),
            concurrency: runtime.options.concurrency ?? this.config.defaultConcurrency,
            prefetch: runtime.options.prefetch ?? this.config.prefetch,
            maxInFlight: runtime.options.maxInFlight ?? this.config.maxInFlight,
        };
        runtime.subscriptionId = subscriptionId;
        runtime.handle = await transport.subscribe(subscription, (delivery: EventDeliveryInterface) =>
            this.dispatcher.handle(runtime, delivery),
        );
        runtime.status = "active";
    }

    private async ensureTransport(name: string): Promise<EventTransportInterface> {
        const existing = this.transports.get(name);
        if (existing) return existing;

        const config: EventsTransportConfigInterface | undefined = this.config.transports[name];
        if (!config) {
            throw new EventError("EVENT_TRANSPORT_UNKNOWN", {
                message: `Event transport "${name}" is not registered`,
                transport: name,
            });
        }

        const url = config.urlEnv ? process.env[config.urlEnv] : undefined;
        let transport: EventTransportInterface;
        switch (config.type) {
            case "memory":
                transport = new MemoryEventTransport(name, {
                    maxQueueSize: Number(config.maxQueueSize ?? 1_000),
                });
                break;
            case "queue": {
                const backendName = String(config.backend ?? "memory");
                const backend = this.queueBackends.get(backendName) ?? new MemoryQueueBackend();
                transport = new QueueEventTransport(name, backend);
                break;
            }
            case "redis-streams":
            case "redis":
                transport = new RedisStreamsEventTransport(name, {
                    url,
                    prefix: typeof config.prefix === "string" ? config.prefix : undefined,
                    streamMaxLength: Number(config.streamMaxLength ?? 0) || undefined,
                    claimIdleMs: envNumber("RAITON_EVENTS_CLAIM_IDLE_MS"),
                });
                break;
            case "rabbitmq":
            case "rabbit":
                transport = new RabbitMqEventTransport(name, {
                    url,
                    exchange: typeof config.exchange === "string" ? config.exchange : undefined,
                    queuePrefix: typeof config.queuePrefix === "string" ? config.queuePrefix : undefined,
                });
                break;
            default:
                throw new EventError("EVENT_TRANSPORT_UNKNOWN", {
                    message: `Unknown event transport type "${config.type}" for "${name}"`,
                    transport: name,
                });
        }
        this.transports.set(name, transport);
        return transport;
    }

    transportsForEvent(name: string, version: number): EventTransportInterface[] {
        const output: EventTransportInterface[] = [];
        for (const transport of this.transports.values()) {
            const runtime = [...this.subscribers.values()].find(
                (subscriber) =>
                    subscriber.transport === transport.name &&
                    subscriber.handlers.some(
                        (handler) =>
                            handler.eventName === name &&
                            (handler.eventVersion === undefined || handler.eventVersion === version),
                    ),
            );
            if (runtime) output.push(transport);
        }
        if (output.length === 0 && this.memory) output.push(this.memory);
        return output;
    }

    async publish(envelope: EventEnvelope, options: PublishOptionsInterface = {}): Promise<PublishReceiptInterface> {
        if (options.outbox) {
            if (!this.outboxStore) {
                throw new EventError("EVENT_OUTBOX_UNAVAILABLE", { event: envelope.name });
            }
            await this.outboxStore.enqueue(outboxRecord(envelope));
            this.increment("events_outbox_total", { event: envelope.name, status: "pending" });
            return {
                id: envelope.id,
                name: envelope.name,
                version: envelope.version,
                transport: "outbox",
                acceptedAt: new Date().toISOString(),
            };
        }

        if (!this._running && this.config.enabled && this.subscribers.size > 0) {
            await this.start();
        }

        let targets: EventTransportInterface[];
        if (options.transport) {
            targets = [await this.ensureTransport(options.transport)];
        } else {
            targets = this.transportsForEvent(envelope.name, envelope.version);
        }

        // No subscriber: accepted, counted, but no broker is contacted.
        if (targets.length === 0) {
            this.increment("events_published_total", { event: envelope.name, transport: "none" });
            return {
                id: envelope.id,
                name: envelope.name,
                version: envelope.version,
                transport: "none",
                acceptedAt: new Date().toISOString(),
            };
        }

        const rewards: PublishReceiptInterface[] = [];
        for (const transport of targets) {
            if (transport.type !== "memory") {
                try {
                    await transport.connect();
                    this.connectedTransports.add(transport.name);
                } catch (error: any) {
                    throw new EventError("EVENT_TRANSPORT_UNAVAILABLE", {
                        message: `Cannot publish ${envelope.name} to "${transport.name}": ${error?.message ?? error}`,
                        cause: error,
                        event: envelope.name,
                        transport: transport.name,
                    });
                }
            }
            rewards.push(await transport.publish(envelope, options));
        }
        const receipt = rewards[0];
        this.increment("events_published_total", { event: envelope.name, transport: receipt.transport });
        return receipt;
    }

    async publishLocal(
        envelope: EventEnvelope,
        options: PublishOptionsInterface = {},
    ): Promise<PublishReceiptInterface> {
        if (!this._running && this.config.enabled && this.subscribers.size > 0) {
            await this.start();
        }
        const transport = this.memory ?? new MemoryEventTransport("memory");
        this.memory = transport;
        this.transports.set("memory", transport);
        return transport.publish(envelope, options);
    }

    async publishEnvelope(
        envelope: EventEnvelope,
        options: PublishOptionsInterface = {},
    ): Promise<PublishReceiptInterface> {
        return this.publish(envelope, options);
    }

    transportFor(name: string): EventTransportInterface | undefined {
        return this.transports.get(name);
    }

    idempotencyFor(subscriber: string): IdempotencyStoreInterface | undefined {
        const runtime = this.subscribers.get(subscriber);
        const enabled = this.config.idempotency.enabled || Boolean(runtime?.options.idempotency);
        if (!enabled) return undefined;
        if (!this.idempotency) this.idempotency = new MemoryIdempotencyStore();
        return this.idempotency;
    }

    recordReceived(subscriber: string, envelope: EventEnvelope): void {
        this.receivedEnvelopes.push({ subscriber, envelope });
        if (this.receivedEnvelopes.length > 1_000)
            this.receivedEnvelopes.splice(0, this.receivedEnvelopes.length - 1_000);
    }

    recordHandled(subscriber: string, envelope: EventEnvelope): void {
        this.handledEnvelopes.push({ subscriber, envelope });
        if (this.handledEnvelopes.length > 1_000) this.handledEnvelopes.splice(0, this.handledEnvelopes.length - 1_000);
    }

    getReceivedEnvelopes(name?: string): EventEnvelope[] {
        return this.receivedEnvelopes
            .filter((entry) => !name || entry.envelope.name === name)
            .map((entry) => entry.envelope);
    }

    getHandledEnvelopes(name?: string): EventEnvelope[] {
        return this.handledEnvelopes
            .filter((entry) => !name || entry.envelope.name === name)
            .map((entry) => entry.envelope);
    }

    resetRecords(): void {
        this.receivedEnvelopes.length = 0;
        this.handledEnvelopes.length = 0;
    }

    increment(name: string, labels?: Record<string, string | number | boolean | undefined>, value = 1): void {
        if (name === "events_published_total") this.counters.published += value;
        else if (name === "events_consumed_total") this.counters.consumed += value;
        else if (name === "events_failed_total") this.counters.failed += value;
        else if (name === "events_retried_total") this.counters.retried += value;
        else if (name === "events_dlq_total") this.counters.dlq += value;
        else if (name === "events_duplicate_total") this.counters.duplicates += value;
        if (this.metricsEnabled) metrics.increment(name, labels, value);
    }

    observe(name: string, value: number, labels?: Record<string, string | number | boolean | undefined>): void {
        if (this.metricsEnabled) metrics.observe(name, value, labels);
    }

    getContracts(): EventDefinition<any>[] {
        return getEventEntries().map((entry) => entry.definition);
    }

    getContractCatalog(): EventContractInfoInterface[] {
        return getEventEntries().map((entry) => ({
            name: entry.definition.name,
            version: entry.definition.version,
            ...(entry.definition.description ? { description: entry.definition.description } : {}),
            payloadSchema: entry.definition.jsonSchema(),
            ...(entry.definition.metadataSchema ? { metadataSchema: entry.definition.metadataSchema as any } : {}),
            ...(entry.definition.examples?.length ? { examples: entry.definition.examples } : {}),
            ...(entry.file ? { file: entry.file } : {}),
            ...(entry.line !== undefined ? { line: entry.line } : {}),
            ...(entry.origin ? { origin: entry.origin } : {}),
            ...(entry.package ? { package: entry.package } : {}),
        }));
    }

    getSubscribers(): EventSubscriberInfoInterface[] {
        return [...this.subscribers.values()]
            .map((runtime) => {
                const file = runtime.registration.file ?? Injection.getArtifactPath(runtime.name);
                const events = [
                    ...new Set(
                        runtime.handlers.map((handler) =>
                            handler.eventVersion !== undefined
                                ? `${handler.eventName}@${handler.eventVersion}`
                                : handler.eventName,
                        ),
                    ),
                ];
                const dlq = runtime.options.dlq ?? this.config.dlq.enabled;
                const idempotency = runtime.options.idempotency ?? this.config.idempotency.enabled;
                return {
                    name: runtime.name,
                    events,
                    transport: runtime.transport,
                    queue: runtime.options.queue ?? runtime.name,
                    ...(runtime.options.group ? { group: runtime.options.group } : {}),
                    concurrency: runtime.options.concurrency ?? this.config.defaultConcurrency,
                    prefetch: runtime.options.prefetch ?? this.config.prefetch,
                    maxInFlight: runtime.options.maxInFlight ?? this.config.maxInFlight,
                    retries:
                        runtime.options.retries ??
                        (typeof runtime.options.retry === "object" ? runtime.options.retry.attempts : undefined) ??
                        this.config.retry.attempts,
                    ...(runtime.options.retry ? { retry: runtime.options.retry as any } : {}),
                    ...(runtime.options.timeout !== undefined ? { timeout: runtime.options.timeout } : {}),
                    dlq: typeof dlq === "string" ? true : Boolean(dlq),
                    idempotency: typeof idempotency === "object" ? true : Boolean(idempotency),
                    enabled: runtime.options.enabled !== false,
                    status: runtime.status,
                    ...(file ? { file } : {}),
                    ...(file ? { line: sourceLine(file, runtime.handlers[0]?.propertyKey ?? runtime.name) } : {}),
                    ...(runtime.registration.origin ? { origin: runtime.registration.origin } : {}),
                    ...(runtime.registration.package ? { package: runtime.registration.package } : {}),
                };
            })
            .sort((left, right) => left.name.localeCompare(right.name));
    }

    getTransports(): EventTransportInfoInterface[] {
        return [...this.transports.values()]
            .map((transport) => ({
                name: transport.name,
                type: transport.type ?? transport.name,
                capabilities: transport.capabilities,
                connected:
                    this.connectedTransports.has(transport.name) ||
                    (this.memory === transport && this.memory.connected),
            }))
            .sort((left, right) => left.name.localeCompare(right.name));
    }

    async getTransportInfos(): Promise<EventTransportInfoInterface[]> {
        const output: EventTransportInfoInterface[] = [];
        for (const transport of this.transports.values()) {
            const stats = await transport.stats?.().catch(() => undefined);
            output.push({
                name: transport.name,
                type: transport.type ?? transport.name,
                capabilities: transport.capabilities,
                connected: stats?.connected ?? false,
            });
        }
        return output.sort((left, right) => left.name.localeCompare(right.name));
    }

    getCatalog(): EventCatalogInterface {
        return {
            contracts: this.getContractCatalog(),
            subscribers: this.getSubscribers(),
            transports: this.getTransports(),
        };
    }

    getStats(): EventRuntimeStatsInterface {
        let inFlight = 0;
        if (this.memory) {
            // The memory transport exposes its queue state asynchronously; the
            // synchronous snapshot is intentionally best-effort.
            inFlight = 0;
        }
        return { ...this.counters, inFlight };
    }

    async health(): Promise<EventHealthInterface> {
        const transportHealth: EventHealthInterface["transports"] = {};
        let unhealthy = false;
        let degraded = false;
        for (const transport of this.transports.values()) {
            const stats: TransportStatsInterface = (await transport.stats?.().catch(() => ({
                connected: false,
            }))) ?? { connected: false };
            transportHealth[transport.name] = {
                connected: stats?.connected ?? false,
                ...(stats?.queueDepth !== undefined ? { queueDepth: stats.queueDepth } : {}),
                ...(stats?.pending !== undefined ? { pending: stats.pending } : {}),
                ...(stats?.consumers !== undefined ? { consumers: stats.consumers } : {}),
                ...(stats?.lag !== undefined ? { lag: stats.lag } : {}),
                ...(stats?.reconnects !== undefined ? { reconnects: stats.reconnects } : {}),
                type: transport.type ?? transport.name,
            };
            if (
                !stats?.connected &&
                this._running &&
                [...this.subscribers.values()].some((item) => item.transport === transport.name)
            ) {
                if (this.config.failFast) unhealthy = true;
                else degraded = true;
            }
        }
        const subscribers = [...this.subscribers.values()];
        return {
            status: unhealthy ? "unhealthy" : degraded ? "degraded" : "healthy",
            enabled: this.config.enabled,
            running: this._running,
            transports: transportHealth,
            subscribers: {
                active: subscribers.filter((item) => item.status === "active").length,
                paused: subscribers.filter((item) => item.status === "paused").length,
                degraded: subscribers.filter((item) => item.status === "error").length,
                total: subscribers.length,
            },
        };
    }

    /** Register an already decorated class (used by the scan and the bridge). */
    compile(construct: any): EventSubscriberRegistrationInterface {
        return registerEventSubscriber(construct);
    }

    getSubscriberRegistration(name: string): EventSubscriberRegistrationInterface | undefined {
        return getEventSubscriber(name);
    }

    getRegisteredSubscribers(): EventSubscriberRegistrationInterface[] {
        return getEventSubscribers();
    }

    /** Exposed for the manifest: a contract lookup by name/version. */
    contract(name: string, version?: number): EventDefinition<any> | undefined {
        return getEventDefinition(name, version);
    }

    eventHandledBy(envelope: EventEnvelope): RuntimeSubscriber[] {
        return [...this.subscribers.values()].filter((runtime) =>
            runtime.handlers.some(
                (handler) =>
                    handler.eventName === envelope.name &&
                    (handler.eventVersion === undefined || handler.eventVersion === envelope.version),
            ),
        );
    }

    /** Used by the harness and the HMR path to wait for idle consumers. */
    async drain(timeoutMs = this.config.shutdown.drainTimeoutMs): Promise<void> {
        if (this.memory) await this.memory.drain(timeoutMs);
        await Promise.allSettled(
            [...this.subscribers.values()].map((runtime) => runtime.handle?.drain(timeoutMs) ?? Promise.resolve()),
        );
    }
}

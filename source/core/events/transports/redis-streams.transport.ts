import { Logger } from "@protorians/logger";
import type {
    EventDeliveryInterface,
    EventDeliveryHandlerType,
    EventEnvelope,
    EventSubscriptionHandleInterface,
    EventSubscriptionInterface,
    EventTransportInterface,
    NackOptionsInterface,
    PublishOptionsInterface,
    PublishReceiptInterface,
    TransportStatsInterface,
} from "../../../types/events.ts";
import { REDIS_TRANSPORT_CAPABILITIES, acceptedReceipt, eventMatches } from "./transport.ts";

interface RedisReceipt {
    stream: string;
    group: string;
    id: string;
    envelope: EventEnvelope;
}

interface RedisSubscription {
    subscription: EventSubscriptionInterface;
    handler: EventDeliveryHandlerType;
    running: boolean;
    loops: Set<Promise<void>>;
    reclaim?: ReturnType<typeof setInterval>;
}

/**
 * Redis Streams transport: one stream per event name, one consumer group per
 * subscriber, `XREADGROUP` + `XACK` + `XAUTOCLAIM` for recovery. The `redis`
 * package is imported lazily and remains an optional dependency.
 */
export class RedisStreamsEventTransport implements EventTransportInterface {
    readonly name: string;
    readonly type = "redis-streams";
    readonly capabilities = REDIS_TRANSPORT_CAPABILITIES;
    private client?: any;
    private connecting?: Promise<any>;
    private _connected = false;
    private reconnects = 0;
    private readonly subscriptions = new Map<string, RedisSubscription>();
    private readonly consumerName: string;

    constructor(
        name: string,
        private readonly options: {
            url?: string;
            prefix?: string;
            streamMaxLength?: number;
            client?: any;
            blockMs?: number;
            claimIdleMs?: number;
        } = {},
    ) {
        this.name = name;
        this.client = options.client;
        this.consumerName = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    }

    private get prefix(): string {
        return this.options.prefix ?? "raiton:events:";
    }

    private streamName(eventName: string): string {
        return `${this.prefix}${eventName}`;
    }

    private async connection(): Promise<any> {
        if (this.client) return this.client;
        if (this.connecting) return this.connecting;
        const url = this.options.url ?? process.env.RAITON_REDIS_URL ?? process.env.REDIS_URL;
        if (!url) throw new Error("Redis Streams transport requires RAITON_REDIS_URL");
        this.connecting = (async () => {
            let module: any;
            try {
                const moduleName: string = "redis";
                module = await import(moduleName);
            } catch (error: any) {
                throw new Error(
                    "Redis Streams transport requires the optional `redis` package. Install it or use another transport.",
                    { cause: error },
                );
            }
            const client = module.createClient({ url });
            client.on?.("error", (error: any) => {
                Logger.warn(`[events] redis error: ${error?.message ?? error}`);
            });
            if (typeof client.connect === "function") await client.connect();
            this.client = client;
            return client;
        })();
        return this.connecting;
    }

    async connect(): Promise<void> {
        await this.connection();
        this._connected = true;
    }

    async disconnect(): Promise<void> {
        this._connected = false;
        for (const state of this.subscriptions.values()) {
            state.running = false;
            if (state.reclaim) clearInterval(state.reclaim);
        }
        await Promise.allSettled([...this.subscriptions.values()].flatMap((state) => [...state.loops]));
        this.subscriptions.clear();
        const client = this.client;
        this.client = undefined;
        if (client && typeof client.quit === "function") await client.quit();
    }

    async publish(message: EventEnvelope, _options: PublishOptionsInterface = {}): Promise<PublishReceiptInterface> {
        const client = await this.connection();
        const stream = this.streamName(message.name);
        await this.add(client, stream, message);
        return acceptedReceipt(message, this.name);
    }

    private async add(client: any, stream: string, envelope: EventEnvelope): Promise<string> {
        const fields = {
            id: envelope.id,
            name: envelope.name,
            version: String(envelope.version),
            data: JSON.stringify(envelope),
        };
        const maxLength = this.options.streamMaxLength;
        if (maxLength && Number.isInteger(maxLength) && maxLength > 0) {
            try {
                return await client.xAdd(stream, "*", fields, {
                    TRIM: { strategy: "MAXLEN", strategyModifier: "~", threshold: maxLength },
                });
            } catch {
                // Older clients silently fall back to the unlimited stream.
            }
        }
        return client.xAdd(stream, "*", fields);
    }

    async subscribe(
        subscription: EventSubscriptionInterface,
        handler: EventDeliveryHandlerType,
    ): Promise<EventSubscriptionHandleInterface> {
        const state: RedisSubscription = {
            subscription,
            handler,
            running: true,
            loops: new Set(),
        };
        this.subscriptions.set(subscription.id, state);
        for (const eventName of subscription.events) {
            if (eventName.includes("*")) {
                throw new Error("Redis Streams subscriptions require exact event names, not wildcards");
            }
            const streamKey = eventName.replace(/@\d+$/, "");
            const loop = this.consume(state, streamKey);
            state.loops.add(loop);
        }
        const claimIdle = this.options.claimIdleMs ?? 30_000;
        state.reclaim = setInterval(
            () => {
                void this.reclaim(state);
            },
            Math.max(1_000, claimIdle / 2),
        );
        if (typeof (state.reclaim as any)?.unref === "function") (state.reclaim as any).unref();

        return {
            close: async () => {
                state.running = false;
                if (state.reclaim) clearInterval(state.reclaim);
                this.subscriptions.delete(subscription.id);
                await Promise.allSettled([...state.loops]);
            },
            drain: async () => {
                await Promise.allSettled([...state.loops]);
            },
        };
    }

    private groupOf(subscription: EventSubscriptionInterface): string {
        return subscription.group ?? subscription.subscriber;
    }

    private async ensureGroup(client: any, stream: string, group: string): Promise<void> {
        try {
            await client.xGroupCreate(stream, group, "0", { MKSTREAM: true });
        } catch (error: any) {
            if (!/BUSYGROUP/i.test(String(error?.message))) {
                // An empty stream cannot create a group in some clients; the
                // first publish re-creates it on the next iteration.
            }
        }
    }

    private async consume(state: RedisSubscription, eventName: string): Promise<void> {
        const group = this.groupOf(state.subscription);
        while (state.running) {
            try {
                const client = await this.connection();
                this._connected = true;
                const stream = this.streamName(eventName);
                await this.ensureGroup(client, stream, group);
                const response = await client.xReadGroup(group, this.consumerName, [{ key: stream, id: ">" }], {
                    COUNT: Math.max(1, state.subscription.prefetch ?? state.subscription.concurrency),
                    BLOCK: this.options.blockMs ?? 1_000,
                });
                const entries = normalizeReadGroup(response);
                const limit = Math.max(1, state.subscription.concurrency || 1);
                for (let index = 0; index < entries.length; index += limit) {
                    if (!state.running) break;
                    await Promise.all(
                        entries.slice(index, index + limit).map(async (entry) => {
                            const envelope = parseEnvelope(entry.fields);
                            if (!envelope || !eventMatches(`${eventName}`, envelope)) {
                                await client.xAck(stream, group, entry.id).catch(() => undefined);
                                return;
                            }
                            const delivery: EventDeliveryInterface = {
                                envelope,
                                receipt: { stream, group, id: entry.id, envelope } satisfies RedisReceipt,
                                attempt: 1,
                                redelivered: false,
                                transport: this.name,
                            };
                            await state.handler(delivery);
                        }),
                    );
                }
            } catch (error: any) {
                if (!state.running) return;
                this.reconnects += 1;
                Logger.warn(`[events] redis consumer reconnecting: ${error?.message ?? error}`);
                await sleep(500);
            }
        }
    }

    private async reclaim(state: RedisSubscription): Promise<void> {
        const group = this.groupOf(state.subscription);
        const client = this.client;
        if (!client || typeof client.xAutoClaim !== "function") return;
        for (const eventName of state.subscription.events) {
            const stream = this.streamName(eventName.replace(/@\d+$/, ""));
            try {
                const response = await client.xAutoClaim(
                    stream,
                    group,
                    this.consumerName,
                    this.options.claimIdleMs ?? 30_000,
                    "0-0",
                    { COUNT: 10 },
                );
                for (const entry of normalizeAutoClaim(response)) {
                    if (!state.running) break;
                    const envelope = parseEnvelope(entry.fields);
                    if (!envelope) {
                        await client.xAck(stream, group, entry.id).catch(() => undefined);
                        continue;
                    }
                    await state.handler({
                        envelope,
                        receipt: { stream, group, id: entry.id, envelope } satisfies RedisReceipt,
                        attempt: 1,
                        redelivered: true,
                        transport: this.name,
                    });
                }
            } catch {
                // Reclaim is opportunistic; the next tick retries.
            }
        }
    }

    async ack(delivery: EventDeliveryInterface): Promise<void> {
        const receipt = delivery.receipt as RedisReceipt;
        const client = this.client;
        if (!client) return;
        await client.xAck(receipt.stream, receipt.group, receipt.id);
    }

    async nack(delivery: EventDeliveryInterface, options: NackOptionsInterface = {}): Promise<void> {
        const receipt = delivery.receipt as RedisReceipt;
        const client = this.client;
        if (!client) return;
        await client.xAck(receipt.stream, receipt.group, receipt.id);
        if (options.requeue !== false && !options.deadLetter) {
            await this.add(client, receipt.stream, receipt.envelope);
        }
    }

    async stats(): Promise<TransportStatsInterface> {
        const client = this.client;
        let queueDepth = 0;
        let pending = 0;
        if (client) {
            for (const state of this.subscriptions.values()) {
                const group = this.groupOf(state.subscription);
                for (const eventName of state.subscription.events) {
                    const stream = this.streamName(eventName.replace(/@\d+$/, ""));
                    try {
                        queueDepth += Number(await client.xLen(stream));
                        const summary = await client.xPending(stream, group);
                        if (summary && typeof summary === "object" && "pending" in summary) {
                            pending += Number(summary.pending);
                        }
                    } catch {
                        // A missing stream/group is not fatal for stats.
                    }
                }
            }
        }
        return {
            connected: this._connected,
            queueDepth,
            pending,
            consumers: this.subscriptions.size,
            lag: pending,
            reconnects: this.reconnects,
        };
    }
}

interface StreamEntry {
    id: string;
    fields: Record<string, any>;
}

function normalizeReadGroup(response: any): StreamEntry[] {
    if (!response) return [];
    const output: StreamEntry[] = [];
    const streams = Array.isArray(response) ? response : Object.values(response);
    for (const stream of streams as any[]) {
        const messages = stream?.messages ?? [];
        for (const message of messages) {
            output.push({ id: String(message.id), fields: message.message ?? message.fields ?? {} });
        }
    }
    return output;
}

function normalizeAutoClaim(response: any): StreamEntry[] {
    if (!response) return [];
    const messages = Array.isArray(response) ? response : (response.messages ?? []);
    return messages.map((message: any) => ({
        id: String(message.id),
        fields: message.message ?? message.fields ?? {},
    }));
}

function parseEnvelope(fields: Record<string, any>): EventEnvelope | undefined {
    try {
        const raw = fields?.data ?? fields?.envelope;
        if (typeof raw === "string") return JSON.parse(raw) as EventEnvelope;
        if (raw && typeof raw === "object") return raw as EventEnvelope;
    } catch {
        return undefined;
    }
    return undefined;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

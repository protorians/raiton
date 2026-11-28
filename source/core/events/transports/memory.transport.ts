import {Logger} from "@protorians/logger";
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
import {
    MEMORY_TRANSPORT_CAPABILITIES,
    acceptedReceipt,
    subscriptionMatches,
} from "./transport.ts";

interface MemoryMessage {
    envelope: EventEnvelope;
    attempts: number;
    availableAt: number;
    receipt: string;
    redelivered: boolean;
}

interface InFlight {
    message: MemoryMessage;
    delivery: EventDeliveryInterface;
}

interface MemorySubscription {
    subscription: EventSubscriptionInterface;
    handler: EventDeliveryHandlerType;
    queue: MemoryMessage[];
    scheduled: Set<ReturnType<typeof setTimeout>>;
    inFlight: Map<string, InFlight>;
    running: boolean;
    pumping: boolean;
    waiters: Array<() => void>;
    idleWaiters: Array<() => void>;
}

class MemorySubscriptionHandle implements EventSubscriptionHandleInterface {
    constructor(private readonly transport: MemoryEventTransport, private readonly state: MemorySubscription) {
    }

    async close(): Promise<void> {
        this.state.running = false;
        for (const timer of this.state.scheduled) clearTimeout(timer);
        this.state.scheduled.clear();
        // Keep the state registered until disconnect: in-flight deliveries
        // still need ack/nack to find their receipt.
    }

    async drain(timeoutMs = 15_000): Promise<void> {
        const deadline = Date.now() + Math.max(0, timeoutMs);
        while (Date.now() < deadline) {
            // After close(), pending messages are no longer delivered; only
            // handlers already in flight must finish.
            if (this.state.inFlight.size === 0 && (!this.state.running || this.state.queue.length === 0)) return;
            await sleep(2);
        }
    }
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/**
 * Development and test transport. Fan-out is per subscription; delayed
 * publication is in-process only; the bounded journal supports replay.
 */
export class MemoryEventTransport implements EventTransportInterface {
    readonly name: string;
    readonly type = "memory";
    readonly capabilities = MEMORY_TRANSPORT_CAPABILITIES;
    readonly registry = new Map<string, MemorySubscription>();
    private readonly journal: EventEnvelope[] = [];
    private _connected = false;
    private reconnects = 0;

    constructor(
        name = "memory",
        private readonly options: {maxQueueSize?: number; journalSize?: number} = {},
    ) {
        this.name = name;
    }

    get connected(): boolean {
        return this._connected;
    }

    async connect(): Promise<void> {
        this._connected = true;
    }

    async disconnect(): Promise<void> {
        this._connected = false;
        for (const state of this.registry.values()) {
            state.running = false;
            for (const timer of state.scheduled) clearTimeout(timer);
            state.scheduled.clear();
        }
        this.registry.clear();
        this.journal.length = 0;
    }

    publish(message: EventEnvelope, options: PublishOptionsInterface = {}): Promise<PublishReceiptInterface> {
        this.journal.push(message);
        const journalSize = this.options.journalSize ?? 1_000;
        if (this.journal.length > journalSize) this.journal.splice(0, this.journal.length - journalSize);

        for (const state of this.registry.values()) {
            if (!state.running || !subscriptionMatches(state.subscription.events, message)) continue;
            this.enqueue(state, message, options.delayMs ?? 0);
        }
        return Promise.resolve(acceptedReceipt(message, this.name));
    }

    private enqueue(state: MemorySubscription, envelope: EventEnvelope, delayMs: number, attempts = 1, redelivered = false): void {
        const message: MemoryMessage = {
            envelope,
            attempts,
            availableAt: Date.now() + Math.max(0, delayMs),
            receipt: `${state.subscription.id}:${envelope.id}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`,
            redelivered,
        };
        const maxQueueSize = this.options.maxQueueSize ?? 1_000;
        if (state.queue.length >= maxQueueSize) {
            state.queue.shift();
            Logger.warn(`[events] memory queue for "${state.subscription.subscriber}" is full; oldest message evicted`);
        }
        state.queue.push(message);
        this.wake(state);
        if (delayMs > 0) {
            const timer = setTimeout(() => {
                state.scheduled.delete(timer);
            }, delayMs);
            if (typeof (timer as any).unref === "function") (timer as any).unref();
            state.scheduled.add(timer);
        }
        void this.pump(state);
    }

    private async pump(state: MemorySubscription): Promise<void> {
        if (state.pumping) return;
        state.pumping = true;
        const concurrency = Math.max(1, state.subscription.concurrency || 1);
        const capacity = Math.min(
            concurrency,
            Math.max(1, state.subscription.maxInFlight ?? concurrency),
        );
        try {
            while (state.running) {
                let progressed = false;
                let nextWake = Number.POSITIVE_INFINITY;
                while (state.running && state.inFlight.size < capacity) {
                    const message = state.queue.shift();
                    if (!message) break;
                    if (message.availableAt > Date.now()) {
                        nextWake = message.availableAt;
                        state.queue.unshift(message);
                        break;
                    }
                    progressed = true;
                    const delivery: EventDeliveryInterface = {
                        envelope: message.envelope,
                        receipt: message.receipt,
                        attempt: message.attempts,
                        redelivered: message.redelivered,
                        transport: this.name,
                    };
                    state.inFlight.set(message.receipt, {message, delivery});
                    Promise.resolve(state.handler(delivery))
                        .catch(async () => {
                            // A transport-level failure must not kill the loop.
                            await this.nack(delivery, {requeue: true});
                        });
                }
                if (state.queue.length === 0 && state.inFlight.size === 0) {
                    const idle = state.idleWaiters.splice(0);
                    for (const resolve of idle) resolve();
                }
                if (!progressed || state.queue.length === 0) {
                    await this.waitForWork(state, nextWake);
                }
            }
        } finally {
            state.pumping = false;
        }
    }

    private wake(state: MemorySubscription): void {
        const waiters = state.waiters.splice(0);
        for (const resolve of waiters) resolve();
    }

    private waitForWork(state: MemorySubscription, nextWake = Number.POSITIVE_INFINITY): Promise<void> {
        return new Promise<void>(resolve => {
            state.waiters.push(resolve);
            const delay = Number.isFinite(nextWake)
                ? Math.max(1, Math.min(50, nextWake - Date.now()))
                : 50;
            const timer = setTimeout(() => {
                const index = state.waiters.indexOf(resolve);
                if (index !== -1) state.waiters.splice(index, 1);
                resolve();
            }, delay);
            if (typeof (timer as any).unref === "function") (timer as any).unref();
        });
    }

    subscribe(
        subscription: EventSubscriptionInterface,
        handler: EventDeliveryHandlerType,
    ): Promise<EventSubscriptionHandleInterface> {
        const state: MemorySubscription = {
            subscription,
            handler,
            queue: [],
            scheduled: new Set(),
            inFlight: new Map(),
            running: true,
            pumping: false,
            waiters: [],
            idleWaiters: [],
        };
        this.registry.set(subscription.id, state);
        void this.pump(state);
        return Promise.resolve(new MemorySubscriptionHandle(this, state));
    }

    async ack(delivery: EventDeliveryInterface): Promise<void> {
        const state = this.stateFor(delivery);
        if (!state) return;
        state.inFlight.delete(String(delivery.receipt));
        this.wake(state);
    }

    async nack(delivery: EventDeliveryInterface, options: NackOptionsInterface = {}): Promise<void> {
        const state = this.stateFor(delivery);
        if (!state) return;
        const entry = state.inFlight.get(String(delivery.receipt));
        state.inFlight.delete(String(delivery.receipt));
        if (!entry) return;
        if (options.requeue === false || options.deadLetter) {
            this.wake(state);
            return;
        }
        this.enqueue(state, entry.message.envelope, options.delayMs ?? 0, entry.message.attempts + 1, true);
    }

    async extend(_delivery: EventDeliveryInterface, _ttlMs: number): Promise<void> {
        // The memory transport has no visibility timeout.
    }

    private stateFor(delivery: EventDeliveryInterface): MemorySubscription | undefined {
        for (const state of this.registry.values()) {
            if (state.inFlight.has(String(delivery.receipt))) return state;
        }
        return undefined;
    }

    async stats(): Promise<TransportStatsInterface> {
        let queueDepth = 0;
        let pending = 0;
        for (const state of this.registry.values()) {
            queueDepth += state.queue.length;
            pending += state.inFlight.size;
        }
        return {
            connected: this._connected,
            queueDepth,
            pending,
            consumers: this.registry.size,
            lag: queueDepth,
            reconnects: this.reconnects,
        };
    }

    recent(limit = 100): EventEnvelope[] {
        return this.journal.slice(-Math.max(0, limit)).reverse();
    }

    async replay(limit = 100): Promise<number> {
        const messages = this.recent(limit);
        for (const envelope of [...messages].reverse()) await this.publish(envelope);
        return messages.length;
    }

    async drain(timeoutMs = 15_000): Promise<void> {
        const deadline = Date.now() + Math.max(0, timeoutMs);
        while (Date.now() < deadline) {
            const busy = [...this.registry.values()].filter(state => state.queue.length || state.inFlight.size);
            if (!busy.length) return;
            const slice = Math.max(1, Math.min(50, deadline - Date.now()));
            await Promise.race([
                Promise.all(busy.map(state => new Promise<void>(resolve => state.idleWaiters.push(resolve)))),
                sleep(slice),
            ]);
        }
    }

    clear(): void {
        for (const state of this.registry.values()) {
            state.queue.length = 0;
            state.inFlight.clear();
            for (const timer of state.scheduled) clearTimeout(timer);
            state.scheduled.clear();
        }
        this.journal.length = 0;
    }
}

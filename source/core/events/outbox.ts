import type { EventEnvelope, OutboxRecordInterface, OutboxStoreInterface } from "../../types/events.ts";
import { Logger } from "@protorians/logger";
import { metrics } from "../../framework/observability/metrics.ts";

/**
 * Bounded in-memory outbox. Tests and monoliths can use it as-is; a SQL
 * adapter should implement `OutboxStoreInterface` with an atomic claim
 * (`SELECT ... FOR UPDATE SKIP LOCKED` for example).
 */
export class MemoryOutboxStore implements OutboxStoreInterface {
    private readonly records = new Map<string, OutboxRecordInterface>();

    constructor(private readonly maxEntries = 10_000) {}

    async enqueue(record: OutboxRecordInterface): Promise<void> {
        if (this.records.size >= this.maxEntries && !this.records.has(record.id)) {
            throw new Error(`Memory outbox is full (${this.maxEntries} entries)`);
        }
        this.records.set(record.id, { ...record });
    }

    async claim(limit: number): Promise<OutboxRecordInterface[]> {
        const now = new Date().toISOString();
        const claimed: OutboxRecordInterface[] = [];
        for (const record of this.records.values()) {
            if (claimed.length >= limit) break;
            if (record.status !== "pending" && record.status !== "failed") continue;
            record.status = "claimed";
            record.claimedAt = now;
            record.attempts += 1;
            claimed.push({ ...record });
        }
        return claimed;
    }

    async markSent(id: string): Promise<void> {
        const record = this.records.get(id);
        if (!record) return;
        record.status = "sent";
        record.sentAt = new Date().toISOString();
        record.lastError = undefined;
    }

    async markFailed(id: string, error: string): Promise<void> {
        const record = this.records.get(id);
        if (!record) return;
        record.status = "failed";
        record.lastError = error;
    }

    async list(): Promise<OutboxRecordInterface[]> {
        return [...this.records.values()].map((record) => ({ ...record }));
    }

    async stats(): Promise<{ pending: number; sent: number; failed: number }> {
        let pending = 0;
        let sent = 0;
        let failed = 0;
        for (const record of this.records.values()) {
            if (record.status === "sent") sent++;
            else if (record.status === "failed") failed++;
            else pending++;
        }
        return { pending, sent, failed };
    }

    reset(): void {
        this.records.clear();
    }
}

export interface OutboxRelayOptions {
    intervalMs?: number;
    batchSize?: number;
    /** Called after a record is claimed. Must publish the envelope. */
    publish: (envelope: EventEnvelope) => Promise<unknown>;
}

/**
 * Polls an outbox store, publishes claimed envelopes and marks the result.
 * A crash between publication and `markSent` can duplicate a message; consumer
 * idempotency is the documented mitigation.
 */
export class OutboxRelay {
    private timer?: ReturnType<typeof setInterval>;
    private running = false;
    private ticking?: Promise<void>;

    constructor(
        private readonly store: OutboxStoreInterface,
        private readonly options: OutboxRelayOptions,
    ) {}

    get started(): boolean {
        return this.running;
    }

    start(): this {
        if (this.running) return this;
        this.running = true;
        const interval = Math.max(10, this.options.intervalMs ?? 1_000);
        this.timer = setInterval(() => {
            void this.tick();
        }, interval);
        if (typeof (this.timer as any)?.unref === "function") (this.timer as any).unref();
        return this;
    }

    async stop(): Promise<void> {
        this.running = false;
        if (this.timer) clearInterval(this.timer);
        this.timer = undefined;
        if (this.ticking) await this.ticking;
    }

    async tick(): Promise<void> {
        if (!this.running || this.ticking) return;
        this.ticking = (async () => {
            const records = await this.store.claim(Math.max(1, this.options.batchSize ?? 100));
            for (const record of records) {
                try {
                    await this.options.publish(record.envelope);
                    await this.store.markSent(record.id);
                    metrics.increment("events_outbox_sent_total", { event: record.envelope.name });
                } catch (error: any) {
                    await this.store.markFailed(record.id, error?.message ?? String(error));
                    metrics.increment("events_outbox_failed_total", { event: record.envelope.name });
                    Logger.warn(
                        `[events] outbox publish failed for ${record.envelope.name}: ${error?.message ?? error}`,
                    );
                }
            }
        })().finally(() => {
            this.ticking = undefined;
        });
        await this.ticking;
    }
}

export function outboxRecord(envelope: EventEnvelope): OutboxRecordInterface {
    return {
        id: envelope.id,
        envelope,
        status: "pending",
        attempts: 0,
        createdAt: new Date().toISOString(),
    };
}

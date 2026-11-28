import type {DeadLetterRecordInterface, EventEnvelope} from "../../types/events.ts";

function deadLetterId(): string {
    const cryptoObject: any = (globalThis as any).crypto;
    if (cryptoObject?.randomUUID) return `dlq_${cryptoObject.randomUUID()}`;
    return `dlq_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function createDeadLetterRecord(options: {
    envelope: EventEnvelope;
    subscriber: string;
    transport: string;
    error: unknown;
    attempts: number;
    replayOf?: string;
    includeStack?: boolean;
}): DeadLetterRecordInterface {
    const error = options.error as any;
    return {
        id: deadLetterId(),
        original: options.envelope,
        subscriber: options.subscriber,
        transport: options.transport,
        error: {
            name: error?.name ?? "Error",
            message: error?.message ?? String(error),
            ...(options.includeStack && error?.stack ? {stack: String(error.stack)} : {}),
        },
        attempts: options.attempts,
        failedAt: new Date().toISOString(),
        ...(options.replayOf ? {replayOf: options.replayOf} : {}),
    };
}

/**
 * Bounded in-memory dead-letter queue. The store is global so the CLI and the
 * running process share the same catalogue when executed in-process.
 */
export class DeadLetterQueue {
    private readonly records: DeadLetterRecordInterface[] = [];

    constructor(private readonly maxEntries = 1_000) {
    }

    get size(): number {
        return this.records.length;
    }

    add(record: DeadLetterRecordInterface): DeadLetterRecordInterface {
        this.records.unshift(record);
        if (this.records.length > this.maxEntries) this.records.splice(this.maxEntries);
        return record;
    }

    list(subscriber?: string): DeadLetterRecordInterface[] {
        return subscriber
            ? this.records.filter(record => record.subscriber === subscriber)
            : [...this.records];
    }

    get(id: string): DeadLetterRecordInterface | undefined {
        return this.records.find(record => record.id === id);
    }

    remove(id: string): DeadLetterRecordInterface | undefined {
        const index = this.records.findIndex(record => record.id === id);
        if (index === -1) return undefined;
        return this.records.splice(index, 1)[0];
    }

    purge(subscriber?: string): number {
        if (!subscriber) {
            const count = this.records.length;
            this.records.length = 0;
            return count;
        }
        let removed = 0;
        for (let index = this.records.length - 1; index >= 0; index--) {
            if (this.records[index].subscriber === subscriber) {
                this.records.splice(index, 1);
                removed++;
            }
        }
        return removed;
    }

    reset(): void {
        this.records.length = 0;
    }
}

const GLOBAL_KEY = Symbol.for("raiton:event:dlq");

export function getDeadLetterQueue(): DeadLetterQueue {
    const global = globalThis as any;
    if (!global[GLOBAL_KEY]) global[GLOBAL_KEY] = new DeadLetterQueue();
    return global[GLOBAL_KEY] as DeadLetterQueue;
}

export function resetDeadLetterQueue(): void {
    getDeadLetterQueue().reset();
}

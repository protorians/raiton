import type { AiUsage, AiUsageRecord, AiUsageStore } from "../../types/ai.ts";

export function emptyUsage(): AiUsage {
    return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

export function addUsage(left: AiUsage, right?: AiUsage): AiUsage {
    if (!right) return left;
    const cost = (left.cost ?? 0) + (right.cost ?? 0);
    return {
        promptTokens: left.promptTokens + (right.promptTokens ?? 0),
        completionTokens: left.completionTokens + (right.completionTokens ?? 0),
        totalTokens: left.totalTokens + (right.totalTokens ?? 0),
        ...(cost ? { cost, currency: right.currency ?? left.currency } : {}),
    };
}

/** In-memory usage ledger used by tests and single-process applications. */
export class MemoryAiUsageStore implements AiUsageStore {
    protected readonly records: AiUsageRecord[] = [];

    record(entry: AiUsageRecord): void {
        this.records.push(entry);
    }

    total(filter: { agent?: string; provider?: string; since?: string } = {}): AiUsage {
        return this.filtered(filter).reduce((total, entry) => addUsage(total, entry.usage), emptyUsage());
    }

    list(filter: { agent?: string; provider?: string; since?: string; limit?: number } = {}): AiUsageRecord[] {
        const records = this.filtered(filter);
        return filter.limit ? records.slice(-filter.limit) : records;
    }

    clear(): void {
        this.records.length = 0;
    }

    protected filtered(filter: { agent?: string; provider?: string; since?: string }): AiUsageRecord[] {
        return this.records.filter(
            (entry) =>
                (!filter.agent || entry.agent === filter.agent) &&
                (!filter.provider || entry.provider === filter.provider) &&
                (!filter.since || entry.at >= filter.since),
        );
    }
}

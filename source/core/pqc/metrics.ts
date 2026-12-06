import type {PqcMetricsSnapshot} from "../../types/pqc.ts";

interface DurationEntry {
    count: number;
    totalMs: number;
    maxMs: number;
}

/**
 * Bounded, dependency-free PQC metrics.
 *
 * Labels only contain operation, scheme, algorithm and result. Plaintext,
 * keys, DEKs, shared secrets and raw AAD are never accepted by this API.
 */
export class PqcMetrics {
    protected counters = new Map<string, number>();
    protected durations = new Map<string, DurationEntry>();

    record(operation: string, outcome: "ok" | "error", durationMs: number, labels: {
        scheme?: string;
        algorithm?: string;
    } = {}): void {
        const key = [
            operation,
            labels.scheme ?? "-",
            labels.algorithm ?? "-",
            outcome,
        ].join("|");
        this.counters.set(key, (this.counters.get(key) ?? 0) + 1);
        if (outcome === "ok") {
            const durationKey = [operation, labels.scheme ?? "-", labels.algorithm ?? "-"].join("|");
            const entry = this.durations.get(durationKey) ?? {count: 0, totalMs: 0, maxMs: 0};
            entry.count += 1;
            entry.totalMs += durationMs;
            entry.maxMs = Math.max(entry.maxMs, durationMs);
            this.durations.set(durationKey, entry);
        }
    }

    snapshot(): PqcMetricsSnapshot {
        return {
            counters: Object.fromEntries(this.counters),
            durations: Object.fromEntries([...this.durations].map(([key, value]) => [key, {...value}])),
        };
    }

    reset(): void {
        this.counters.clear();
        this.durations.clear();
    }
}

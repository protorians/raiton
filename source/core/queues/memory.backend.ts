import type {
    JobInterface,
    JobOptionsInterface,
    JobStatus,
    JobQueueBackendInterface,
    QueueCountsInterface,
} from "../../types/queues.ts";

interface StoredJob {
    job: JobInterface;
    availableAt: number;
    order: number;
}

function randomId(): string {
    const crypto = (globalThis as any).crypto;
    if (crypto?.randomUUID) return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function emptyCounts(): QueueCountsInterface {
    return { waiting: 0, delayed: 0, active: 0, completed: 0, failed: 0, paused: 0, stalled: 0 };
}

/**
 * Dependency-free in-memory job queue. It implements the exact backend contract
 * used by the BullMQ adapter, so development and tests need no Redis.
 */
export class MemoryJobBackend implements JobQueueBackendInterface {
    readonly name = "memory";
    private jobs = new Map<string, StoredJob>();
    private paused = new Set<string>();
    private sequence = 0;
    private connected = false;
    private readonly now: () => number;

    constructor(now: () => number = () => Date.now()) {
        this.now = now;
    }

    async connect(): Promise<void> {
        this.connected = true;
    }

    async disconnect(): Promise<void> {
        this.connected = false;
    }

    async add(queue: string, name: string, data: any, options: JobOptionsInterface = {}): Promise<JobInterface> {
        const now = this.now();
        const id = options.jobId ?? randomId();
        if (options.deduplicationId) {
            for (const stored of this.jobs.values()) {
                if (
                    stored.job.queue === queue &&
                    stored.job.opts.deduplicationId === options.deduplicationId &&
                    (stored.job.status === "waiting" ||
                        stored.job.status === "active" ||
                        stored.job.status === "delayed")
                ) {
                    return stored.job;
                }
            }
        }
        const existing = this.jobs.get(id);
        if (existing && existing.job.queue === queue) return existing.job;

        const job: JobInterface = {
            id,
            name,
            queue,
            data,
            status: options.delay && options.delay > 0 ? "delayed" : "waiting",
            progress: 0,
            attemptsMade: 0,
            timestamp: now,
            opts: { ...options },
        };
        this.jobs.set(id, {
            job,
            availableAt: now + (options.delay ?? 0),
            order: this.sequence++,
        });

        if (options.children?.length) {
            for (const child of options.children) {
                const created = await this.add(queue, child.name, child.data, {
                    ...(child.options ?? {}),
                    parent: { id, queue },
                });
                void created;
            }
        }
        return job;
    }

    async addBulk(
        queue: string,
        jobs: Array<{ name: string; data: any; options?: JobOptionsInterface }>,
    ): Promise<JobInterface[]> {
        const output: JobInterface[] = [];
        for (const job of jobs) output.push(await this.add(queue, job.name, job.data, job.options));
        return output;
    }

    async get(queue: string, id: string): Promise<JobInterface | undefined> {
        const stored = this.jobs.get(id);
        return stored && stored.job.queue === queue ? stored.job : undefined;
    }

    async counts(queue: string): Promise<QueueCountsInterface> {
        const counts = emptyCounts();
        for (const stored of this.jobs.values()) {
            if (stored.job.queue !== queue) continue;
            const status = stored.job.status;
            if (status in counts) (counts as any)[status] += 1;
        }
        return counts;
    }

    async remove(queue: string, id: string): Promise<boolean> {
        const stored = this.jobs.get(id);
        if (!stored || stored.job.queue !== queue) return false;
        return this.jobs.delete(id);
    }

    async retry(queue: string, id: string): Promise<boolean> {
        const stored = this.jobs.get(id);
        if (!stored || stored.job.queue !== queue) return false;
        if (stored.job.status !== "failed") return false;
        stored.job.status = "waiting";
        stored.job.failedReason = undefined;
        stored.job.attemptsMade = 0;
        stored.availableAt = this.now();
        return true;
    }

    async pause(queue: string): Promise<void> {
        this.paused.add(queue);
    }

    async resume(queue: string): Promise<void> {
        this.paused.delete(queue);
    }

    async drain(queue: string): Promise<void> {
        for (const [id, stored] of this.jobs) {
            if (stored.job.queue !== queue) continue;
            if (stored.job.status === "active") continue;
            this.jobs.delete(id);
        }
    }

    async isEmpty(queue: string): Promise<boolean> {
        const counts = await this.counts(queue);
        return counts.waiting === 0 && counts.delayed === 0 && counts.active === 0;
    }

    async claim(queue: string, limit: number): Promise<JobInterface[]> {
        if (this.paused.has(queue)) return [];
        const now = this.now();
        const candidates = [...this.jobs.values()]
            .filter(
                (stored) =>
                    stored.job.queue === queue &&
                    (stored.job.status === "waiting" ||
                        stored.job.status === "delayed" ||
                        stored.job.status === "stalled") &&
                    stored.availableAt <= now,
            )
            .sort((left, right) => {
                const priority = (left.job.opts.priority ?? 0) - (right.job.opts.priority ?? 0);
                return priority !== 0 ? priority : left.order - right.order;
            })
            .slice(0, Math.max(1, limit));

        const claimed: JobInterface[] = [];
        for (const stored of candidates) {
            stored.job.status = "active";
            stored.job.attemptsMade += 1;
            stored.job.processedAt = now;
            stored.availableAt = now + (stored.job.opts.timeout ?? 30_000);
            claimed.push(stored.job);
        }
        return claimed;
    }

    async complete(queue: string, id: string, result?: any): Promise<void> {
        const stored = this.jobs.get(id);
        if (!stored || stored.job.queue !== queue) return;
        stored.job.status = "completed";
        stored.job.returnValue = result;
        stored.job.finishedAt = this.now();
        stored.job.progress = 100;
        if (stored.job.opts.removeOnComplete === true) this.jobs.delete(id);
    }

    async fail(queue: string, id: string, error: string, retry: boolean): Promise<void> {
        const stored = this.jobs.get(id);
        if (!stored || stored.job.queue !== queue) return;
        stored.job.failedReason = error;
        stored.job.finishedAt = this.now();
        if (retry) {
            const attempts = stored.job.opts.attempts ?? 0;
            if (stored.job.attemptsMade <= attempts) {
                const backoff = stored.job.opts.backoff;
                const delay = backoff
                    ? backoff.type === "fixed"
                        ? backoff.delay
                        : backoff.type === "linear"
                          ? backoff.delay * stored.job.attemptsMade
                          : backoff.delay * Math.pow(2, stored.job.attemptsMade - 1)
                    : 0;
                stored.job.status = "waiting";
                stored.availableAt = this.now() + delay;
                return;
            }
        }
        stored.job.status = "failed";
        if (stored.job.opts.removeOnFail === true) this.jobs.delete(id);
    }

    async stalled(queue: string, ids: string[]): Promise<void> {
        for (const id of ids) {
            const stored = this.jobs.get(id);
            if (!stored || stored.job.queue !== queue) continue;
            stored.job.status = "stalled";
            stored.availableAt = this.now();
        }
    }

    async list(queue: string, status?: JobStatus): Promise<JobInterface[]> {
        return [...this.jobs.values()]
            .filter((stored) => stored.job.queue === queue && (!status || stored.job.status === status))
            .sort((left, right) => left.order - right.order)
            .map((stored) => stored.job);
    }

    /** Test helper: fail jobs whose lease elapsed (stalled jobs). */
    async detectStalled(queue: string): Promise<JobInterface[]> {
        const now = this.now();
        const ids: string[] = [];
        for (const [id, stored] of this.jobs) {
            if (stored.job.queue !== queue || stored.job.status !== "active") continue;
            if (stored.availableAt <= now) ids.push(id);
        }
        if (ids.length) await this.stalled(queue, ids);
        return ids.map((id) => this.jobs.get(id)!.job);
    }
}

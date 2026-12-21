import type {
    JobInterface,
    JobOptionsInterface,
    JobStatus,
    JobQueueBackendInterface,
    QueueCountsInterface,
} from "../../../types/queues.ts";

/**
 * BullMQ adapter (spec 008). BullMQ is an optional dependency: this module is
 * imported only when a Redis connection is configured.
 *
 * The adapter keeps the same `JobQueueBackendInterface` as the in-memory backend
 * so the worker loop and the public service API never branch on the backend.
 */
export class BullQueueBackend implements JobQueueBackendInterface {
    readonly name = "bullmq";
    private connection: any;
    private queues = new Map<string, any>();
    private module: any;

    constructor(private readonly options: { url: string; prefix?: string }) {}

    private async load(): Promise<any> {
        if (this.module) return this.module;
        let module: any;
        try {
            const specifier = "bullmq";
            module = await import(specifier);
        } catch {
            throw new Error(
                `The optional "bullmq" package is required for distributed queues. ` +
                    `Install it with "bun add bullmq" or "npm install bullmq".`,
            );
        }
        const { Queue } = module;
        if (!Queue) {
            throw new Error(`"bullmq" does not expose the Queue class.`);
        }
        this.module = module;
        return module;
    }

    private async queue(name: string): Promise<any> {
        const existing = this.queues.get(name);
        if (existing) return existing;
        const { Queue } = await this.load();
        const queue = new Queue(this.prefixed(name), {
            connection: { url: this.options.url },
            prefix: this.options.prefix ?? "raiton:jobs",
        });
        this.queues.set(name, queue);
        return queue;
    }

    private prefixed(name: string): string {
        return `${this.options.prefix ?? "raiton:jobs"}:${name}`;
    }

    async connect(): Promise<void> {
        await this.load();
        this.connection = { url: this.options.url };
    }

    async disconnect(): Promise<void> {
        for (const queue of this.queues.values()) {
            await queue.close?.();
        }
        this.queues.clear();
        this.connection = undefined;
    }

    private toJob(raw: any, queue: string): JobInterface {
        return {
            id: String(raw.id),
            name: raw.name,
            queue,
            data: raw.data,
            status: mapStatus(raw),
            progress: typeof raw.progress === "number" ? raw.progress : 0,
            attemptsMade: raw.attemptsMade ?? 0,
            timestamp: raw.timestamp ?? Date.now(),
            processedAt: raw.processedOn,
            finishedAt: raw.finishedOn,
            failedReason: raw.failedReason,
            returnValue: raw.returnvalue,
            opts: {
                delay: raw.opts?.delay,
                attempts: raw.opts?.attempts,
                priority: raw.opts?.priority,
                jobId: raw.opts?.jobId,
                backoff: raw.opts?.backoff,
                removeOnComplete: raw.opts?.removeOnComplete,
                removeOnFail: raw.opts?.removeOnFail,
            },
            parent: raw.parent ? { id: String(raw.parent.id), queue: raw.parent.queue ?? queue } : undefined,
        };
    }

    async add(queueName: string, name: string, data: any, options: JobOptionsInterface = {}): Promise<JobInterface> {
        const queue = await this.queue(queueName);
        const raw = await queue.add(name, data, {
            jobId: options.jobId,
            delay: options.delay,
            attempts: options.attempts,
            priority: options.priority,
            backoff: options.backoff,
            removeOnComplete: options.removeOnComplete,
            removeOnFail: options.removeOnFail,
            repeat: options.repeat as any,
            ...(options.deduplicationId ? { deduplication: { id: options.deduplicationId } } : {}),
        });
        return this.toJob(raw, queueName);
    }

    async addBulk(
        queueName: string,
        jobs: Array<{ name: string; data: any; options?: JobOptionsInterface }>,
    ): Promise<JobInterface[]> {
        const queue = await this.queue(queueName);
        const raw = await queue.addBulk(
            jobs.map((job) => ({
                name: job.name,
                data: job.data,
                opts: {
                    jobId: job.options?.jobId,
                    delay: job.options?.delay,
                    attempts: job.options?.attempts,
                    priority: job.options?.priority,
                    backoff: job.options?.backoff,
                },
            })),
        );
        return raw.map((job: any) => this.toJob(job, queueName));
    }

    async get(queueName: string, id: string): Promise<JobInterface | undefined> {
        const raw = await (await this.queue(queueName)).getJob(id);
        return raw ? this.toJob(raw, queueName) : undefined;
    }

    async counts(queueName: string): Promise<QueueCountsInterface> {
        const raw = await (
            await this.queue(queueName)
        ).getJobCounts("waiting", "delayed", "active", "completed", "failed", "paused", "waiting-children");
        return {
            waiting: raw.waiting ?? 0,
            delayed: raw.delayed ?? 0,
            active: raw.active ?? 0,
            completed: raw.completed ?? 0,
            failed: raw.failed ?? 0,
            paused: raw.paused ?? 0,
            stalled: raw["waiting-children"] ?? 0,
        };
    }

    async remove(queueName: string, id: string): Promise<boolean> {
        const raw = await (await this.queue(queueName)).getJob(id);
        if (!raw) return false;
        await raw.remove();
        return true;
    }

    async retry(queueName: string, id: string): Promise<boolean> {
        const raw = await (await this.queue(queueName)).getJob(id);
        if (!raw) return false;
        await raw.retry();
        return true;
    }

    async pause(queueName: string): Promise<void> {
        await (await this.queue(queueName)).pause();
    }

    async resume(queueName: string): Promise<void> {
        await (await this.queue(queueName)).resume();
    }

    async drain(queueName: string): Promise<void> {
        await (await this.queue(queueName)).drain();
    }

    async isEmpty(queueName: string): Promise<boolean> {
        return (await this.counts(queueName)).waiting === 0;
    }

    async claim(queueName: string, limit: number): Promise<JobInterface[]> {
        const queue = await this.queue(queueName);
        const jobs: JobInterface[] = [];
        // BullMQ's public API does not expose a claim call. `getNextJob` is the
        // documented worker primitive and is used when available.
        if (typeof queue.getNextJob === "function") {
            for (let index = 0; index < limit; index++) {
                const raw = await queue.getNextJob();
                if (!raw) break;
                jobs.push(this.toJob(raw, queueName));
            }
            return jobs;
        }
        const waiting = await queue.getJobs(["waiting"], 0, Math.max(0, limit - 1));
        return waiting.map((raw: any) => this.toJob(raw, queueName));
    }

    async complete(queueName: string, id: string, result?: any): Promise<void> {
        const raw = await (await this.queue(queueName)).getJob(id);
        await raw?.moveToCompleted(result, undefined, true);
    }

    async fail(queueName: string, id: string, error: string, retry: boolean): Promise<void> {
        const raw = await (await this.queue(queueName)).getJob(id);
        await raw?.moveToFailed(new Error(error), undefined, !retry);
    }

    async stalled(queueName: string, ids: string[]): Promise<void> {
        const queue = await this.queue(queueName);
        for (const id of ids) {
            const raw = await queue.getJob(id);
            await raw?.moveToWait?.();
        }
    }

    async list(queueName: string, status?: JobStatus): Promise<JobInterface[]> {
        const queue = await this.queue(queueName);
        const raw = await queue.getJobs(status ? [status] : ["waiting", "active", "delayed", "completed", "failed"]);
        return raw.map((job: any) => this.toJob(job, queueName));
    }
}

function mapStatus(raw: any): JobStatus {
    if (raw.finishedOn && raw.failedReason) return "failed";
    if (raw.finishedOn) return raw.returnvalue !== undefined ? "completed" : "completed";
    if (raw.processedOn) return "active";
    if (raw.delay) return "delayed";
    return "waiting";
}

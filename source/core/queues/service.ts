import type {
    JobInterface,
    JobOptionsInterface,
    JobStatus,
    JobQueueBackendInterface,
    QueueCountsInterface,
    QueueServiceInterface,
} from "../../types/queues.ts";
import { Injection } from "../injection/injection.ts";
import { QueueRegistry } from "./registry.ts";

const MAX_PAYLOAD_BYTES = 1_048_576;

function payloadBytes(value: unknown): number {
    try {
        return new TextEncoder().encode(JSON.stringify(value)).byteLength;
    } catch {
        return Number.POSITIVE_INFINITY;
    }
}

type BackendResolver = JobQueueBackendInterface | (() => Promise<JobQueueBackendInterface>);

/**
 * Public queue API (spec 008). One instance per queue; resolved through
 * `@InjectQueue("emails")`. The backend is resolved lazily so the service can
 * be injected while the application is still booting.
 */
export class QueueService<TData = any> implements QueueServiceInterface<TData> {
    constructor(
        public readonly name: string,
        private readonly backend: BackendResolver,
    ) {}

    token(): string {
        return `queue:${this.name}`;
    }

    private async resolveBackend(): Promise<JobQueueBackendInterface> {
        return typeof this.backend === "function" ? this.backend() : this.backend;
    }

    async add(name: string, data: TData, options: JobOptionsInterface = {}): Promise<JobInterface<TData>> {
        this.assertPayload(data);
        const backend = await this.resolveBackend();
        const config = QueueRegistry.queue(this.name);
        return backend.add(this.name, name, data, {
            ...(config?.attempts !== undefined ? { attempts: config.attempts } : {}),
            ...options,
        }) as Promise<JobInterface<TData>>;
    }

    async addBulk(
        jobs: Array<{ name: string; data: TData; options?: JobOptionsInterface }>,
    ): Promise<Array<JobInterface<TData>>> {
        for (const job of jobs) this.assertPayload(job.data);
        const backend = await this.resolveBackend();
        return backend.addBulk(this.name, jobs) as Promise<Array<JobInterface<TData>>>;
    }

    async getJob(id: string): Promise<JobInterface<TData> | undefined> {
        const backend = await this.resolveBackend();
        return backend.get(this.name, id) as Promise<JobInterface<TData> | undefined>;
    }

    async counts(): Promise<QueueCountsInterface> {
        const backend = await this.resolveBackend();
        return backend.counts(this.name);
    }

    async remove(id: string): Promise<boolean> {
        const backend = await this.resolveBackend();
        return backend.remove(this.name, id);
    }

    async retry(id: string): Promise<boolean> {
        const backend = await this.resolveBackend();
        return backend.retry(this.name, id);
    }

    async pause(): Promise<void> {
        const backend = await this.resolveBackend();
        return backend.pause(this.name);
    }

    async resume(): Promise<void> {
        const backend = await this.resolveBackend();
        return backend.resume(this.name);
    }

    async drain(): Promise<void> {
        const backend = await this.resolveBackend();
        return backend.drain(this.name);
    }

    async isEmpty(): Promise<boolean> {
        const backend = await this.resolveBackend();
        return backend.isEmpty(this.name);
    }

    async list(status?: JobStatus): Promise<JobInterface<TData>[]> {
        const backend = await this.resolveBackend();
        return backend.list(this.name, status) as Promise<JobInterface<TData>[]>;
    }

    /** Register this queue service in the container for `@InjectQueue()`. */
    register(): this {
        Injection.setValue(`queue:${this.name}`, this);
        return this;
    }

    private assertPayload(data: TData): void {
        const config = QueueRegistry.queue(this.name);
        const allowed = config?.maxPayloadBytes ?? MAX_PAYLOAD_BYTES;
        const bytes = payloadBytes(data);
        if (bytes > allowed) {
            throw new Error(
                `Job payload for queue "${this.name}" exceeds ${allowed} bytes (received ${bytes}). ` +
                    `Reduce the payload or reference the data by id.`,
            );
        }
    }
}

export function resolveQueueToken(name: string): string {
    return `queue:${name}`;
}

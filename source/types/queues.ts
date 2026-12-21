/**
 * Distributed job queues (spec 008). Bull/BullMQ is an optional dependency:
 * the in-memory backend provides the same contract for tests and development.
 */
import type { TSchema } from "@sinclair/typebox";
import type { ConstructorType } from "./contruct.ts";

export type JobStatus = "waiting" | "delayed" | "active" | "completed" | "failed" | "paused" | "stalled" | "unknown";

export interface QueueRetryBackoffInterface {
    type: "fixed" | "linear" | "exponential";
    delay: number;
}

export interface JobOptionsInterface {
    delay?: number;
    attempts?: number;
    backoff?: QueueRetryBackoffInterface;
    priority?: number;
    jobId?: string;
    removeOnComplete?: boolean | number;
    removeOnFail?: boolean | number;
    repeat?: {
        every?: number;
        cron?: string;
        limit?: number;
        tz?: string;
    };
    timeout?: number;
    /** Deduplication key. Jobs with the same key are coalesced. */
    deduplicationId?: string;
    /** Parent relationship used by flows. */
    parent?: { id: string; queue: string };
    /** Child jobs created together with this job. */
    children?: Array<{ name: string; data: any; options?: JobOptionsInterface }>;
    /** Arbitrary correlation metadata. */
    metadata?: Record<string, unknown>;
}

export interface JobInterface<TData = any, TResult = any> {
    id: string;
    name: string;
    queue: string;
    data: TData;
    status: JobStatus;
    progress: number;
    attemptsMade: number;
    timestamp: number;
    processedAt?: number;
    finishedAt?: number;
    failedReason?: string;
    returnValue?: TResult;
    opts: JobOptionsInterface;
    parent?: { id: string; queue: string };
}

export interface QueueConfigInterface {
    concurrency?: number;
    rateLimit?: { max: number; duration: number };
    attempts?: number;
    backoff?: QueueRetryBackoffInterface;
    lockDurationMs?: number;
    stalledIntervalMs?: number;
    maxStalledCount?: number;
    /** Maximum job payload, in bytes. @default 1048576 */
    maxPayloadBytes?: number;
    /** Timeout applied to each processor invocation. */
    timeoutMs?: number;
}

export interface QueuesConfigInterface {
    /** Defaults to `false`. */
    enabled?: boolean;
    /** Redis connection. `url` accepts a literal in development only. */
    connection?: { url?: string; urlEnv?: string; prefix?: string };
    /** Queue name prefix. @default 'raiton:jobs' */
    prefix?: string;
    defaultJobOptions?: JobOptionsInterface;
    queues?: Record<string, QueueConfigInterface>;
    /** Readiness checks. */
    health?: { enabled?: boolean; timeoutMs?: number };
    /** Bull Board integration, opt-in and protected. */
    board?: {
        enabled?: boolean;
        path?: string;
        /** Only mount in development. @default true */
        developmentOnly?: boolean;
        /** Auth strategy used to protect the board. */
        strategy?: string;
        roles?: string[];
    };
    /** Graceful shutdown drain timeout. @default 10000 */
    shutdownTimeoutMs?: number;
}

export interface ProcessMetadataInterface {
    name: string;
    propertyKey: string;
    concurrency?: number;
    options?: QueueConfigInterface;
}

export interface ProcessorMetadataInterface {
    name: string;
    queue: string;
    processes: ProcessMetadataInterface[];
    events: Array<{ event: WorkerEventName; propertyKey: string }>;
}

export type WorkerEventName = "completed" | "failed" | "active" | "stalled" | "error" | "drained" | "progress";

export interface ProcessorRegistrationInterface {
    name: string;
    queue: string;
    construct: ConstructorType;
    metadata: ProcessorMetadataInterface;
    file?: string;
    instance?: any;
}

export interface QueueCountsInterface {
    waiting: number;
    delayed: number;
    active: number;
    completed: number;
    failed: number;
    paused: number;
    stalled: number;
}

export interface QueueServiceInterface<TData = any> {
    readonly name: string;
    add(name: string, data: TData, options?: JobOptionsInterface): Promise<JobInterface<TData>>;
    addBulk(
        jobs: Array<{ name: string; data: TData; options?: JobOptionsInterface }>,
    ): Promise<Array<JobInterface<TData>>>;
    getJob(id: string): Promise<JobInterface<TData> | undefined>;
    counts(): Promise<QueueCountsInterface>;
    remove(id: string): Promise<boolean>;
    retry(id: string): Promise<boolean>;
    pause(): Promise<void>;
    resume(): Promise<void>;
    drain(): Promise<void>;
    isEmpty(): Promise<boolean>;
}

export interface JobQueueBackendInterface {
    readonly name: string;
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    add(queue: string, name: string, data: any, options: JobOptionsInterface): Promise<JobInterface>;
    addBulk(
        queue: string,
        jobs: Array<{ name: string; data: any; options?: JobOptionsInterface }>,
    ): Promise<JobInterface[]>;
    get(queue: string, id: string): Promise<JobInterface | undefined>;
    counts(queue: string): Promise<QueueCountsInterface>;
    remove(queue: string, id: string): Promise<boolean>;
    retry(queue: string, id: string): Promise<boolean>;
    pause(queue: string): Promise<void>;
    resume(queue: string): Promise<void>;
    drain(queue: string): Promise<void>;
    isEmpty(queue: string): Promise<boolean>;
    claim(queue: string, limit: number): Promise<JobInterface[]>;
    complete(queue: string, id: string, result?: any): Promise<void>;
    fail(queue: string, id: string, error: string, retry: boolean): Promise<void>;
    stalled(queue: string, ids: string[]): Promise<void>;
    list(queue: string, status?: JobStatus): Promise<JobInterface[]>;
}

export interface WorkerOptionsInterface {
    concurrency?: number;
    lockDurationMs?: number;
    timeoutMs?: number;
    rateLimit?: { max: number; duration: number };
    stalledIntervalMs?: number;
}

export interface QueueEventPayloadInterface {
    queue: string;
    job?: JobInterface;
    error?: unknown;
    at: number;
}

export interface QueueMetricsInterface {
    added: number;
    completed: number;
    failed: number;
    retried: number;
    stalled: number;
    byQueue: Record<string, { added: number; completed: number; failed: number }>;
}

export interface QueueHarnessInterface {
    service(name: string): import("../core/queues/service.ts").QueueService;
    add<T>(queue: string, name: string, data: T, options?: JobOptionsInterface): Promise<JobInterface<T>>;
    process(name: string, handler: (job: JobInterface) => any, options?: QueueConfigInterface): Promise<void>;
    run(name: string): Promise<void>;
    counts(queue: string): Promise<QueueCountsInterface>;
    reset(): Promise<void>;
}

export interface QueueProcessorOptionsInterface {
    concurrency?: number;
    rateLimit?: { max: number; duration: number };
    lockDurationMs?: number;
    timeoutMs?: number;
}

export interface QueueProcessorMetadataOptionsInterface {
    queue?: string;
    concurrency?: number;
    rateLimit?: { max: number; duration: number };
    timeoutMs?: number;
}

export interface QueueSchemaInterface {
    name?: string;
    schema?: TSchema;
}

import { Logger } from "@protorians/logger";
import type {
    JobInterface,
    ProcessorRegistrationInterface,
    JobQueueBackendInterface,
    QueueConfigInterface,
    QueueEventPayloadInterface,
    QueueMetricsInterface,
    QueuesConfigInterface,
    WorkerEventName,
} from "../../types/queues.ts";
import { RaitonConfig } from "../config/config.ts";
import { Injection } from "../injection/index.ts";
import { metrics } from "../../framework/observability/metrics.ts";
import { QueueRegistry } from "./registry.ts";
import { MemoryJobBackend } from "./memory.backend.ts";
import { QueueService } from "./service.ts";

interface RunningWorker {
    registration: ProcessorRegistrationInterface;
    instance: any;
    stopping: boolean;
    loop?: Promise<void>;
}

/**
 * Queue runtime (spec 008). It owns the backend, the per-queue services and the
 * worker loops. BullMQ is loaded lazily only when a Redis connection is
 * configured; otherwise the in-memory backend is used.
 */
export class QueueManager {
    private static _instance: QueueManager | null = null;

    private backend?: JobQueueBackendInterface;
    private services = new Map<string, QueueService>();
    private workers = new Map<string, RunningWorker>();
    private config: QueuesConfigInterface = { enabled: false };
    private configured = false;
    private configuring?: Promise<void>;
    private running = false;
    private stalledTimer?: ReturnType<typeof setInterval>;
    private _metrics: QueueMetricsInterface = {
        added: 0,
        completed: 0,
        failed: 0,
        retried: 0,
        stalled: 0,
        byQueue: {},
    };

    static get current(): QueueManager {
        if (!this._instance) this._instance = new QueueManager();
        return this._instance;
    }

    static reset(): void {
        this._instance = null;
        QueueRegistry.clear();
    }

    get enabled(): boolean {
        return this.config.enabled === true;
    }

    get metrics(): QueueMetricsInterface {
        return this._metrics;
    }

    get isRunning(): boolean {
        return this.running;
    }

    async health(): Promise<{
        status: "healthy" | "degraded" | "unhealthy";
        enabled: boolean;
        running: boolean;
        backend?: string;
        queues: number;
        processors: number;
    }> {
        await this.configureFromProject().catch(() => undefined);
        const queues = QueueRegistry.queues().length;
        const processors = QueueRegistry.processors().length;
        if (!this.enabled) {
            return { status: "healthy", enabled: false, running: false, queues, processors };
        }
        if (!this.backend) {
            return { status: "unhealthy", enabled: true, running: false, queues, processors };
        }
        return {
            status: this.running ? "healthy" : "degraded",
            enabled: true,
            running: this.running,
            backend: this.backend.name,
            queues,
            processors,
        };
    }

    async configureFromProject(force = false): Promise<void> {
        if (this.configured && !force) return;
        if (this.configuring) return this.configuring;
        this.configuring = (async () => {
            this.config = {
                enabled: false,
                prefix: "raiton:jobs",
                ...(RaitonConfig.get("bull") ?? {}),
            };
            for (const [name, queue] of Object.entries(this.config.queues ?? {})) {
                QueueRegistry.registerQueue(name, queue);
            }
            if (this.enabled) {
                this.backend = await createBackend(this.config);
                await this.backend.connect();
            }
            this.configured = true;
        })();
        try {
            await this.configuring;
        } finally {
            this.configuring = undefined;
        }
    }

    service(name: string): QueueService {
        let service = this.services.get(name);
        if (!service) {
            service = new QueueService(name, async () => {
                await this.configureFromProject();
                if (!this.backend) {
                    throw new Error(
                        `Queue "${name}" is not available: bull queues are disabled. ` + `Set bull.enabled to true.`,
                    );
                }
                return this.backend;
            });
            service.register();
            this.services.set(name, service);
        }
        return service;
    }

    /**
     * Register a queue service before the runtime is configured. Used by
     * `@InjectQueue()` at decoration time; the backend is resolved on the
     * first call.
     */
    lazyService(name: string): QueueService {
        return this.service(name);
    }

    queueConfig(name: string): QueueConfigInterface {
        return { ...(QueueRegistry.queue(name) ?? {}) };
    }

    async start(): Promise<void> {
        await this.configureFromProject();
        if (!this.enabled || this.running || !this.backend) return;
        this.running = true;

        for (const name of QueueRegistry.queues()) this.service(name);
        for (const registration of QueueRegistry.processors()) {
            await this.startWorker(registration);
        }

        if (this.config.health?.enabled !== false) {
            this.stalledTimer = setInterval(() => {
                void this.sweepStalled();
            }, 30_000);
            (this.stalledTimer as any)?.unref?.();
        }
    }

    async stop(): Promise<void> {
        if (!this.running) return;
        this.running = false;
        if (this.stalledTimer) clearInterval(this.stalledTimer);
        this.stalledTimer = undefined;

        for (const worker of this.workers.values()) {
            worker.stopping = true;
        }
        const timeout = this.config.shutdownTimeoutMs ?? 10_000;
        await Promise.race([
            Promise.allSettled(
                [...this.workers.values()].map((worker) => worker.loop).filter(Boolean) as Promise<void>[],
            ),
            new Promise((resolve) => setTimeout(resolve, timeout)),
        ]);
        this.workers.clear();
        await this.backend?.disconnect();
    }

    async startWorker(registration: ProcessorRegistrationInterface): Promise<void> {
        await this.configureFromProject();
        if (!this.enabled) return;
        const key = `${registration.queue}:${registration.name}`;
        if (this.workers.has(key)) return;

        const instance =
            registration.instance ??
            (() => {
                try {
                    return Injection.get(registration.construct.name) ?? new (registration.construct as any)();
                } catch {
                    return new (registration.construct as any)();
                }
            })();
        registration.instance = instance;

        const worker: RunningWorker = {
            registration,
            instance,
            stopping: false,
        };
        this.workers.set(key, worker);
        if (this.running) worker.loop = this.consume(worker);
        this.service(registration.queue);
    }

    async stopWorker(queue: string, name: string): Promise<void> {
        const key = `${queue}:${name}`;
        const worker = this.workers.get(key);
        if (!worker) return;
        worker.stopping = true;
        await worker.loop;
        this.workers.delete(key);
    }

    private async consume(worker: RunningWorker): Promise<void> {
        const { registration, instance } = worker;
        const queue = registration.queue;
        const config = this.queueConfig(queue);
        const concurrency = Math.max(1, config.concurrency ?? registration.metadata.processes[0]?.concurrency ?? 1);
        const timeoutMs = config.timeoutMs ?? registration.metadata.processes[0]?.options?.timeoutMs ?? 0;
        const inFlight = new Set<Promise<void>>();
        let windowStart = Date.now();
        let windowCount = 0;

        while (!worker.stopping && this.running) {
            const backend = this.backend!;
            const available = concurrency - inFlight.size;
            if (available <= 0) {
                await Promise.race(inFlight);
                continue;
            }

            if (config.rateLimit) {
                if (Date.now() - windowStart >= config.rateLimit.duration) {
                    windowStart = Date.now();
                    windowCount = 0;
                }
                if (windowCount >= config.rateLimit.max) {
                    await new Promise((resolve) =>
                        setTimeout(resolve, Math.max(10, config.rateLimit!.duration - (Date.now() - windowStart))),
                    );
                    continue;
                }
            }

            let jobs: JobInterface[];
            try {
                jobs = await backend.claim(queue, available);
            } catch (error: any) {
                Logger.error(`[queue] claim failed for "${queue}": ${error?.message ?? error}`);
                await new Promise((resolve) => setTimeout(resolve, 500));
                continue;
            }
            if (!jobs.length) {
                await new Promise((resolve) => setTimeout(resolve, 50));
                continue;
            }

            for (const job of jobs) {
                windowCount += 1;
                this.emit(registration, instance, "active", { queue, job, at: Date.now() });
                const promise = this.runJob(worker, job, timeoutMs).finally(() => {
                    inFlight.delete(promise);
                });
                inFlight.add(promise);
            }
        }

        await Promise.allSettled([...inFlight]);
    }

    private async runJob(worker: RunningWorker, job: JobInterface, timeoutMs: number): Promise<void> {
        const { registration, instance } = worker;
        const process = registration.metadata.processes.find((entry) => entry.name === job.name);
        if (!process) {
            await this.backend!.fail(job.queue, job.id, `No processor for job "${job.name}"`, false);
            this.bump(job.queue, "failed");
            this.emit(registration, instance, "failed", {
                queue: job.queue,
                job,
                at: Date.now(),
                error: new Error("No processor"),
            });
            return;
        }

        const handler = instance[process.propertyKey];
        try {
            if (typeof handler !== "function") throw new Error(`Processor method "${process.propertyKey}" is missing`);
            const invocation = Promise.resolve(handler.call(instance, job));
            const result =
                timeoutMs > 0
                    ? await Promise.race([
                          invocation,
                          new Promise((_, reject) =>
                              setTimeout(() => reject(new Error(`Job timed out after ${timeoutMs}ms`)), timeoutMs),
                          ),
                      ])
                    : await invocation;
            await this.backend!.complete(job.queue, job.id, result);
            this.bump(job.queue, "completed");
            job.status = "completed";
            this.emit(registration, instance, "completed", { queue: job.queue, job, at: Date.now() });
        } catch (error: any) {
            await this.backend!.fail(job.queue, job.id, String(error?.message ?? error), true);
            this.bump(job.queue, "failed");
            this.emit(registration, instance, "failed", { queue: job.queue, job, error, at: Date.now() });
        }
    }

    private emit(
        registration: ProcessorRegistrationInterface,
        instance: any,
        event: WorkerEventName,
        payload: QueueEventPayloadInterface,
    ): void {
        for (const handler of registration.metadata.events.filter((entry) => entry.event === event)) {
            try {
                instance[handler.propertyKey]?.(payload.job, payload.error);
            } catch (error: any) {
                Logger.debug(`[queue] ${event} handler failed`, error?.message ?? error);
            }
        }
        if (RaitonConfig.getObservability().mode !== "off") {
            metrics.increment("queue_job_events_total", {
                queue: payload.queue,
                event,
            });
        }
    }

    private bump(queue: string, kind: "added" | "completed" | "failed" | "retried" | "stalled"): void {
        this._metrics[kind] += 1;
        const bucket = this._metrics.byQueue[queue] ?? { added: 0, completed: 0, failed: 0 };
        if (kind === "added" || kind === "completed" || kind === "failed") bucket[kind] += 1;
        this._metrics.byQueue[queue] = bucket;
    }

    private async sweepStalled(): Promise<void> {
        if (!this.backend || !this.running) return;
        const backend = this.backend as any;
        if (typeof backend.detectStalled !== "function") return;
        for (const queue of new Set(QueueRegistry.processors().map((process) => process.queue))) {
            const stalled = await backend.detectStalled(queue);
            if (stalled.length) {
                this._metrics.stalled += stalled.length;
                for (const registration of QueueRegistry.processors(queue)) {
                    this.emit(registration, registration.instance, "stalled", {
                        queue,
                        job: stalled[0],
                        at: Date.now(),
                    });
                }
            }
        }
    }
}

async function createBackend(config: QueuesConfigInterface): Promise<JobQueueBackendInterface> {
    const url =
        config.connection?.url ??
        (config.connection?.urlEnv ? process.env[config.connection.urlEnv] : undefined) ??
        process.env.REDIS_URL;
    if (!url) return new MemoryJobBackend();

    try {
        const { BullQueueBackend } = await import("./bull/backend.ts");
        return new BullQueueBackend({
            url,
            prefix: config.prefix ?? "raiton:jobs",
        });
    } catch (error: any) {
        throw new Error(
            `Bull queues are enabled and REDIS is configured, but the optional "bullmq" package ` +
                `could not be loaded: ${error?.message ?? error}. Install bullmq or remove bull.connection.`,
        );
    }
}

export const queueManager = QueueManager.current;

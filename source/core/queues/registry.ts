import type {
    ProcessorRegistrationInterface,
    QueueConfigInterface,
    QueueProcessorMetadataOptionsInterface,
} from "../../types/queues.ts";

/**
 * Queue and processor registry (spec 008). Queues are declared by config or by
 * `@Processor()`; processors are discovered like any other artifact.
 */
export class QueueRegistry {
    private static _queues = new Map<string, QueueConfigInterface>();
    private static _processors = new Map<string, ProcessorRegistrationInterface>();

    static registerQueue(name: string, config: QueueConfigInterface = {}): void {
        this._queues.set(name, { ...(this._queues.get(name) ?? {}), ...config });
    }

    static queue(name: string): QueueConfigInterface | undefined {
        return this._queues.get(name);
    }

    static queues(): string[] {
        return [...this._queues.keys()].sort();
    }

    static queueConfigs(): Record<string, QueueConfigInterface> {
        return Object.fromEntries([...this._queues].sort(([left], [right]) => left.localeCompare(right)));
    }

    static registerProcessor(registration: ProcessorRegistrationInterface): void {
        const key = `${registration.queue}:${registration.name}`;
        const existing = this._processors.get(key);
        if (
            existing &&
            existing.construct.name !== registration.construct.name &&
            existing.name !== registration.name
        ) {
            throw new Error(
                `Duplicate queue processor "${registration.name}" for queue "${registration.queue}". ` +
                    `Rename one processor or change its queue.`,
            );
        }
        this._processors.set(key, registration);
        this.registerQueue(registration.queue, {});
    }

    static processors(queue?: string): ProcessorRegistrationInterface[] {
        return [...this._processors.values()]
            .filter((entry) => !queue || entry.queue === queue)
            .sort((left, right) => `${left.queue}:${left.name}`.localeCompare(`${right.queue}:${right.name}`));
    }

    static processor(queue: string, name: string): ProcessorRegistrationInterface | undefined {
        return this._processors.get(`${queue}:${name}`);
    }

    static clear(): void {
        this._queues.clear();
        this._processors.clear();
    }
}

export function queueOptionsFromConfig(
    config: QueueConfigInterface | undefined,
): QueueProcessorMetadataOptionsInterface {
    if (!config) return {};
    return {
        concurrency: config.concurrency,
        rateLimit: config.rateLimit,
        timeoutMs: config.timeoutMs,
    };
}

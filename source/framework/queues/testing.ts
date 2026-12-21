import type {
    JobInterface,
    JobOptionsInterface,
    QueueConfigInterface,
    QueueCountsInterface,
    QueueHarnessInterface,
} from "../../types/queues.ts";
import { QueueManager } from "../../core/queues/manager.ts";
import { QueueRegistry } from "../../core/queues/registry.ts";
import { QueueService } from "../../core/queues/service.ts";
import { MemoryJobBackend } from "../../core/queues/memory.backend.ts";

/**
 * Queue harness (spec 008 T028). It uses the in-memory backend and the real
 * service, so tests never need Redis.
 */
export function createQueueHarness(): QueueHarnessInterface {
    const manager = QueueManager.current;
    const backend = new MemoryJobBackend();
    const services = new Map<string, QueueService>();
    const processors = new Map<string, (job: JobInterface) => any>();

    void backend.connect();

    const service = (name: string): QueueService => {
        let entry = services.get(name);
        if (!entry) {
            entry = new QueueService(name, backend);
            services.set(name, entry);
        }
        return entry;
    };

    return {
        service,
        async add(queue, name, data, options) {
            QueueRegistry.registerQueue(queue, {});
            return service(queue).add(name, data, options);
        },
        async process(name, handler) {
            processors.set(name, handler);
        },
        async run(name) {
            const handler = processors.get(name);
            if (!handler) return;
            const claimed = await backend.claim(name, 100);
            for (const job of claimed) {
                try {
                    const result = await handler(job);
                    await backend.complete(name, job.id, result);
                } catch (error: any) {
                    await backend.fail(name, job.id, String(error?.message ?? error), false);
                }
            }
        },
        async counts(queue: string): Promise<QueueCountsInterface> {
            return backend.counts(queue);
        },
        async reset() {
            services.clear();
            processors.clear();
            QueueRegistry.clear();
            await manager.stop();
            manager.configureFromProject(false);
        },
    };
}

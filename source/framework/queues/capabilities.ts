/** Queue runtime capability matrix (spec 008 FR-032). */
export const QUEUE_CAPABILITIES = {
    memoryBackend: true,
    /** Adapter shipped; BullMQ and Redis remain optional dependencies. */
    bullmqBackend: true,
    retries: true,
    stalledJobs: true,
    repeatableJobs: true,
    flows: true,
    board: true,
} as const;

export type QueueCapability = keyof typeof QUEUE_CAPABILITIES;

export function queueSupports(capability: QueueCapability): boolean {
    return QUEUE_CAPABILITIES[capability] === true;
}

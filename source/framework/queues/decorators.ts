import "reflect-metadata";
import { LifetimeEnum } from "@protorians/core";
import { Injectable, Inject } from "../decorators/injection.decorator.ts";
import { QueueRegistry } from "../../core/queues/registry.ts";
import { QueueManager } from "../../core/queues/manager.ts";
import type {
    ProcessMetadataInterface,
    ProcessorMetadataInterface,
    QueueProcessorMetadataOptionsInterface,
    QueueProcessorOptionsInterface,
    WorkerEventName,
} from "../../types/queues.ts";

export const QUEUE_PROCESSOR_METADATA = Symbol.for("raiton:queue:processor");

function processorMetadata(target: any): ProcessorMetadataInterface {
    let metadata = Reflect.getMetadata(QUEUE_PROCESSOR_METADATA, target) as ProcessorMetadataInterface | undefined;
    if (!metadata) {
        metadata = { name: target.name, queue: "default", processes: [], events: [] };
        Reflect.defineMetadata(QUEUE_PROCESSOR_METADATA, metadata, target);
        Reflect.defineMetadata(QUEUE_PROCESSOR_METADATA, metadata, target.prototype);
    }
    return metadata;
}

/**
 * Mark a class as a queue processor. Processors are DI singletons and are
 * discovered like any other artifact.
 */
export function Processor(queue = "default", options: QueueProcessorMetadataOptionsInterface = {}) {
    return (target: any) => {
        const metadata = processorMetadata(target);
        metadata.name = target.name;
        metadata.queue = options.queue ?? queue;
        Reflect.defineMetadata(QUEUE_PROCESSOR_METADATA, metadata, target);
        Reflect.defineMetadata(QUEUE_PROCESSOR_METADATA, metadata, target.prototype);

        QueueRegistry.registerQueue(metadata.queue, {
            ...(options.concurrency !== undefined ? { concurrency: options.concurrency } : {}),
            ...(options.rateLimit !== undefined ? { rateLimit: options.rateLimit } : {}),
            ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
        });

        Injectable(LifetimeEnum.SINGLETON, target.name)(target);
        QueueRegistry.registerProcessor({
            name: metadata.name,
            queue: metadata.queue,
            construct: target,
            metadata,
        });
    };
}

/** Alias used by queue-first applications. */
export function Queue(queue = "default", options: QueueProcessorMetadataOptionsInterface = {}) {
    return Processor(queue, options);
}

/** Bind a method to a job name. */
export function Process(name: string, options: QueueProcessorOptionsInterface = {}) {
    return (target: any, propertyKey: string) => {
        const metadata = processorMetadata(target);
        const process: ProcessMetadataInterface = {
            name,
            propertyKey,
            ...(options.concurrency !== undefined ? { concurrency: options.concurrency } : {}),
            options: { ...options },
        };
        metadata.processes.push(process);
        Reflect.defineMetadata(QUEUE_PROCESSOR_METADATA, metadata, target);
    };
}

/** Bind a method to a worker lifecycle event. */
export function OnWorkerEvent(event: WorkerEventName) {
    return (target: any, propertyKey: string) => {
        const metadata = processorMetadata(target);
        metadata.events.push({ event, propertyKey });
        Reflect.defineMetadata(QUEUE_PROCESSOR_METADATA, metadata, target);
    };
}

/**
 * Inject a queue service. The service is registered immediately with a lazy
 * backend so it can be resolved while the application is still booting.
 */
export function InjectQueue(name: string) {
    QueueManager.current.lazyService(name);
    return Inject(`queue:${name}`);
}

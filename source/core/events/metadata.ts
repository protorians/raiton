import "reflect-metadata";
import { METADATA_KEYS } from "../../framework/constants/decorators.constant.ts";
import { EventError } from "./errors.ts";
import type {
    EventHandlerMetadataInterface,
    EventSubscriberMetadataInterface,
    EventSubscriberOptionsInterface,
    EventSubscriberRegistrationInterface,
    OnEventOptionsInterface,
} from "../../types/events.ts";
import type { ConstructorType } from "../../types/contruct.ts";

const GLOBAL_KEY = Symbol.for("raiton:event:subscribers");

interface SubscriberStore {
    entries: Map<string, EventSubscriberRegistrationInterface>;
}

function store(): SubscriberStore {
    const global = globalThis as any;
    if (!global[GLOBAL_KEY]) global[GLOBAL_KEY] = { entries: new Map() } satisfies SubscriberStore;
    return global[GLOBAL_KEY] as SubscriberStore;
}

function holderOf(target: any): any {
    return target?.prototype ?? target;
}

export function getEventSubscriberMetadata(target: any): EventSubscriberMetadataInterface {
    const holder = holderOf(target);
    let metadata: EventSubscriberMetadataInterface | undefined = Reflect.getMetadata(
        METADATA_KEYS.EVENT_SUBSCRIBER,
        holder,
    );
    if (!metadata) {
        const name = typeof target?.name === "string" ? target.name : holder?.constructor?.name;
        metadata = {
            name: name && name !== "Object" ? name : "EventSubscriber",
            options: {},
            handlers: [],
        };
        Reflect.defineMetadata(METADATA_KEYS.EVENT_SUBSCRIBER, metadata, holder);
    }
    return metadata;
}

export function getEventHandlerMetadata(target: any): EventHandlerMetadataInterface[] {
    const holder = holderOf(target);
    return Reflect.getMetadata(METADATA_KEYS.EVENT_HANDLERS, holder) ?? [];
}

export function pushEventHandler(target: any, handler: EventHandlerMetadataInterface): void {
    const holder = holderOf(target);
    const handlers = [...getEventHandlerMetadata(holder)];
    const duplicate = handlers.find(
        (entry) =>
            entry.propertyKey === handler.propertyKey &&
            entry.eventName === handler.eventName &&
            (entry.eventVersion ?? handler.eventVersion) === (handler.eventVersion ?? entry.eventVersion),
    );
    if (duplicate) {
        throw new EventError("EVENT_HANDLER_DUPLICATE", {
            message: `Handler "${handler.propertyKey}" is declared twice for ${handler.eventName}@${handler.eventVersion ?? "*"}`,
        });
    }
    handlers.push(handler);
    Reflect.defineMetadata(METADATA_KEYS.EVENT_HANDLERS, handlers, holder);
    const metadata = getEventSubscriberMetadata(holder);
    metadata.handlers = handlers;
}

function assertPositiveInteger(value: unknown, field: string, minimum = 1): void {
    if (value === undefined) return;
    if (!Number.isInteger(value) || Number(value) < minimum) {
        throw new EventError("EVENT_CONTRACT_INVALID", {
            message: `${field} must be an integer >= ${minimum}`,
        });
    }
}

export function validateEventSubscriberOptions(options: EventSubscriberOptionsInterface = {}): void {
    if (options.name !== undefined && (typeof options.name !== "string" || !options.name.trim())) {
        throw new EventError("EVENT_CONTRACT_INVALID", { message: "subscriber name must be a non-empty string" });
    }
    if (options.transport !== undefined && (typeof options.transport !== "string" || !options.transport.trim())) {
        throw new EventError("EVENT_CONTRACT_INVALID", { message: "subscriber transport must be a non-empty string" });
    }
    if (options.queue !== undefined && (typeof options.queue !== "string" || !options.queue.trim())) {
        throw new EventError("EVENT_CONTRACT_INVALID", { message: "subscriber queue must be a non-empty string" });
    }
    if (options.group !== undefined && (typeof options.group !== "string" || !options.group.trim())) {
        throw new EventError("EVENT_CONTRACT_INVALID", { message: "subscriber group must be a non-empty string" });
    }
    assertPositiveInteger(options.concurrency, "subscriber concurrency", 1);
    assertPositiveInteger(options.prefetch, "subscriber prefetch", 0);
    assertPositiveInteger(options.maxInFlight, "subscriber maxInFlight", 1);
    assertPositiveInteger(options.retries, "subscriber retries", 0);
    if (options.timeout !== undefined && (!Number.isInteger(options.timeout) || Number(options.timeout) <= 0)) {
        throw new EventError("EVENT_CONTRACT_INVALID", { message: "subscriber timeout must be a positive integer" });
    }
    if (options.ack !== undefined && !["auto", "manual"].includes(options.ack)) {
        throw new EventError("EVENT_CONTRACT_INVALID", { message: "subscriber ack must be 'auto' or 'manual'" });
    }
    if (options.broadcast === true && options.group) {
        throw new EventError("EVENT_CONTRACT_INVALID", {
            message: `Subscriber "${options.name ?? "anonymous"}" cannot combine broadcast and group`,
        });
    }
    if (options.retry) {
        assertPositiveInteger(options.retry.attempts, "retry.attempts", 0);
        assertPositiveInteger(options.retry.baseDelayMs, "retry.baseDelayMs", 0);
        assertPositiveInteger(options.retry.maxDelayMs, "retry.maxDelayMs", 0);
        if (options.retry.backoff && !["fixed", "linear", "exponential"].includes(options.retry.backoff)) {
            throw new EventError("EVENT_CONTRACT_INVALID", {
                message: "retry.backoff must be fixed, linear or exponential",
            });
        }
    }
}

export function effectiveHandlerOptions(
    subscriber: EventSubscriberOptionsInterface,
    handler: OnEventOptionsInterface,
): EventSubscriberOptionsInterface {
    return {
        ...subscriber,
        ...handler,
        retry: handler.retry ? { ...(subscriber.retry ?? {}), ...handler.retry } : subscriber.retry,
    };
}

export function registerEventSubscriber(
    construct: ConstructorType,
    metadata: Partial<Pick<EventSubscriberRegistrationInterface, "file" | "origin" | "package">> = {},
): EventSubscriberRegistrationInterface {
    const subscriber = getEventSubscriberMetadata((construct as any).prototype ?? construct);
    const name = subscriber.name || (construct as any).name;
    if (!name) {
        throw new EventError("EVENT_SUBSCRIBER_EMPTY", { message: "An event subscriber must have a name" });
    }
    if (!subscriber.handlers.length) {
        throw new EventError("EVENT_SUBSCRIBER_EMPTY", {
            message: `Event subscriber "${name}" declares no @OnEvent handler`,
            subscriber: name,
        });
    }
    validateEventSubscriberOptions(subscriber.options);
    for (const handler of subscriber.handlers) {
        validateEventSubscriberOptions(effectiveHandlerOptions(subscriber.options, handler.options));
    }

    const existing = store().entries.get(name);
    if (existing && existing.construct !== construct) {
        throw new EventError("EVENT_SUBSCRIBER_DUPLICATE", {
            message: `Event subscriber "${name}" is already registered by another class`,
            subscriber: name,
        });
    }

    const entry: EventSubscriberRegistrationInterface = {
        name,
        construct,
        metadata: subscriber,
        ...(metadata.file ? { file: metadata.file } : {}),
        ...(metadata.origin ? { origin: metadata.origin } : {}),
        ...(metadata.package ? { package: metadata.package } : {}),
    };
    store().entries.set(name, entry);
    return entry;
}

export function unregisterEventSubscriber(constructOrName: string | ConstructorType): boolean {
    if (typeof constructOrName === "string") return store().entries.delete(constructOrName);
    const metadata = getEventSubscriberMetadata((constructOrName as any).prototype ?? constructOrName);
    const name = metadata.name || (constructOrName as any).name;
    return store().entries.delete(name);
}

export function getEventSubscriber(name: string): EventSubscriberRegistrationInterface | undefined {
    return store().entries.get(name);
}

export function getEventSubscriberRegistry(): Map<string, EventSubscriberRegistrationInterface> {
    return store().entries;
}

export function getEventSubscribers(): EventSubscriberRegistrationInterface[] {
    return [...store().entries.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export function clearEventSubscriberRegistry(): void {
    store().entries.clear();
}

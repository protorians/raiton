import "reflect-metadata";
import {LifetimeEnum} from "@protorians/core";
import {Injectable} from "./injection.decorator.ts";
import {
    getEventSubscriberMetadata,
    pushEventHandler,
    validateEventSubscriberOptions,
} from "../../core/events/metadata.ts";
import type {
    EventDefinition,
    EventSubscriberOptionsInterface,
    OnEventOptionsInterface,
} from "../../types/events.ts";

function parseEventReference(event: EventDefinition<any> | string): {
    name: string;
    version?: number;
} {
    if (typeof event === "string") {
        const match = event.match(/^(.+)@(\d+)$/);
        if (match) return {name: match[1], version: Number(match[2])};
        return {name: event};
    }
    if (event && typeof event === "object" && typeof event.name === "string") {
        return {name: event.name, version: event.version};
    }
    throw new TypeError("OnEvent expects an event contract or a non-empty event name");
}

/**
 * Mark a class as an event subscriber. Subscribers are DI singletons and can
 * declare any number of `@OnEvent()` handlers.
 *
 * @example
 * ```ts
 * @EventSubscriber({ name: "user-events", transport: "memory" })
 * class UserEventsSubscriber {
 *   @OnEvent(UserCreated)
 *   async created(ctx: EventContextInterface<UserCreatedPayload>) { ... }
 * }
 * ```
 */
export function EventSubscriber(options: EventSubscriberOptionsInterface = {}) {
    return (target: any) => {
        const metadata = getEventSubscriberMetadata(target.prototype ?? target);
        const name = options.name || target.name;
        metadata.name = name;
        metadata.options = {
            ...metadata.options,
            ...options,
            name,
            retry: options.retry ?? metadata.options.retry,
        };
        validateEventSubscriberOptions(metadata.options);
        Injectable(LifetimeEnum.SINGLETON, name)(target);
    };
}

/**
 * Bind a method to an event contract (typed) or to a `name`/`name@version`
 * string. Method options override the subscriber defaults.
 */
export function OnEvent(
    event: EventDefinition<any> | string,
    options: OnEventOptionsInterface = {},
) {
    const reference = parseEventReference(event);
    return (target: any, propertyKey: string | symbol) => {
        if (typeof propertyKey === "symbol") {
            throw new TypeError("OnEvent cannot be applied to a symbol-named method");
        }
        pushEventHandler(target, {
            eventName: reference.name,
            ...(reference.version !== undefined ? {eventVersion: reference.version} : {}),
            propertyKey,
            options,
            ...(options.filter ? {filter: options.filter} : {}),
            priority: options.priority ?? 0,
        });
    };
}

/** Alias kept expressive for generated code. */
export {OnEvent as EventHandler};

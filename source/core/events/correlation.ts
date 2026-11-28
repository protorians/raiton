import {AsyncLocalStorage} from "node:async_hooks";

export interface EventCorrelationContext {
    requestId?: string;
    correlationId?: string;
    causationId?: string;
    traceparent?: string;
    eventId?: string;
    eventName?: string;
    subscriber?: string;
}

const storage = new AsyncLocalStorage<EventCorrelationContext>();

export function currentEventCorrelation(): EventCorrelationContext | undefined {
    return storage.getStore();
}

export function runWithEventCorrelation<T>(
    context: EventCorrelationContext,
    callable: () => T,
): T {
    return storage.run(context, callable);
}

/**
 * Attach the HTTP request correlation to the current async context. Used by
 * `Application.handle()` so an `EventBus.publish()` performed by a controller
 * inherits the request id as its default `correlationId`.
 */
export function enterRequestCorrelation(context: EventCorrelationContext): void {
    storage.enterWith(context);
}

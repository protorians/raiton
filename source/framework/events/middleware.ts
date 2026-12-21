import { Logger } from "@protorians/logger";
import type { EventContextInterface, EventMiddlewareType, EventRetryPolicyInterface } from "../../types/events.ts";
import { resolveRetryPolicy, retryDelay, waitDelay } from "../../core/events/retry.ts";

export interface EventLoggingMiddlewareOptions {
    /** Log payloads only when explicitly enabled (development only). */
    payload?: boolean;
}

export function eventLogging(options: EventLoggingMiddlewareOptions = {}): EventMiddlewareType {
    return async (context, next) => {
        const started = performance.now();
        try {
            await next();
            Logger.debug(
                `[events] handled ${context.name}@${context.version} event_id=${context.id} ` +
                    `subscriber=${context.subscriber} transport=${context.transport} ` +
                    `attempt=${context.attempt} durationMs=${Math.round(performance.now() - started)}`,
            );
        } catch (error: any) {
            Logger.error(
                `[events] failed ${context.name}@${context.version} event_id=${context.id} ` +
                    `subscriber=${context.subscriber}: ${error?.message ?? error}`,
            );
            throw error;
        }
    };
}

/** Validation is enforced by the dispatcher; this middleware is a no-op hook. */
export function eventValidation(): EventMiddlewareType {
    return (_context, next) => next();
}

/** Producer/consumer spans are created by the bus/dispatcher. */
export function eventTracing(): EventMiddlewareType {
    return (_context, next) => next();
}

export function eventMetrics(): EventMiddlewareType {
    return async (_context, next) => next();
}

/** Retries the downstream chain according to a policy. */
export function eventRetry(policy: EventRetryPolicyInterface): EventMiddlewareType {
    const resolved = resolveRetryPolicy(policy);
    return async (_context, next) => {
        for (let attempt = 0; ; attempt++) {
            try {
                return await next();
            } catch (error) {
                if (attempt >= resolved.attempts) throw error;
                await waitDelay(retryDelay(resolved, attempt + 1));
            }
        }
    };
}

/** Applies an additional timeout around the downstream chain. */
export function eventTimeout(timeoutMs: number): EventMiddlewareType {
    return async (_context, next) => {
        if (!timeoutMs || timeoutMs <= 0) return next();
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            await Promise.race([
                next(),
                new Promise<never>((_, reject) => {
                    timer = setTimeout(
                        () => reject(new Error(`Event middleware timed out after ${timeoutMs}ms`)),
                        timeoutMs,
                    );
                }),
            ]);
        } finally {
            if (timer) clearTimeout(timer);
        }
    };
}

/** Custom middleware receives the context and the downstream chain. */
export function eventMiddleware(middleware: EventMiddlewareType): EventMiddlewareType {
    return middleware;
}

export type { EventContextInterface, EventMiddlewareType };

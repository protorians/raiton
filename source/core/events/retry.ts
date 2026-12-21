import type { EventRetryPolicyInterface, EventRetryResolvedPolicyInterface } from "../../types/events.ts";

export const DEFAULT_RETRY_POLICY: EventRetryResolvedPolicyInterface = {
    attempts: 3,
    backoff: "exponential",
    baseDelayMs: 200,
    maxDelayMs: 30_000,
    jitter: true,
};

export function resolveRetryPolicy(
    policy: EventRetryPolicyInterface | EventRetryResolvedPolicyInterface | number | undefined,
    defaults: Partial<EventRetryResolvedPolicyInterface> = {},
): EventRetryResolvedPolicyInterface {
    const base = { ...DEFAULT_RETRY_POLICY, ...defaults };
    if (typeof policy === "number") {
        return { ...base, attempts: Math.max(0, Math.floor(policy)) };
    }
    if (!policy) return base;
    return {
        attempts: policy.attempts !== undefined ? Math.max(0, Math.floor(policy.attempts)) : base.attempts,
        backoff: policy.backoff ?? base.backoff,
        baseDelayMs: policy.baseDelayMs !== undefined ? Math.max(0, Math.floor(policy.baseDelayMs)) : base.baseDelayMs,
        maxDelayMs: policy.maxDelayMs !== undefined ? Math.max(0, Math.floor(policy.maxDelayMs)) : base.maxDelayMs,
        jitter: policy.jitter ?? base.jitter,
    };
}

/**
 * Delay before retry number `attempt` (1-based). The value is capped by
 * `maxDelayMs`; jitter is applied after the cap so it never exceeds the bound.
 */
export function retryDelay(
    policy: EventRetryResolvedPolicyInterface,
    attempt: number,
    random: () => number = Math.random,
): number {
    const safeAttempt = Math.max(1, Math.floor(attempt));
    let delay: number;
    switch (policy.backoff) {
        case "fixed":
            delay = policy.baseDelayMs;
            break;
        case "linear":
            delay = policy.baseDelayMs * safeAttempt;
            break;
        case "exponential":
        default:
            delay = policy.baseDelayMs * Math.pow(2, safeAttempt - 1);
            break;
    }
    delay = Math.min(delay, policy.maxDelayMs);
    if (policy.jitter && delay > 0) {
        // Full jitter keeps the retry storm from synchronising, while staying
        // below the configured upper bound.
        delay = Math.floor(random() * delay);
    }
    return Math.max(0, delay);
}

export async function waitDelay(milliseconds: number): Promise<void> {
    if (!milliseconds || milliseconds <= 0) return;
    await eventClock.sleep(milliseconds);
}

export interface EventClock {
    now(): number;
    sleep(milliseconds: number): Promise<void>;
}

let eventClock: EventClock = {
    now: () => Date.now(),
    sleep: (milliseconds) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
};

export function setEventClock(clock: EventClock): void {
    eventClock = clock;
}

export function resetEventClock(): void {
    eventClock = {
        now: () => Date.now(),
        sleep: (milliseconds) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
    };
}

export function eventNow(): number {
    return eventClock.now();
}

export function withTimeout<T>(
    value: Promise<T> | T,
    timeoutMs?: number,
    message = "Event handler timed out",
): Promise<T> {
    if (!timeoutMs || timeoutMs <= 0) return Promise.resolve(value);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${message} after ${timeoutMs}ms`)), timeoutMs);
    });
    return Promise.race([Promise.resolve(value), timeout]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

import {HttpException} from "../../framework/exceptions/http-exception.ts";
import {ThrowableResponse} from "../../framework/responses/http-throwable.ts";
import type {ExceptionPolicy} from "../../types/index.ts";

/**
 * `ignore` only applies to HTTP exceptions. Every other error is always
 * propagated, whatever the configured policy.
 */
export function isHttpException(error: unknown): boolean {
    return error instanceof HttpException || error instanceof ThrowableResponse;
}

export function normalizeExceptionPolicy(value: unknown): ExceptionPolicy | undefined {
    return value === "propagate" || value === "ignore" ? value : undefined;
}

export interface ExceptionPolicyLevels {
    phase?: ExceptionPolicy;
    hook?: ExceptionPolicy;
    targetMethod?: ExceptionPolicy;
    target?: ExceptionPolicy;
}

/**
 * Precedence: phase > hook class > target method > target class > propagate.
 */
export function resolveExceptionPolicy(levels: ExceptionPolicyLevels): ExceptionPolicy {
    return levels.phase
        ?? levels.hook
        ?? levels.targetMethod
        ?? levels.target
        ?? "propagate";
}

export function shouldIgnoreException(policy: ExceptionPolicy, error: unknown): boolean {
    return policy === "ignore" && isHttpException(error);
}

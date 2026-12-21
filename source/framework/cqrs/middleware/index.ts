import { Logger } from "@protorians/logger";
import type {
    CqrsContextInterface,
    CqrsIdempotencyStoreInterface,
    CqrsMiddleware,
    CqrsUnitOfWorkInterface,
} from "../../../types/cqrs.ts";
import { CqrsError, CQRS_ERROR_CODES } from "../../../core/cqrs/errors.ts";
import { metrics } from "../../observability/metrics.ts";
import { RaitonConfig } from "../../../core/config/config.ts";

/** Logs identifiers only; payloads and principals are never logged. */
export const loggingMiddleware: CqrsMiddleware = async (context, next) => {
    const started = performance.now();
    try {
        await next();
    } catch (error: any) {
        Logger.warn(
            `[cqrs] ${context.kind} ${context.name}@${context.version} rejected` +
                (context.correlationId ? ` correlation_id=${context.correlationId}` : ""),
            error?.code ?? error?.message ?? error,
        );
        throw error;
    } finally {
        Logger.debug(
            `[cqrs] ${context.kind} ${context.name}@${context.version} ` +
                `id=${context.id} duration_ms=${Math.round(performance.now() - started)}`,
        );
    }
};

export const metricsMiddleware: CqrsMiddleware = async (context, next) => {
    const started = performance.now();
    try {
        await next();
        if (RaitonConfig.getObservability().mode !== "off") {
            metrics.increment("cqrs_pipeline_total", {
                kind: context.kind,
                name: context.name,
                result: "success",
            });
            metrics.observe("cqrs_pipeline_duration_seconds", (performance.now() - started) / 1000, {
                kind: context.kind,
                name: context.name,
            });
        }
    } catch (error) {
        if (RaitonConfig.getObservability().mode !== "off") {
            metrics.increment("cqrs_pipeline_total", {
                kind: context.kind,
                name: context.name,
                result: "failure",
            });
        }
        throw error;
    }
};

/**
 * Enforce the roles/scopes declared on `@CommandHandler`/`@QueryHandler`.
 * Authentication itself is the responsibility of spec 006; this middleware
 * only reads the actor already attached to the execution context.
 */
export const authorizationMiddleware: CqrsMiddleware = async (context, next) => {
    const authorization = (context.metadata?.authorization ?? {}) as { roles?: string[]; scopes?: string[] };
    const roles = authorization.roles ?? [];
    const scopes = authorization.scopes ?? [];
    if (!roles.length && !scopes.length) {
        await next();
        return;
    }
    if (!context.principal) {
        throw new CqrsError(CQRS_ERROR_CODES.UNAUTHENTICATED, "Authentication required", 401);
    }
    const principalRoles = context.principal.roles ?? [];
    const principalScopes = context.principal.scopes ?? [];
    const allowed =
        roles.every((role) => principalRoles.includes(role)) &&
        scopes.every((scope) => principalScopes.includes(scope));
    if (!allowed) {
        throw new CqrsError(CQRS_ERROR_CODES.FORBIDDEN, "Forbidden", 403);
    }
    await next();
};

export class MemoryIdempotencyStore implements CqrsIdempotencyStoreInterface {
    private entries = new Map<string, { status: "in-progress" | "complete"; expiresAt: number }>();

    async begin(key: string, ttlMs: number): Promise<"acquired" | "duplicate" | "in-progress"> {
        const now = Date.now();
        const entry = this.entries.get(key);
        if (entry) {
            if (entry.expiresAt > now) return entry.status === "complete" ? "duplicate" : "in-progress";
            this.entries.delete(key);
        }
        this.entries.set(key, { status: "in-progress", expiresAt: now + ttlMs });
        return "acquired";
    }

    async complete(key: string, ttlMs = 60_000): Promise<void> {
        this.entries.set(key, { status: "complete", expiresAt: Date.now() + ttlMs });
    }

    async release(key: string): Promise<void> {
        this.entries.delete(key);
    }

    clear(): void {
        this.entries.clear();
    }
}

export function idempotencyMiddleware(store: CqrsIdempotencyStoreInterface, ttlMs = 60_000): CqrsMiddleware {
    return async (context, next) => {
        const key = context.idempotencyKey;
        if (!key) {
            await next();
            return;
        }
        const state = await store.begin(key, ttlMs);
        if (state === "duplicate") {
            throw new CqrsError(
                CQRS_ERROR_CODES.CQRS_IDEMPOTENCY_CONFLICT,
                "This operation was already processed",
                409,
                { key },
            );
        }
        if (state === "in-progress") {
            throw new CqrsError(
                CQRS_ERROR_CODES.CQRS_IDEMPOTENCY_CONFLICT,
                "This operation is already in progress",
                409,
                { key },
            );
        }
        try {
            await next();
            await store.complete(key, ttlMs);
        } catch (error) {
            await store.release(key);
            throw error;
        }
    };
}

export function transactionMiddleware(
    factory: (context: CqrsContextInterface) => CqrsUnitOfWorkInterface | Promise<CqrsUnitOfWorkInterface>,
): CqrsMiddleware {
    return async (context, next) => {
        const unitOfWork = await factory(context);
        context.unitOfWork = unitOfWork;
        await unitOfWork.begin?.();
        try {
            await next();
            await unitOfWork.commit?.();
        } catch (error) {
            await unitOfWork.rollback?.();
            throw error;
        }
    };
}

export const defaultMiddlewares: CqrsMiddleware[] = [loggingMiddleware, metricsMiddleware, authorizationMiddleware];

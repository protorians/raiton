export const CQRS_ERROR_CODES = {
    COMMAND_HANDLER_NOT_FOUND: "COMMAND_HANDLER_NOT_FOUND",
    DUPLICATE_COMMAND_HANDLER: "DUPLICATE_COMMAND_HANDLER",
    COMMAND_VALIDATION_ERROR: "COMMAND_VALIDATION_ERROR",
    QUERY_HANDLER_NOT_FOUND: "QUERY_HANDLER_NOT_FOUND",
    DUPLICATE_QUERY_HANDLER: "DUPLICATE_QUERY_HANDLER",
    QUERY_VALIDATION_ERROR: "QUERY_VALIDATION_ERROR",
    CQRS_DEPTH_EXCEEDED: "CQRS_DEPTH_EXCEEDED",
    CQRS_TIMEOUT: "CQRS_TIMEOUT",
    CQRS_DISPATCH_FORBIDDEN: "CQRS_DISPATCH_FORBIDDEN",
    CQRS_TRANSPORT_UNAVAILABLE: "CQRS_TRANSPORT_UNAVAILABLE",
    CQRS_IDEMPOTENCY_CONFLICT: "CQRS_IDEMPOTENCY_CONFLICT",
    FORBIDDEN: "FORBIDDEN",
    UNAUTHENTICATED: "UNAUTHENTICATED",
    INTERNAL_SERVER_ERROR: "INTERNAL_SERVER_ERROR",
} as const;

export class CqrsError extends Error {
    constructor(
        public readonly code: string,
        message: string,
        public readonly statusCode = 500,
        public readonly details?: Record<string, unknown>,
        public readonly cause?: unknown,
    ) {
        super(message);
        this.name = "CqrsError";
    }
}

export function validationError(kind: "command" | "query", name: string, issues: unknown[]): CqrsError {
    return new CqrsError(
        kind === "command" ? CQRS_ERROR_CODES.COMMAND_VALIDATION_ERROR : CQRS_ERROR_CODES.QUERY_VALIDATION_ERROR,
        `Invalid ${kind} payload for "${name}"`,
        400,
        { issues },
    );
}

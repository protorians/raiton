import { HttpStatus } from "../enums/index.ts";
import { redactValue } from "../../debug/redaction.ts";
import { docsUrl } from "../../docs.ts";

export interface ErrorCatalogEntry {
    code: string;
    status: HttpStatus;
    message: string;
    docsPath: string;
    hint?: string;
}

/** Version of the stable error envelope. */
export const ERROR_SCHEMA_VERSION = "1.0.0";

/** Resolve a guide path to its published online documentation URL. */
export function errorDocsUrl(path: string): string {
    return docsUrl(path);
}

/**
 * Stable public error catalogue. Codes never change once published; new codes
 * are additive and documented before release.
 */
export const ERROR_CATALOG: Record<string, ErrorCatalogEntry> = {
    BAD_REQUEST: {
        code: "BAD_REQUEST",
        status: HttpStatus.BAD_REQUEST,
        message: "Bad request",
        docsPath: "user-guide/responses.md",
    },
    VALIDATION_ERROR: {
        code: "VALIDATION_ERROR",
        status: HttpStatus.BAD_REQUEST,
        message: "Invalid request",
        docsPath: "user-guide/recipes/contracts.md",
    },
    OUTPUT_VALIDATION_ERROR: {
        code: "OUTPUT_VALIDATION_ERROR",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Response does not match its contract",
        docsPath: "user-guide/recipes/contracts.md",
    },
    UNAUTHORIZED: {
        code: "UNAUTHORIZED",
        status: HttpStatus.UNAUTHORIZED,
        message: "Unauthorized",
        docsPath: "user-guide/security.md",
    },
    UNAUTHENTICATED: {
        code: "UNAUTHENTICATED",
        status: HttpStatus.UNAUTHORIZED,
        message: "Authentication required",
        docsPath: "user-guide/recipes/authentication.md",
    },
    SESSION_EXPIRED: {
        code: "SESSION_EXPIRED",
        status: HttpStatus.UNAUTHORIZED,
        message: "Session expired",
        docsPath: "user-guide/recipes/authentication.md",
    },
    STRATEGY_INVALID: {
        code: "STRATEGY_INVALID",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Invalid authentication strategy",
        docsPath: "user-guide/recipes/authentication.md",
    },
    AUTH_STORE_UNAVAILABLE: {
        code: "AUTH_STORE_UNAVAILABLE",
        status: HttpStatus.UNAUTHORIZED,
        message: "Authentication is temporarily unavailable",
        docsPath: "user-guide/recipes/authentication.md",
    },
    OAUTH_STATE_INVALID: {
        code: "OAUTH_STATE_INVALID",
        status: HttpStatus.UNAUTHORIZED,
        message: "Invalid OAuth state",
        docsPath: "user-guide/recipes/authentication.md",
    },
    FORBIDDEN: {
        code: "FORBIDDEN",
        status: HttpStatus.FORBIDDEN,
        message: "Forbidden",
        docsPath: "user-guide/security.md",
    },
    NOT_FOUND: {
        code: "NOT_FOUND",
        status: HttpStatus.NOT_FOUND,
        message: "Not found",
        docsPath: "user-guide/api/routes.md",
    },
    METHOD_NOT_ALLOWED: {
        code: "METHOD_NOT_ALLOWED",
        status: HttpStatus.METHOD_NOT_ALLOWED,
        message: "Method not allowed",
        docsPath: "user-guide/api/routes.md",
    },
    CONFLICT: {
        code: "CONFLICT",
        status: HttpStatus.CONFLICT,
        message: "Conflict",
        docsPath: "user-guide/responses.md",
    },
    RATE_LIMITED: {
        code: "RATE_LIMITED",
        status: HttpStatus.TOO_MANY_REQUESTS,
        message: "Too many requests",
        docsPath: "user-guide/security.md",
    },
    INTERNAL_SERVER_ERROR: {
        code: "INTERNAL_SERVER_ERROR",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Internal server error",
        docsPath: "user-guide/responses.md",
    },
    SERVICE_UNAVAILABLE: {
        code: "SERVICE_UNAVAILABLE",
        status: HttpStatus.SERVICE_UNAVAILABLE,
        message: "Service unavailable",
        docsPath: "user-guide/health-check.md",
    },
    CONFIGURATION_ERROR: {
        code: "CONFIGURATION_ERROR",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Invalid application configuration",
        docsPath: "user-guide/config.md",
    },
    GRAPHQL_PARSE_ERROR: {
        code: "GRAPHQL_PARSE_ERROR",
        status: HttpStatus.BAD_REQUEST,
        message: "Invalid GraphQL document",
        docsPath: "user-guide/recipes/graphql.md",
    },
    GRAPHQL_VALIDATION_ERROR: {
        code: "GRAPHQL_VALIDATION_ERROR",
        status: HttpStatus.BAD_REQUEST,
        message: "Invalid GraphQL operation",
        docsPath: "user-guide/recipes/graphql.md",
    },
    GRAPHQL_OPERATION_NOT_FOUND: {
        code: "GRAPHQL_OPERATION_NOT_FOUND",
        status: HttpStatus.BAD_REQUEST,
        message: "GraphQL operation not found",
        docsPath: "user-guide/recipes/graphql.md",
    },
    GRAPHQL_MUTATION_VIA_GET: {
        code: "GRAPHQL_MUTATION_VIA_GET",
        status: HttpStatus.METHOD_NOT_ALLOWED,
        message: "Mutations are not allowed over GET",
        docsPath: "user-guide/recipes/graphql.md",
    },
    GRAPHQL_LIMIT_EXCEEDED: {
        code: "GRAPHQL_LIMIT_EXCEEDED",
        status: HttpStatus.BAD_REQUEST,
        message: "GraphQL limit exceeded",
        docsPath: "user-guide/recipes/graphql.md",
    },
    GRAPHQL_TIMEOUT: {
        code: "GRAPHQL_TIMEOUT",
        status: HttpStatus.GATEWAY_TIMEOUT,
        message: "GraphQL operation timed out",
        docsPath: "user-guide/recipes/graphql.md",
    },
    GRAPHQL_RATE_LIMITED: {
        code: "GRAPHQL_RATE_LIMITED",
        status: HttpStatus.TOO_MANY_REQUESTS,
        message: "Too many GraphQL operations",
        docsPath: "user-guide/recipes/graphql.md",
    },
    GRAPHQL_INTROSPECTION_DISABLED: {
        code: "GRAPHQL_INTROSPECTION_DISABLED",
        status: HttpStatus.BAD_REQUEST,
        message: "GraphQL introspection is disabled",
        docsPath: "user-guide/recipes/graphql.md",
    },
    COMMAND_HANDLER_NOT_FOUND: {
        code: "COMMAND_HANDLER_NOT_FOUND",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Command handler not found",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    DUPLICATE_COMMAND_HANDLER: {
        code: "DUPLICATE_COMMAND_HANDLER",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Duplicate command handler",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    COMMAND_VALIDATION_ERROR: {
        code: "COMMAND_VALIDATION_ERROR",
        status: HttpStatus.BAD_REQUEST,
        message: "Invalid command payload",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    QUERY_HANDLER_NOT_FOUND: {
        code: "QUERY_HANDLER_NOT_FOUND",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Query handler not found",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    DUPLICATE_QUERY_HANDLER: {
        code: "DUPLICATE_QUERY_HANDLER",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Duplicate query handler",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    QUERY_VALIDATION_ERROR: {
        code: "QUERY_VALIDATION_ERROR",
        status: HttpStatus.BAD_REQUEST,
        message: "Invalid query payload",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    CQRS_DEPTH_EXCEEDED: {
        code: "CQRS_DEPTH_EXCEEDED",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "CQRS dispatch depth exceeded",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    CQRS_TIMEOUT: {
        code: "CQRS_TIMEOUT",
        status: HttpStatus.GATEWAY_TIMEOUT,
        message: "CQRS operation timed out",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    CQRS_DISPATCH_FORBIDDEN: {
        code: "CQRS_DISPATCH_FORBIDDEN",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Command dispatch is not allowed from a query handler",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    CQRS_IDEMPOTENCY_CONFLICT: {
        code: "CQRS_IDEMPOTENCY_CONFLICT",
        status: HttpStatus.CONFLICT,
        message: "Operation already processed",
        docsPath: "user-guide/recipes/cqrs.md",
    },
    QUEUE_UNAVAILABLE: {
        code: "QUEUE_UNAVAILABLE",
        status: HttpStatus.SERVICE_UNAVAILABLE,
        message: "Job queue is unavailable",
        docsPath: "user-guide/recipes/queues.md",
    },
    JOB_PAYLOAD_INVALID: {
        code: "JOB_PAYLOAD_INVALID",
        status: HttpStatus.BAD_REQUEST,
        message: "Invalid job payload",
        docsPath: "user-guide/recipes/queues.md",
    },
    PROCESSOR_CONFLICT: {
        code: "PROCESSOR_CONFLICT",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: "Duplicate queue processor",
        docsPath: "user-guide/recipes/queues.md",
    },
    JOB_NOT_FOUND: {
        code: "JOB_NOT_FOUND",
        status: HttpStatus.NOT_FOUND,
        message: "Job not found",
        docsPath: "user-guide/recipes/queues.md",
    },
};

export interface ErrorPayloadOptions {
    message?: string;
    details?: any;
    requestId?: string;
    statusCode?: number;
    docsUrl?: string;
    data?: any;
    /** Actionable next step. Defaults to the catalogue hint. */
    hint?: string;
    /** Development-only source location. */
    location?: string;
    /** Development-only stack lines. */
    stack?: string[];
    redact?: string[];
}

const DEFAULT_HINTS: Record<string, string> = {
    BAD_REQUEST: "Check the request method, path and payload.",
    VALIDATION_ERROR: "Fix the listed fields and retry; the handler was not executed.",
    OUTPUT_VALIDATION_ERROR: "The handler ran but its response does not match its @Output contract.",
    UNAUTHORIZED: "Provide a valid authorization header.",
    UNAUTHENTICATED: "Provide a credential accepted by one of the route strategies.",
    SESSION_EXPIRED: "Sign in again; the previous session is no longer valid.",
    STRATEGY_INVALID: "Run `raiton auth check` and fix the reported strategy field.",
    AUTH_STORE_UNAVAILABLE: "Check the session store connection and retry.",
    OAUTH_STATE_INVALID: "Restart the OAuth2/OIDC flow; the state or PKCE verifier is invalid.",
    FORBIDDEN: "Check the scopes or permissions attached to the request.",
    NOT_FOUND: "Run `raiton routes` to list mounted routes and retry with an existing path.",
    METHOD_NOT_ALLOWED: "Use one of the methods listed in `allowed`.",
    CONFLICT: "Fetch the current resource and retry with a consistent value.",
    RATE_LIMITED: "Wait for the rate limit window to reset.",
    INTERNAL_SERVER_ERROR: "Run `raiton explain <requestId>` to inspect the failing step.",
    SERVICE_UNAVAILABLE: "The server is draining; retry after it is ready.",
    CONFIGURATION_ERROR: "Fix the reported configuration field and restart.",
};

export function hintFor(code: string): string {
    return DEFAULT_HINTS[code] ?? "Run `raiton doctor` and inspect the correlation id in the logs.";
}

/**
 * Build a stable error body. In production it never contains a stack trace or
 * internal detail beyond the catalogue entry and validated public fields.
 */
export function errorPayload(code: string, options: ErrorPayloadOptions = {}) {
    const entry = ERROR_CATALOG[code] ?? ERROR_CATALOG.INTERNAL_SERVER_ERROR;
    const payload = {
        error: true,
        schemaVersion: ERROR_SCHEMA_VERSION,
        code: entry.code,
        statusCode: options.statusCode ?? entry.status,
        message: options.message ?? entry.message,
        docsUrl: options.docsUrl ?? errorDocsUrl(entry.docsPath),
        hint: options.hint ?? entry.hint ?? hintFor(entry.code),
        ...(options.requestId ? { requestId: options.requestId } : {}),
        ...(options.details !== undefined
            ? { details: redactValue(options.details, { keys: options.redact ?? [] }) }
            : {}),
        ...(options.data !== undefined ? { data: redactValue(options.data, { keys: options.redact ?? [] }) } : {}),
        ...(options.location ? { location: options.location } : {}),
        ...(options.stack ? { stack: options.stack } : {}),
    };
    return payload;
}

export function catalogEntry(code: string): ErrorCatalogEntry {
    return ERROR_CATALOG[code] ?? ERROR_CATALOG.INTERNAL_SERVER_ERROR;
}

const STATUS_TO_CODE: Record<number, string> = {
    400: "BAD_REQUEST",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    429: "RATE_LIMITED",
    500: "INTERNAL_SERVER_ERROR",
    503: "SERVICE_UNAVAILABLE",
};

export function codeForStatus(status: number): string {
    return STATUS_TO_CODE[status] ?? "INTERNAL_SERVER_ERROR";
}

/**
 * Enrich a legacy exception payload with the stable catalogue fields without
 * removing existing fields (backward-compatible additive change).
 */
export function enrichErrorPayload(
    payload: any,
    statusCode?: number,
    requestId?: string,
    options: ErrorPayloadOptions = {},
) {
    const safe = redactValue(payload, { keys: options.redact ?? [] });
    const code =
        safe?.code ??
        (typeof safe?.errorCode === "string" ? safe.errorCode : undefined) ??
        codeForStatus(statusCode ?? safe?.statusCode ?? 500);
    const known = ERROR_CATALOG[code];
    const fallback = catalogEntry(codeForStatus(statusCode ?? safe?.statusCode ?? 500));
    return {
        ...safe,
        schemaVersion: safe?.schemaVersion ?? ERROR_SCHEMA_VERSION,
        code: known?.code ?? code,
        statusCode: safe?.statusCode ?? statusCode ?? known?.status ?? fallback.status,
        docsUrl: safe?.docsUrl ?? errorDocsUrl(known?.docsPath ?? fallback.docsPath),
        hint: safe?.hint ?? options.hint ?? known?.hint ?? hintFor(known?.code ?? code),
        ...(requestId ? { requestId } : {}),
        ...(options.location ? { location: options.location } : {}),
        ...(options.stack ? { stack: options.stack } : {}),
    };
}

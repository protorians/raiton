import { ERROR_CATALOG, errorDocsUrl } from "../../framework/errors/catalog.ts";
import { HttpStatus } from "../../framework/enums/http-status.enum.ts";
import type { EventValidationIssue } from "../../types/events.ts";

export const EVENTS_DOCS_PATH = "user-guide/events/README.md";

export interface EventErrorDefinition {
    message: string;
    action: string;
    status?: HttpStatus;
    severity?: "error" | "warning";
}

/**
 * Stable event runtime error catalogue. Codes are additive: once published they
 * are never renamed so CLI output, logs and documentation links stay valid.
 */
export const EVENT_ERRORS: Record<string, EventErrorDefinition> = {
    EVENT_CONTRACT_INVALID: {
        message: "The event contract is invalid",
        action: "Declare a non-empty `name`, a version >= 1 and a TypeBox payload schema with `defineEvent()`.",
        status: HttpStatus.BAD_REQUEST,
    },
    EVENT_PAYLOAD_INVALID: {
        message: "The event payload does not match its contract",
        action: "Fix the reported fields; the transport was not contacted.",
        status: HttpStatus.BAD_REQUEST,
    },
    EVENT_ENVELOPE_INVALID: {
        message: "The event envelope is incomplete or malformed",
        action: "Check the producer, the codec and the transport adapter.",
        status: HttpStatus.BAD_REQUEST,
    },
    EVENT_UNKNOWN: {
        message: "No contract is registered for this event",
        action: "Declare the contract with `defineEvent()` or configure the unknown-event policy.",
        severity: "warning",
    },
    EVENT_VERSION_UNSUPPORTED: {
        message: "The event version is not supported by this subscriber",
        action: "Add a handler for the version or configure the version policy.",
        severity: "warning",
    },
    EVENT_SUBSCRIBER_EMPTY: {
        message: "An event subscriber declares no handler",
        action: "Add at least one `@OnEvent()` method or remove the `@EventSubscriber()` class.",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
    },
    EVENT_SUBSCRIBER_DUPLICATE: {
        message: "An event subscriber name is already registered",
        action: "Rename one subscriber or use a namespaced `name`.",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
    },
    EVENT_HANDLER_DUPLICATE: {
        message: "A handler is declared twice for the same event",
        action: "Remove the duplicate `@OnEvent()` decorator.",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
    },
    EVENT_TRANSPORT_UNKNOWN: {
        message: "The requested event transport is not registered",
        action: "Register the transport or fix `events.defaultTransport`.",
        status: HttpStatus.SERVICE_UNAVAILABLE,
    },
    EVENT_TRANSPORT_UNAVAILABLE: {
        message: "The event transport is unavailable",
        action: "Check the broker URL, network and credentials, then retry.",
        status: HttpStatus.SERVICE_UNAVAILABLE,
    },
    EVENT_TRANSPORT_CAPABILITY: {
        message: "The transport does not support the requested capability",
        action: "Change the option or use a transport that declares the capability.",
        status: HttpStatus.BAD_REQUEST,
    },
    EVENT_PAYLOAD_TOO_LARGE: {
        message: "The event payload exceeds the configured limit",
        action: "Reduce the payload or raise `events.payloadLimitBytes`.",
        status: HttpStatus.BAD_REQUEST,
    },
    EVENT_RETRY_EXHAUSTED: {
        message: "All retry attempts were exhausted",
        action: "Inspect the dead-letter queue and fix the handler error.",
        severity: "warning",
    },
    EVENT_DLQ_UNAVAILABLE: {
        message: "The dead-letter store is unavailable",
        action: "Fix the DLQ store configuration; the original message is not silently lost.",
        status: HttpStatus.INTERNAL_SERVER_ERROR,
    },
    EVENT_IDEMPOTENCY_CONFLICT: {
        message: "The same event is already being processed",
        action: "Wait for the in-flight handler or adjust the idempotency TTL.",
        severity: "warning",
    },
    EVENT_ORDERING_UNSUPPORTED: {
        message: "Ordering was requested but the transport cannot guarantee it",
        action: "Use a transport declaring `ordering: key` or `global`.",
        status: HttpStatus.BAD_REQUEST,
    },
    EVENT_HMR_DRAIN_TIMEOUT: {
        message: "An event subscription did not drain before the HMR timeout",
        action: "Increase the drain timeout or shorten the handler.",
        severity: "warning",
    },
    EVENT_SHUTDOWN_TIMEOUT: {
        message: "The event runtime did not drain before the shutdown timeout",
        action: "Increase `events.shutdown.drainTimeoutMs` or shorten the handler.",
        severity: "warning",
    },
    EVENT_WORKER_NOT_STARTED: {
        message: "The event worker is not enabled",
        action: "Start with `--worker`/`--events` or set `events.enabled: true`.",
        status: HttpStatus.SERVICE_UNAVAILABLE,
    },
    EVENT_OUTBOX_UNAVAILABLE: {
        message: "The outbox store is not configured",
        action: "Configure an outbox store before publishing with `{ outbox: true }`.",
        status: HttpStatus.SERVICE_UNAVAILABLE,
    },
    EVENT_SCHEMA_BREAKING: {
        message: "A breaking event schema change was detected",
        action: "Publish a new contract version or adapt consumers.",
        status: HttpStatus.BAD_REQUEST,
    },
};

for (const [code, definition] of Object.entries(EVENT_ERRORS)) {
    if (ERROR_CATALOG[code]) continue;
    ERROR_CATALOG[code] = {
        code,
        status: definition.status ?? HttpStatus.INTERNAL_SERVER_ERROR,
        message: definition.message,
        docsPath: EVENTS_DOCS_PATH,
        hint: definition.action,
    };
}

export interface EventErrorOptions {
    message?: string;
    action?: string;
    details?: unknown;
    location?: string;
    event?: string;
    subscriber?: string;
    transport?: string;
    cause?: unknown;
}

/**
 * Error raised by the event runtime. Exposes a stable `code`, a corrective
 * action and a documentation URL, aligned with the HTTP error catalogue.
 */
export class EventError extends Error {
    public readonly code: string;
    public readonly action: string;
    public readonly docsUrl: string;
    public readonly details?: unknown;
    public readonly location?: string;
    public readonly event?: string;
    public readonly subscriber?: string;
    public readonly transport?: string;

    constructor(code: string, options: EventErrorOptions = {}) {
        const definition = EVENT_ERRORS[code] ?? EVENT_ERRORS.EVENT_CONTRACT_INVALID;
        super(options.message ?? definition.message, { cause: options.cause });
        this.name = "EventError";
        this.code = code;
        this.action = options.action ?? definition.action;
        this.docsUrl = errorDocsUrl(EVENTS_DOCS_PATH);
        this.details = options.details;
        this.location = options.location;
        this.event = options.event;
        this.subscriber = options.subscriber;
        this.transport = options.transport;
    }

    toJSON() {
        return {
            error: true,
            code: this.code,
            message: this.message,
            action: this.action,
            docsUrl: this.docsUrl,
            ...(this.details !== undefined ? { details: this.details } : {}),
            ...(this.location ? { location: this.location } : {}),
            ...(this.event ? { event: this.event } : {}),
            ...(this.subscriber ? { subscriber: this.subscriber } : {}),
            ...(this.transport ? { transport: this.transport } : {}),
        };
    }
}

export function eventError(code: string, options: EventErrorOptions = {}): EventError {
    return new EventError(code, options);
}

export function eventValidationError(event: string, issues: EventValidationIssue[]): EventError {
    return new EventError("EVENT_PAYLOAD_INVALID", {
        message: `Payload does not match ${event}`,
        details: issues,
        event,
    });
}

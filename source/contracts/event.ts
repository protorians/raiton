import { Type, type Static, type TSchema } from "@sinclair/typebox";
import { contractToJsonSchema, isContractSchema, type ContractIssue, validateContract } from "./schema.ts";
import { eventKey, isEventDefinition, registerEventDefinition } from "../core/events/registry.ts";
import { EventError } from "../core/events/errors.ts";
import type {
    EventDefinition,
    EventEnvelope,
    EventExample,
    EventMetadataInputInterface,
    EventValidationIssue,
    EventValidationResult,
} from "../types/events.ts";

export type { EventPayload, EventDefinition, EventEnvelope } from "../types/events.ts";

export interface DefineEventOptions<S extends TSchema = TSchema> {
    name: string;
    version?: number;
    description?: string;
    payload: S;
    metadata?: TSchema;
    examples?: Array<{ name: string; payload: Static<S> }>;
}

const EVENT_NAME_PATTERN = /^[a-z][a-z0-9]*(\.[a-z0-9-]+)+$/;

let eventCounter = 0;

export function createEventId(): string {
    const cryptoObject: any = (globalThis as any).crypto;
    if (cryptoObject?.randomUUID) return `evt_${cryptoObject.randomUUID()}`;
    eventCounter = (eventCounter + 1) % Number.MAX_SAFE_INTEGER;
    return `evt_${Date.now().toString(36)}${eventCounter.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function defaultProducer(): string {
    return process.env.RAITON_EVENTS_PRODUCER || process.env.RAITON_SERVICE_NAME || "raiton";
}

function issueToEventIssue(issue: ContractIssue): EventValidationIssue {
    return {
        path: issue.path,
        code: issue.code,
        message: issue.message,
        ...(issue.expected !== undefined ? { expected: issue.expected } : {}),
        ...(issue.received !== undefined ? { received: issue.received } : {}),
    };
}

function assertEventName(name: unknown): asserts name is string {
    if (typeof name !== "string" || !name.trim() || !EVENT_NAME_PATTERN.test(name)) {
        throw new EventError("EVENT_CONTRACT_INVALID", {
            message: `Invalid event name: ${String(name)}. Expected a stable dotted identifier such as "user.created".`,
        });
    }
}

function assertVersion(version: unknown): asserts version is number {
    if (!Number.isInteger(version) || Number(version) < 1) {
        throw new EventError("EVENT_CONTRACT_INVALID", {
            message: `Invalid event version: ${String(version)}. Expected an integer >= 1.`,
        });
    }
}

function normalizeHeaders(
    metadata: EventMetadataInputInterface | undefined,
    name: string,
    version: number,
    producer: string,
): Record<string, string | undefined> {
    const headers: Record<string, string | undefined> = { ...(metadata?.headers ?? {}) };
    // Reserved headers are written last: an application header can never
    // spoof the correlation, tenant or schema identity.
    if (metadata?.correlationId) headers["correlation-id"] = metadata.correlationId;
    if (metadata?.causationId) headers["causation-id"] = metadata.causationId;
    if (metadata?.traceparent) headers.traceparent = metadata.traceparent;
    headers["content-type"] = "application/json";
    headers["x-raiton-producer"] = producer;
    headers["x-raiton-schema"] = eventKey(name, version);
    return headers;
}

function buildEnvelope<TPayload>(
    name: string,
    version: number,
    payload: TPayload,
    metadata: EventMetadataInputInterface | undefined,
): EventEnvelope<TPayload> {
    const producer = metadata?.producer ?? defaultProducer();
    return {
        id: metadata?.id ?? createEventId(),
        name,
        version,
        occurredAt: metadata?.occurredAt ?? new Date().toISOString(),
        producer,
        ...(metadata?.correlationId ? { correlationId: metadata.correlationId } : {}),
        ...(metadata?.causationId ? { causationId: metadata.causationId } : {}),
        ...(metadata?.traceparent ? { traceparent: metadata.traceparent } : {}),
        headers: normalizeHeaders(metadata, name, version, producer),
        payload,
    };
}

function envelopeIssues(input: any): EventValidationIssue[] {
    const issues: EventValidationIssue[] = [];
    if (!input || typeof input !== "object") {
        return [{ path: "", code: "invalid_object", message: "Event envelope must be an object" }];
    }
    const requireString = (field: string) => {
        if (typeof input[field] !== "string" || !input[field].trim()) {
            issues.push({ path: field, code: "invalid_string", message: `${field} must be a non-empty string` });
        }
    };
    requireString("id");
    requireString("name");
    requireString("occurredAt");
    requireString("producer");
    if (!Number.isInteger(input.version) || input.version < 1) {
        issues.push({ path: "version", code: "invalid_number", message: "version must be an integer >= 1" });
    }
    if (!input.headers || typeof input.headers !== "object" || Array.isArray(input.headers)) {
        issues.push({ path: "headers", code: "invalid_object", message: "headers must be an object" });
    }
    if (!("payload" in input)) {
        issues.push({ path: "payload", code: "required", message: "payload is required" });
    }
    const parsedDate = typeof input.occurredAt === "string" ? Date.parse(input.occurredAt) : Number.NaN;
    if (typeof input.occurredAt === "string" && Number.isNaN(parsedDate)) {
        issues.push({ path: "occurredAt", code: "invalid_format", message: "occurredAt must be an ISO 8601 date" });
    }
    return issues;
}

/**
 * Declare a typed, versioned event contract. The contract is registered
 * globally under `name@version` so the runtime, the manifest and the CLI share
 * a single source of truth.
 */
export function defineEvent<S extends TSchema>(options: DefineEventOptions<S>): EventDefinition<Static<S>> {
    assertEventName(options?.name);
    const version = options.version ?? 1;
    assertVersion(version);
    if (!isContractSchema(options.payload)) {
        throw new EventError("EVENT_CONTRACT_INVALID", {
            message: `Event "${options.name}" requires a TypeBox or Standard Schema payload`,
        });
    }
    if (options.metadata !== undefined && !isContractSchema(options.metadata)) {
        throw new EventError("EVENT_CONTRACT_INVALID", {
            message: `Event "${options.name}" metadata must be a TypeBox or Standard Schema`,
        });
    }

    const examples: Array<EventExample<Static<S>>> | undefined = options.examples?.map((example) => {
        if (!example || typeof example.name !== "string" || !example.name.trim()) {
            throw new EventError("EVENT_CONTRACT_INVALID", {
                message: `Event "${options.name}" declares an example without a name`,
            });
        }
        return { name: example.name, payload: example.payload };
    });
    if (examples) {
        const names = new Set<string>();
        for (const example of examples) {
            if (names.has(example.name)) {
                throw new EventError("EVENT_CONTRACT_INVALID", {
                    message: `Event "${options.name}" declares duplicate example "${example.name}"`,
                });
            }
            names.add(example.name);
        }
    }

    const definition: EventDefinition<Static<S>> = {
        name: options.name,
        version,
        ...(options.description ? { description: options.description } : {}),
        schema: options.payload,
        ...(options.metadata ? { metadataSchema: options.metadata } : {}),
        ...(examples ? { examples } : {}),
        key: eventKey(options.name, version),
        create(payload, metadata) {
            return buildEnvelope(options.name, version, payload, metadata);
        },
        async validate(payload) {
            const result = await validateContract<Static<S>>(options.payload, payload);
            return {
                success: result.success,
                ...(result.success ? { value: result.value } : {}),
                issues: result.issues.map(issueToEventIssue),
            };
        },
        async parse(input) {
            const issues = envelopeIssues(input);
            if (issues.length) {
                throw new EventError("EVENT_ENVELOPE_INVALID", {
                    message: `Invalid envelope for ${options.name}@${version}`,
                    details: issues,
                    event: `${options.name}@${version}`,
                });
            }
            const envelope = input as EventEnvelope<unknown>;
            if (envelope.name !== options.name || envelope.version !== version) {
                throw new EventError("EVENT_ENVELOPE_INVALID", {
                    message: `Envelope identity ${envelope.name}@${envelope.version} does not match ${options.name}@${version}`,
                    event: `${options.name}@${version}`,
                });
            }
            const payload = await validateContract<Static<S>>(options.payload, envelope.payload);
            if (!payload.success) {
                throw new EventError("EVENT_PAYLOAD_INVALID", {
                    message: `Payload does not match ${options.name}@${version}`,
                    details: payload.issues.map(issueToEventIssue),
                    event: `${options.name}@${version}`,
                });
            }
            if (options.metadata && (input as any).metadata !== undefined) {
                const metadata = await validateContract(options.metadata, (input as any).metadata);
                if (!metadata.success) {
                    throw new EventError("EVENT_ENVELOPE_INVALID", {
                        message: `Metadata does not match ${options.name}@${version}`,
                        details: metadata.issues.map(issueToEventIssue),
                        event: `${options.name}@${version}`,
                    });
                }
            }
            return { ...envelope, payload: payload.value as Static<S> };
        },
        jsonSchema() {
            return contractToJsonSchema(options.payload) ?? { type: "object" };
        },
    };

    registerEventDefinition(definition);
    return definition;
}

/** Compatibility helper for generated code that needs the envelope shape only. */
export function eventEnvelopeSchema(): TSchema {
    return Type.Object({
        id: Type.String(),
        name: Type.String(),
        version: Type.Integer({ minimum: 1 }),
        occurredAt: Type.String(),
        producer: Type.String(),
        correlationId: Type.Optional(Type.String()),
        causationId: Type.Optional(Type.String()),
        traceparent: Type.Optional(Type.String()),
        headers: Type.Record(Type.String(), Type.Union([Type.String(), Type.Undefined()])),
        payload: Type.Unknown(),
    });
}

export { isEventDefinition };

import {Logger} from "@protorians/logger";
import type {
    EventContextInterface,
    EventDeliveryInterface,
    EventDefinition,
    EventEnvelope,
    EventPayload,
    NackOptionsInterface,
    PublishOptionsInterface,
    PublishReceiptInterface,
} from "../../types/events.ts";
import {EventError} from "./errors.ts";
import {currentEventCorrelation} from "./correlation.ts";
import {currentTrace, traceparent as formatTraceparent} from "../../framework/observability/trace.ts";

export function currentTraceparent(): string | undefined {
    const trace = currentTrace();
    return trace ? formatTraceparent(trace) : undefined;
}

/**
 * Build an envelope from a contract and apply the active correlation context
 * (HTTP request id, parent event id, W3C traceparent).
 */
export function createEventEnvelope<TPayload>(
    definition: EventDefinition<TPayload>,
    payload: TPayload,
    options: PublishOptionsInterface = {},
): EventEnvelope<TPayload> {
    const correlation = currentEventCorrelation();
    const correlationId = options.correlationId
        ?? correlation?.correlationId
        ?? correlation?.requestId;
    const causationId = options.causationId ?? correlation?.causationId;
    const traceparent = options.traceparent
        ?? correlation?.traceparent
        ?? currentTraceparent();

    return definition.create(payload, {
        ...(options.id ? {id: options.id} : {}),
        ...(options.occurredAt ? {occurredAt: options.occurredAt} : {}),
        ...(options.producer ? {producer: options.producer} : {}),
        ...(correlationId ? {correlationId} : {}),
        ...(causationId ? {causationId} : {}),
        ...(traceparent ? {traceparent} : {}),
        ...(options.headers ? {headers: options.headers} : {}),
    });
}

export function envelopeBytes(envelope: EventEnvelope): number {
    const serialized = JSON.stringify(envelope);
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(serialized).byteLength;
    return serialized.length;
}

export function assertEnvelopeSize(envelope: EventEnvelope, limit: number): void {
    if (!limit || limit <= 0) return;
    const bytes = envelopeBytes(envelope);
    if (bytes > limit) {
        throw new EventError("EVENT_PAYLOAD_TOO_LARGE", {
            message: `Event ${envelope.name}@${envelope.version} is ${bytes} bytes, above the ${limit}-byte limit`,
            event: `${envelope.name}@${envelope.version}`,
            details: {bytes, limit},
        });
    }
}

export function resolveOrderingKey(
    orderingKey: string | ((envelope: EventEnvelope) => string | undefined) | undefined,
    envelope: EventEnvelope,
): string | undefined {
    if (!orderingKey) return undefined;
    if (typeof orderingKey === "function") return orderingKey(envelope);
    switch (orderingKey) {
        case "event-id":
            return envelope.id;
        case "correlation-id":
            return envelope.correlationId;
        case "tenant-id":
            return envelope.headers["tenant-id"];
        default:
            return envelope.headers[orderingKey] ?? (envelope as any)[orderingKey];
    }
}

export interface EventContextOptions<TPayload = unknown> {
    delivery: EventDeliveryInterface;
    subscriber: string;
    envelope: EventEnvelope<TPayload>;
    payload: TPayload;
    attempt: number;
    transport: string;
    receivedAt?: Date;
    signal: AbortSignal;
    ack: () => Promise<void>;
    nack: (options?: NackOptionsInterface) => Promise<void>;
    extendLease: (ttlMs: number) => Promise<void>;
    publish: <E extends EventDefinition<any>>(
        event: E,
        payload: EventPayload<E>,
        options?: PublishOptionsInterface,
    ) => Promise<PublishReceiptInterface>;
    logger?: Logger;
}

export function createEventContext<TPayload>(
    options: EventContextOptions<TPayload>,
): EventContextInterface<TPayload> {
    const envelope = options.envelope;
    return {
        id: envelope.id,
        name: envelope.name,
        version: envelope.version,
        payload: options.payload,
        envelope,
        headers: Object.freeze({...envelope.headers}),
        attempt: options.attempt,
        subscriber: options.subscriber,
        transport: options.transport,
        receivedAt: options.receivedAt ?? new Date(),
        signal: options.signal,
        ack: options.ack,
        nack: options.nack,
        extendLease: options.extendLease,
        publish: options.publish,
        logger: (options.logger ?? Logger) as Logger,
    };
}

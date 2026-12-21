import { Injectable } from "../../framework/decorators/injection.decorator.ts";
import { LifetimeEnum } from "@protorians/core";
import { EventBusManager } from "./manager.ts";
import { getEventDefinition } from "./registry.ts";
import { assertEnvelopeSize, createEventEnvelope, envelopeBytes } from "./context.ts";
import { EventError, eventValidationError } from "./errors.ts";
import { metrics } from "../../framework/observability/metrics.ts";
import { withSpan } from "../../framework/observability/trace.ts";
import type {
    EventDefinition,
    EventEnvelope,
    EventPayload,
    PublishMessageInterface,
    PublishOptionsInterface,
    PublishReceiptInterface,
} from "../../types/events.ts";

/**
 * Injectable event publication facade.
 *
 * @example
 * ```ts
 * constructor(private readonly events: EventBus) {}
 * await this.events.publish(UserCreated, {userId: "u1"});
 * ```
 */
@Injectable(LifetimeEnum.SINGLETON)
export class EventBus {
    private static _instance: EventBus | null = null;

    static get current(): EventBus {
        if (!EventBus._instance) EventBus._instance = new EventBus();
        return EventBus._instance;
    }

    private get manager(): EventBusManager {
        return EventBusManager.current;
    }

    async publish<E extends EventDefinition<any>>(
        event: E,
        payload: EventPayload<E>,
        options: PublishOptionsInterface = {},
    ): Promise<PublishReceiptInterface> {
        const validation = await event.validate(payload);
        if (!validation.success) {
            throw eventValidationError(`${event.name}@${event.version}`, validation.issues);
        }
        const envelope = createEventEnvelope(event, validation.value, options);
        assertEnvelopeSize(envelope, this.manager.config.payloadLimitBytes);

        const started = performance.now();
        const receipt = await withSpan(
            `event.publish ${event.name}`,
            async (span) => {
                span.setAttribute("event.id", envelope.id);
                span.setAttribute("event.name", envelope.name);
                span.setAttribute("event.version", envelope.version);
                span.setAttribute("event.payload_bytes", envelopeBytes(envelope));
                return this.manager.publish(envelope, options);
            },
            { attributes: { event_name: event.name, event_version: event.version } },
        );
        if (this.manager.metricsEnabled) {
            metrics.observe("event_publish_duration_seconds", (performance.now() - started) / 1000, {
                event: event.name,
                transport: receipt.transport,
            });
        }
        return receipt;
    }

    async publishByName(
        name: string,
        payload: unknown,
        options: PublishOptionsInterface = {},
    ): Promise<PublishReceiptInterface> {
        const reference = name.match(/^(.+)@(\d+)$/);
        const event = getEventDefinition(reference?.[1] ?? name, reference ? Number(reference[2]) : undefined);
        if (!event) {
            throw new EventError("EVENT_UNKNOWN", {
                message: `No event contract is registered for "${name}"`,
                event: name,
            });
        }
        return this.publish(event, payload, options);
    }

    async publishEnvelope(
        envelope: EventEnvelope,
        options: PublishOptionsInterface = {},
    ): Promise<PublishReceiptInterface> {
        const event = getEventDefinition(envelope.name, envelope.version);
        if (!event) {
            throw new EventError("EVENT_UNKNOWN", {
                message: `No event contract is registered for ${envelope.name}@${envelope.version}`,
                event: envelope.name,
            });
        }
        const parsed = await event.parse(envelope);
        assertEnvelopeSize(parsed, this.manager.config.payloadLimitBytes);
        return this.manager.publish(parsed, options);
    }

    async publishMany(messages: PublishMessageInterface[]): Promise<PublishReceiptInterface[]> {
        const receipts: PublishReceiptInterface[] = [];
        for (const message of messages) {
            receipts.push(await this.publish(message.event, message.payload, message.options));
        }
        return receipts;
    }

    async publishLater<E extends EventDefinition<any>>(
        event: E,
        payload: EventPayload<E>,
        delayMs: number,
        options: PublishOptionsInterface = {},
    ): Promise<PublishReceiptInterface> {
        const transportName = options.transport ?? this.manager.config.defaultTransport;
        const transport = this.manager.getTransport(transportName);
        const configuredType = this.manager.config.transports[transportName]?.type;
        if (
            (transport && !transport.capabilities.delay) ||
            (!transport &&
                (configuredType === "redis-streams" || configuredType === "redis" || configuredType === "queue"))
        ) {
            throw new EventError("EVENT_TRANSPORT_CAPABILITY", {
                message: `Transport "${transportName}" does not support delayed publication`,
                event: event.name,
                transport: transportName,
                details: { capability: "delay" },
            });
        }
        if (!Number.isFinite(delayMs) || delayMs < 0) {
            throw new EventError("EVENT_CONTRACT_INVALID", {
                message: "publishLater expects a non-negative delay in milliseconds",
                event: event.name,
            });
        }
        return this.publish(event, payload, { ...options, delayMs });
    }

    async publishLocal<E extends EventDefinition<any>>(
        event: E,
        payload: EventPayload<E>,
        options: PublishOptionsInterface = {},
    ): Promise<PublishReceiptInterface> {
        const validation = await event.validate(payload);
        if (!validation.success) {
            throw eventValidationError(`${event.name}@${event.version}`, validation.issues);
        }
        const envelope = createEventEnvelope(event, validation.value, options);
        assertEnvelopeSize(envelope, this.manager.config.payloadLimitBytes);
        return this.manager.publishLocal(envelope, options);
    }
}

import { Logger } from "@protorians/logger";
import type {
    EventDeliveryInterface,
    EventDeliveryHandlerType,
    EventEnvelope,
    EventSubscriptionHandleInterface,
    EventSubscriptionInterface,
    EventTransportInterface,
    NackOptionsInterface,
    PublishOptionsInterface,
    PublishReceiptInterface,
    TransportStatsInterface,
} from "../../../types/events.ts";
import { RABBITMQ_TRANSPORT_CAPABILITIES, acceptedReceipt } from "./transport.ts";

interface RabbitReceipt {
    queue: string;
    message: any;
    envelope: EventEnvelope;
}

interface RabbitSubscription {
    subscription: EventSubscriptionInterface;
    handler: EventDeliveryHandlerType;
    running: boolean;
    inFlight: number;
    consumerTag?: string;
    channel?: any;
}

/**
 * RabbitMQ topic exchange transport. The exchange is durable, routing keys are
 * event names (or `name.v<version>`), and each subscriber owns a durable queue
 * bound to its event patterns. `amqplib` is imported lazily.
 */
export class RabbitMqEventTransport implements EventTransportInterface {
    readonly name: string;
    readonly type = "rabbitmq";
    readonly capabilities = RABBITMQ_TRANSPORT_CAPABILITIES;
    private connection?: any;
    private channel?: any;
    private connecting?: Promise<void>;
    private _connected = false;
    private reconnects = 0;
    private readonly subscriptions = new Map<string, RabbitSubscription>();

    constructor(
        name: string,
        private readonly options: {
            url?: string;
            exchange?: string;
            dlx?: string;
            queuePrefix?: string;
            prefetch?: number;
        } = {},
    ) {
        this.name = name;
    }

    private get exchange(): string {
        return this.options.exchange ?? "raiton.events";
    }

    private get dlx(): string {
        return this.options.dlx ?? "raiton.events.dlx";
    }

    private queueName(subscription: EventSubscriptionInterface): string {
        return `${this.options.queuePrefix ?? "raiton.events."}${subscription.queue}`;
    }

    private async ensureConnection(): Promise<void> {
        if (this.channel) return;
        if (this.connecting) return this.connecting;
        const url = this.options.url ?? process.env.RAITON_AMQP_URL ?? process.env.AMQP_URL;
        if (!url) throw new Error("RabbitMQ transport requires RAITON_AMQP_URL");
        this.connecting = (async () => {
            let amqp: any;
            try {
                const moduleName: string = "amqplib";
                amqp = await import(moduleName);
            } catch (error: any) {
                throw new Error(
                    "RabbitMQ transport requires the optional `amqplib` package. Install it or use another transport.",
                    { cause: error },
                );
            }
            const module = amqp.default ?? amqp;
            const connection = await module.connect(url);
            connection.on?.("close", () => {
                this._connected = false;
                this.channel = undefined;
                this.connection = undefined;
                this.reconnects += 1;
            });
            connection.on?.("error", (error: any) => {
                Logger.warn(`[events] rabbitmq error: ${error?.message ?? error}`);
            });
            const channel = await connection.createChannel();
            await channel.assertExchange(this.exchange, "topic", { durable: true });
            await channel.assertExchange(this.dlx, "topic", { durable: true });
            this.connection = connection;
            this.channel = channel;
            this._connected = true;
        })();
        return this.connecting;
    }

    async connect(): Promise<void> {
        await this.ensureConnection();
    }

    async disconnect(): Promise<void> {
        for (const state of this.subscriptions.values()) {
            state.running = false;
            if (state.consumerTag && state.channel) {
                try {
                    await state.channel.cancel(state.consumerTag);
                } catch {
                    // The channel may already be closed.
                }
            }
        }
        this.subscriptions.clear();
        this.channel = undefined;
        const connection = this.connection;
        this.connection = undefined;
        this._connected = false;
        if (connection && typeof connection.close === "function") await connection.close();
    }

    async publish(message: EventEnvelope, options: PublishOptionsInterface = {}): Promise<PublishReceiptInterface> {
        await this.ensureConnection();
        const body = Buffer.from(JSON.stringify(message));
        const published = this.channel.publish(this.exchange, message.name, body, {
            persistent: true,
            contentType: "application/json",
            messageId: message.id,
            correlationId: message.correlationId,
            timestamp: Math.floor(Date.now() / 1000),
            headers: {
                ...(message.headers ?? {}),
                ...(options.headers ?? {}),
                version: message.version,
            },
        });
        if (published === false) {
            await new Promise<void>((resolve) => this.channel.once("drain", () => resolve()));
        }
        return acceptedReceipt(message, this.name);
    }

    async subscribe(
        subscription: EventSubscriptionInterface,
        handler: EventDeliveryHandlerType,
    ): Promise<EventSubscriptionHandleInterface> {
        await this.ensureConnection();
        const state: RabbitSubscription = { subscription, handler, running: true, inFlight: 0 };
        this.subscriptions.set(subscription.id, state);
        await this.bind(state);
        void this.consume(state);
        return {
            close: async () => {
                state.running = false;
                if (state.consumerTag && state.channel) {
                    try {
                        await state.channel.cancel(state.consumerTag);
                    } catch {
                        // Closed channel.
                    }
                }
                this.subscriptions.delete(subscription.id);
            },
            drain: async (timeoutMs = 15_000) => {
                const deadline = Date.now() + Math.max(0, timeoutMs);
                while ((state.running || state.inFlight > 0) && Date.now() < deadline) {
                    await sleep(5);
                }
            },
        };
    }

    private async bind(state: RabbitSubscription): Promise<void> {
        await this.ensureConnection();
        const channel = this.channel;
        state.channel = channel;
        const queue = this.queueName(state.subscription);
        await channel.assertQueue(queue, {
            durable: true,
            arguments: {
                "x-dead-letter-exchange": this.dlx,
                "x-dead-letter-routing-key": queue,
            },
        });
        await channel.assertQueue(`${queue}.dlq`, { durable: true });
        await channel.bindQueue(`${queue}.dlq`, this.dlx, queue);
        for (const event of state.subscription.events) {
            // Versions live in the envelope; the routing key is the stable name.
            const binding = event === "*" ? "#" : event.replace(/@\d+$/, "");
            await channel.bindQueue(queue, this.exchange, binding);
        }
        const prefetch = Math.max(
            1,
            state.subscription.prefetch ?? state.subscription.concurrency ?? this.options.prefetch ?? 1,
        );
        await channel.prefetch(prefetch);
    }

    private async consume(state: RabbitSubscription): Promise<void> {
        while (state.running) {
            try {
                if (!this.channel) {
                    await this.ensureConnection();
                    await this.bind(state);
                }
                const channel = state.channel;
                const queue = this.queueName(state.subscription);
                state.consumerTag = await channel.consume(
                    queue,
                    (message: any) => {
                        if (!message) return;
                        void this.deliver(state, message);
                    },
                    { noAck: false },
                );
                // `consume` keeps the loop alive until cancelled; return now.
                return;
            } catch (error: any) {
                this.reconnects += 1;
                Logger.warn(`[events] rabbitmq consumer reconnecting: ${error?.message ?? error}`);
                await sleep(1_000);
            }
        }
    }

    private async deliver(state: RabbitSubscription, message: any): Promise<void> {
        let envelope: EventEnvelope;
        try {
            envelope = JSON.parse(message.content.toString("utf-8"));
        } catch {
            state.channel?.ack(message);
            return;
        }
        const delivery: EventDeliveryInterface = {
            envelope,
            receipt: { queue: this.queueName(state.subscription), message, envelope } satisfies RabbitReceipt,
            attempt: 1,
            redelivered: Boolean(message.fields?.redelivered),
            transport: this.name,
        };
        state.inFlight += 1;
        try {
            await state.handler(delivery);
        } catch {
            state.channel?.nack(message, false, true);
        } finally {
            state.inFlight -= 1;
        }
    }

    async ack(delivery: EventDeliveryInterface): Promise<void> {
        const receipt = delivery.receipt as RabbitReceipt;
        this.channel?.ack(receipt.message);
    }

    async nack(delivery: EventDeliveryInterface, options: NackOptionsInterface = {}): Promise<void> {
        const receipt = delivery.receipt as RabbitReceipt;
        const channel = this.channel;
        if (!channel) return;
        if (options.delayMs && options.delayMs > 0 && options.requeue !== false && !options.deadLetter) {
            // RabbitMQ has no native delayed retry without a plugin: ack then
            // republish after the delay. The message is therefore at-least-once.
            channel.ack(receipt.message);
            setTimeout(() => {
                void this.publish(receipt.envelope).catch(() => undefined);
            }, options.delayMs);
            return;
        }
        channel.nack(receipt.message, false, options.requeue !== false && !options.deadLetter);
    }

    async stats(): Promise<TransportStatsInterface> {
        let queueDepth = 0;
        let consumers = 0;
        if (this.channel) {
            for (const state of this.subscriptions.values()) {
                try {
                    const info = await this.channel.checkQueue(this.queueName(state.subscription));
                    queueDepth += Number(info.messageCount ?? 0);
                    consumers += Number(info.consumerCount ?? 0);
                } catch {
                    // Queue may not exist yet.
                }
            }
        }
        return {
            connected: this._connected,
            queueDepth,
            consumers,
            lag: queueDepth,
            reconnects: this.reconnects,
        };
    }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

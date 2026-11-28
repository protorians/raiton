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
    QueueBackendInterface,
    QueueMessageInterface,
} from "../../../types/index.ts";
import {
    QUEUE_TRANSPORT_CAPABILITIES,
    acceptedReceipt,
    subscriptionMatches,
} from "./transport.ts";

interface QueueSubscription {
    subscription: EventSubscriptionInterface;
    handler: EventDeliveryHandlerType;
    running: boolean;
    closed: Promise<void>;
    done: () => void;
}

interface QueueReceipt {
    queue: string;
    receipt: any;
}

/**
 * Adapter over the scheduler's existing queue backends. One queue per
 * subscriber; publish copies the envelope for each matching subscription.
 */
export class QueueEventTransport implements EventTransportInterface {
    readonly name: string;
    readonly type = "queue";
    readonly capabilities = QUEUE_TRANSPORT_CAPABILITIES;
    private readonly subscriptions = new Map<string, QueueSubscription>();
    private _connected = false;

    constructor(
        name: string,
        private readonly backend: QueueBackendInterface,
    ) {
        this.name = name;
    }

    async connect(): Promise<void> {
        await this.backend.connect();
        this._connected = true;
    }

    async disconnect(): Promise<void> {
        for (const state of this.subscriptions.values()) {
            state.running = false;
        }
        await Promise.allSettled([...this.subscriptions.values()].map(state => state.closed));
        this.subscriptions.clear();
        await this.backend.disconnect();
        this._connected = false;
    }

    async publish(message: EventEnvelope, options: PublishOptionsInterface = {}): Promise<PublishReceiptInterface> {
        for (const state of this.subscriptions.values()) {
            if (!state.running || !subscriptionMatches(state.subscription.events, message)) continue;
            await this.backend.enqueue(state.subscription.queue, this.message(state.subscription.queue, message));
        }
        return acceptedReceipt(message, this.name);
    }

    private message(queue: string, envelope: EventEnvelope): QueueMessageInterface {
        return {
            id: envelope.id,
            queue,
            payload: envelope,
            attempts: 0,
            enqueuedAt: Date.now(),
            availableAt: Date.now(),
        };
    }

    async subscribe(
        subscription: EventSubscriptionInterface,
        handler: EventDeliveryHandlerType,
    ): Promise<EventSubscriptionHandleInterface> {
        let done: () => void = () => undefined;
        const closed = new Promise<void>(resolve => {
            done = resolve;
        });
        const state: QueueSubscription = {
            subscription,
            handler,
            running: true,
            closed,
            done,
        };
        this.subscriptions.set(subscription.id, state);
        void this.consume(state);
        return {
            close: async () => {
                state.running = false;
                this.subscriptions.delete(subscription.id);
            },
            drain: async () => {
                await closed;
            },
        };
    }

    private async consume(state: QueueSubscription): Promise<void> {
        const count = Math.max(1, state.subscription.concurrency || 1);
        try {
            while (state.running) {
                let messages: QueueMessageInterface[];
                try {
                    messages = await this.backend.dequeue(state.subscription.queue, {blockMs: 500, count});
                } catch {
                    await sleep(500);
                    continue;
                }
                if (!messages.length) continue;
                await Promise.all(messages.map(message => this.deliver(state, message)));
            }
        } finally {
            state.done();
        }
    }

    private async deliver(state: QueueSubscription, message: QueueMessageInterface): Promise<void> {
        const delivery: EventDeliveryInterface = {
            envelope: message.payload as EventEnvelope,
            receipt: {queue: state.subscription.queue, receipt: message.receipt},
            attempt: (message.attempts ?? 0) + 1,
            redelivered: (message.attempts ?? 0) > 0,
            transport: this.name,
        };
        try {
            await state.handler(delivery);
        } catch {
            await this.backend.reject(state.subscription.queue, message.receipt, true);
        }
    }

    async ack(delivery: EventDeliveryInterface): Promise<void> {
        const receipt = delivery.receipt as QueueReceipt;
        await this.backend.acknowledge(receipt.queue, receipt.receipt);
    }

    async nack(delivery: EventDeliveryInterface, options: NackOptionsInterface = {}): Promise<void> {
        const receipt = delivery.receipt as QueueReceipt;
        await this.backend.reject(receipt.queue, receipt.receipt, options.requeue !== false && !options.deadLetter);
    }

    async stats(): Promise<TransportStatsInterface> {
        let queueDepth = 0;
        for (const state of this.subscriptions.values()) {
            try {
                queueDepth += await this.backend.length(state.subscription.queue);
            } catch {
                // Ignore backend stats failures.
            }
        }
        return {
            connected: this._connected,
            queueDepth,
            consumers: this.subscriptions.size,
            lag: queueDepth,
        };
    }
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

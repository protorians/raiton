import "reflect-metadata";
import { describe, expect, it } from "bun:test";
import { MemoryEventTransport } from "../source/core/events/transports/memory.transport.ts";
import { QueueEventTransport } from "../source/core/events/transports/queue.transport.ts";
import { MemoryQueueBackend } from "../source/core/scheduler/queue/backend.ts";
import { RedisStreamsEventTransport } from "../source/core/events/transports/redis-streams.transport.ts";
import { RabbitMqEventTransport } from "../source/core/events/transports/rabbitmq.transport.ts";
import type { EventEnvelope, EventSubscriptionInterface } from "../source/types/events.ts";

function envelope(name = "test.event", id = "evt_1"): EventEnvelope {
    return {
        id,
        name,
        version: 1,
        occurredAt: new Date().toISOString(),
        producer: "test",
        headers: { "content-type": "application/json" },
        payload: { id: "1" },
    };
}

function subscription(overrides: Partial<EventSubscriptionInterface> = {}): EventSubscriptionInterface {
    return {
        id: "sub-1",
        subscriber: "subscriber",
        events: ["test.event"],
        queue: "subscriber",
        concurrency: 2,
        prefetch: 10,
        maxInFlight: 10,
        ...overrides,
    };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("memory transport", () => {
    it("connects, publishes, fans out and exposes stats", async () => {
        const transport = new MemoryEventTransport("memory");
        await transport.connect();
        expect((await transport.stats!()).connected).toBe(true);

        const received: string[] = [];
        const first = await transport.subscribe(subscription({ id: "sub-a", subscriber: "a" }), async (delivery) => {
            received.push(`a:${delivery.envelope.id}`);
            await transport.ack(delivery);
        });
        const second = await transport.subscribe(subscription({ id: "sub-b", subscriber: "b" }), async (delivery) => {
            received.push(`b:${delivery.envelope.id}`);
            await transport.ack(delivery);
        });

        await transport.publish(envelope());
        await sleep(20);
        expect(received.sort()).toEqual(["a:evt_1", "b:evt_1"]);

        await first.close();
        await second.close();
        await transport.disconnect();
        expect((await transport.stats!()).connected).toBe(false);
    });

    it("redelivers on nack and drops when requeue is false", async () => {
        const transport = new MemoryEventTransport("memory");
        await transport.connect();
        let calls = 0;
        const handle = await transport.subscribe(subscription(), async (delivery) => {
            calls += 1;
            if (calls === 1) {
                await transport.nack(delivery, { requeue: true });
                return;
            }
            await transport.ack(delivery);
        });
        await transport.publish(envelope());
        await sleep(30);
        expect(calls).toBe(2);

        let drops = 0;
        const dropHandle = await transport.subscribe(
            subscription({ id: "drop", subscriber: "drop" }),
            async (delivery) => {
                drops += 1;
                await transport.nack(delivery, { requeue: false });
            },
        );
        await transport.publish(envelope("test.event", "evt_2"));
        await sleep(20);
        expect(drops).toBe(1);
        await handle.close();
        await dropHandle.close();
        await transport.disconnect();
    });

    it("supports delayed publication and journal replay", async () => {
        const transport = new MemoryEventTransport("memory");
        await transport.connect();
        const received: string[] = [];
        const handle = await transport.subscribe(subscription(), async (delivery) => {
            received.push(delivery.envelope.id);
            await transport.ack(delivery);
        });
        await transport.publish(envelope("test.event", "delayed"), { delayMs: 20 });
        await sleep(5);
        expect(received).toEqual([]);
        await sleep(35);
        expect(received).toEqual(["delayed"]);
        expect(transport.recent(1)[0].id).toBe("delayed");
        expect(await transport.replay(1)).toBe(1);
        await sleep(10);
        expect(received).toEqual(["delayed", "delayed"]);
        await handle.close();
        await transport.disconnect();
    });
});

describe("queue transport adapter", () => {
    it("publishes and acknowledges through the scheduler backend", async () => {
        const transport = new QueueEventTransport("queue", new MemoryQueueBackend());
        await transport.connect();
        const received: string[] = [];
        const handle = await transport.subscribe(subscription({ queue: "q1" }), async (delivery) => {
            received.push(delivery.envelope.id);
            await transport.ack(delivery);
        });
        await transport.publish(envelope());
        await sleep(30);
        expect(received).toEqual(["evt_1"]);
        await handle.close();
        await transport.disconnect();
    });
});

async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (predicate()) return;
        await sleep(20);
    }
    throw new Error("Timed out waiting for condition");
}

describe("durable transports (conditional)", () => {
    it.skipIf(!process.env.RAITON_TEST_REDIS_URL)(
        "fans out and routes consumer groups on Redis Streams",
        async () => {
            const url = process.env.RAITON_TEST_REDIS_URL!;
            const prefix = `raiton:test:${Date.now()}:`;
            const transportA = new RedisStreamsEventTransport("redis-a", { url, prefix, blockMs: 100 });
            const transportB = new RedisStreamsEventTransport("redis-b", { url, prefix, blockMs: 100 });
            await transportA.connect();
            await transportB.connect();

            const first: string[] = [];
            const second: string[] = [];
            const handleA = await transportA.subscribe(
                subscription({ id: "redis-fanout-a", subscriber: "a", events: ["redis.event"], group: "group-a" }),
                async (delivery) => {
                    first.push(delivery.envelope.id);
                    await transportA.ack(delivery);
                },
            );
            const handleB = await transportB.subscribe(
                subscription({ id: "redis-fanout-b", subscriber: "b", events: ["redis.event"], group: "group-b" }),
                async (delivery) => {
                    second.push(delivery.envelope.id);
                    await transportB.ack(delivery);
                },
            );

            await transportA.publish(envelope("redis.event", "r1"));
            await waitFor(() => first.length === 1 && second.length === 1);
            expect(first).toEqual(["r1"]);
            expect(second).toEqual(["r1"]);
            expect((await transportA.stats!()).connected).toBe(true);

            await handleA.close();
            await handleB.close();
            await transportA.disconnect();
            await transportB.disconnect();
        },
        30_000,
    );

    it.skipIf(!process.env.RAITON_TEST_REDIS_URL)(
        "shares a consumer group across two Redis instances",
        async () => {
            const url = process.env.RAITON_TEST_REDIS_URL!;
            const prefix = `raiton:test:${Date.now()}:`;
            const transportA = new RedisStreamsEventTransport("redis-a", { url, prefix, blockMs: 100 });
            const transportB = new RedisStreamsEventTransport("redis-b", { url, prefix, blockMs: 100 });
            await transportA.connect();
            await transportB.connect();

            const shared = new Set<string>();
            const subscribe = (transport: RedisStreamsEventTransport, id: string) =>
                transport.subscribe(
                    subscription({ id, subscriber: "shared", events: ["redis.shared"], group: "shared-group" }),
                    async (delivery) => {
                        shared.add(delivery.envelope.id);
                        await transport.ack(delivery);
                    },
                );
            const handleA = await subscribe(transportA, "redis-shared-a");
            const handleB = await subscribe(transportB, "redis-shared-b");

            for (let index = 0; index < 10; index++) {
                await transportA.publish(envelope("redis.shared", `shared-${index}`));
            }
            await waitFor(() => shared.size === 10);
            expect(shared.size).toBe(10);

            await handleA.close();
            await handleB.close();
            await transportA.disconnect();
            await transportB.disconnect();
        },
        30_000,
    );

    it.skipIf(!process.env.RAITON_TEST_AMQP_URL)(
        "fans out and shares a queue on RabbitMQ",
        async () => {
            const url = process.env.RAITON_TEST_AMQP_URL!;
            const suffix = `${Date.now()}`;
            const exchange = `raiton.test.${suffix}`;
            const transport = new RabbitMqEventTransport("rabbitmq", {
                url,
                exchange,
                queuePrefix: `raiton.test.${suffix}.`,
            });
            await transport.connect();

            const first: string[] = [];
            const second: string[] = [];
            const handleA = await transport.subscribe(
                subscription({
                    id: `rabbit-a-${suffix}`,
                    subscriber: "a",
                    events: ["rabbit.event"],
                    queue: `a-${suffix}`,
                }),
                async (delivery) => {
                    first.push(delivery.envelope.id);
                    await transport.ack(delivery);
                },
            );
            const handleB = await transport.subscribe(
                subscription({
                    id: `rabbit-b-${suffix}`,
                    subscriber: "b",
                    events: ["rabbit.event"],
                    queue: `b-${suffix}`,
                }),
                async (delivery) => {
                    second.push(delivery.envelope.id);
                    await transport.ack(delivery);
                },
            );

            await transport.publish(envelope("rabbit.event", "m1"));
            await waitFor(() => first.length === 1 && second.length === 1);
            expect(first).toEqual(["m1"]);
            expect(second).toEqual(["m1"]);

            await handleA.close();
            await handleB.close();
            await transport.disconnect();
        },
        30_000,
    );

    it.skipIf(!process.env.RAITON_TEST_AMQP_URL)(
        "shares a queue between RabbitMQ consumers",
        async () => {
            const url = process.env.RAITON_TEST_AMQP_URL!;
            const suffix = `${Date.now()}`;
            const exchange = `raiton.test.shared.${suffix}`;
            const prefix = `raiton.test.shared.${suffix}.`;
            const transportA = new RabbitMqEventTransport("rabbitmq-a", { url, exchange, queuePrefix: prefix });
            const transportB = new RabbitMqEventTransport("rabbitmq-b", { url, exchange, queuePrefix: prefix });
            await transportA.connect();
            await transportB.connect();

            const shared = new Set<string>();
            const subscribe = (transport: RabbitMqEventTransport, id: string) =>
                transport.subscribe(
                    subscription({ id, subscriber: "shared", events: ["rabbit.shared"], queue: `shared-${suffix}` }),
                    async (delivery) => {
                        shared.add(delivery.envelope.id);
                        await transport.ack(delivery);
                    },
                );
            const handleA = await subscribe(transportA, `rabbit-shared-a-${suffix}`);
            const handleB = await subscribe(transportB, `rabbit-shared-b-${suffix}`);

            for (let index = 0; index < 10; index++) {
                await transportA.publish(envelope("rabbit.shared", `rabbit-shared-${index}`));
            }
            await waitFor(() => shared.size === 10);
            expect(shared.size).toBe(10);

            await handleA.close();
            await handleB.close();
            await transportA.disconnect();
            await transportB.disconnect();
        },
        30_000,
    );
});

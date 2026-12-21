import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { defineEvent, t } from "../source/contracts/index.ts";
import { EventSubscriber, OnEvent } from "../source/framework/decorators/event.decorator.ts";
import { createEventHarness } from "../source/framework/events/testing.ts";
import { EventBusManager } from "../source/core/events/manager.ts";
import { MemoryOutboxStore, OutboxRelay, outboxRecord } from "../source/core/events/outbox.ts";
import type { OutboxStoreInterface } from "../source/types/events.ts";
import { getEventSubscribers, clearEventSubscriberRegistry } from "../source/core/events/metadata.ts";
import { Injection } from "../source/core/injection/injection.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import type { EventContextInterface } from "../source/types/events.ts";

let sequence = 0;
const name = (base: string) => `outbox${++sequence}.${base}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(async () => {
    await EventBusManager.reset();
    for (const registration of getEventSubscribers()) Injection.unregister(registration.name);
    clearEventSubscriberRegistry();
    RaitonConfig.reset();
});

describe("outbox", () => {
    it("claims, publishes and marks records as sent", async () => {
        const store = new MemoryOutboxStore();
        const published: string[] = [];
        const relay = new OutboxRelay(store, {
            intervalMs: 5,
            batchSize: 10,
            publish: async (envelope) => {
                published.push(envelope.id);
            },
        });

        const event = defineEvent({ name: name("relay.event"), payload: t.object({ id: t.string() }) });
        await store.enqueue(outboxRecord(event.create({ id: "1" }, { id: "e1" })));
        await store.enqueue(outboxRecord(event.create({ id: "2" }, { id: "e2" })));

        relay.start();
        await sleep(40);
        await relay.stop();

        expect(published.sort()).toEqual(["e1", "e2"]);
        expect(await store.stats!()).toEqual({ pending: 0, sent: 2, failed: 0 });
        const rows = await store.list!();
        expect(rows.every((row) => row.status === "sent" && Boolean(row.sentAt))).toBe(true);
    });

    it("keeps failed records claimable and exposes the error", async () => {
        const store = new MemoryOutboxStore();
        const relay = new OutboxRelay(store, {
            intervalMs: 5,
            publish: async () => {
                throw new Error("broker down");
            },
        });
        const event = defineEvent({ name: name("failed.event"), payload: t.object({ id: t.string() }) });
        await store.enqueue(outboxRecord(event.create({ id: "1" }, { id: "e1" })));
        relay.start();
        await sleep(20);
        await relay.stop();
        const rows = await store.list!();
        expect(rows[0].status).toBe("failed");
        expect(rows[0].lastError).toContain("broker down");

        const claimed = await store.claim(1);
        expect(claimed).toHaveLength(1);
        expect(claimed[0].attempts).toBe(2);
    });

    it("publishes through the bus when { outbox: true } is used", async () => {
        const event = defineEvent({ name: name("bus.event"), payload: t.object({ id: t.string() }) });
        const handled: string[] = [];

        @EventSubscriber({ name: `bus-outbox-${sequence}` })
        class BusOutboxSubscriber {
            @OnEvent(event)
            handle(ctx: EventContextInterface<{ id: string }>) {
                handled.push(ctx.payload.id);
            }
        }

        const store = new MemoryOutboxStore();
        const harness = createEventHarness({
            subscribers: [BusOutboxSubscriber],
            outboxStore: store,
            config: { outbox: { enabled: true, intervalMs: 5, batchSize: 10 } },
        });

        const receipt = await harness.publish(event, { id: "1" }, { outbox: true });
        expect(receipt.transport).toBe("outbox");
        expect(handled).toEqual([]);

        await sleep(40);
        await harness.drain();
        expect(handled).toEqual(["1"]);
        await harness.stop();
    });
});

class CrashAfterPublishStore extends MemoryOutboxStore {
    crashNextMarkSent = true;

    override async markSent(id: string): Promise<void> {
        if (this.crashNextMarkSent) {
            this.crashNextMarkSent = false;
            throw new Error("simulated crash after publication");
        }
        return super.markSent(id);
    }
}

describe("load and recovery", () => {
    it("processes 500 events fanned out to two subscribers without loss", async () => {
        const event = defineEvent({ name: name("load.event"), payload: t.object({ index: t.number() }) });
        const first: number[] = [];
        const second: number[] = [];

        @EventSubscriber({ name: `load-a-${sequence}`, concurrency: 16, maxInFlight: 200 })
        class LoadA {
            @OnEvent(event)
            handle(ctx: EventContextInterface<{ index: number }>) {
                first.push(ctx.payload.index);
            }
        }

        @EventSubscriber({ name: `load-b-${sequence}`, concurrency: 16, maxInFlight: 200 })
        class LoadB {
            @OnEvent(event)
            handle(ctx: EventContextInterface<{ index: number }>) {
                second.push(ctx.payload.index);
            }
        }

        const harness = createEventHarness({ subscribers: [LoadA, LoadB] });
        const total = 500;
        const started = performance.now();
        for (let index = 0; index < total; index++) await harness.publish(event, { index });
        await harness.drain(20_000);
        const elapsed = performance.now() - started;

        expect(first).toHaveLength(total);
        expect(second).toHaveLength(total);
        expect(new Set(first).size).toBe(total);
        expect(new Set(second).size).toBe(total);
        expect(elapsed).toBeLessThan(10_000);
        await harness.stop();
    });

    it("recovers a pending outbox record after a crash before publication", async () => {
        const event = defineEvent({ name: name("pending.event"), payload: t.object({ id: t.string() }) });
        let calls = 0;

        @EventSubscriber({ name: `pending-${sequence}`, idempotency: true })
        class PendingSubscriber {
            @OnEvent(event)
            handle() {
                calls += 1;
            }
        }

        const store = new MemoryOutboxStore();
        const harness = createEventHarness({ subscribers: [PendingSubscriber], outboxStore: store });
        await harness.publish(event, { id: "1" }, { outbox: true });
        expect(calls).toBe(0);

        const relay = new OutboxRelay(store, {
            intervalMs: 1,
            publish: (envelope) => harness.bus.publishEnvelope(envelope),
        });
        relay.start();
        await sleep(25);
        await relay.stop();
        await harness.drain();
        expect(calls).toBe(1);
        expect((await store.list!())[0].status).toBe("sent");
        await harness.stop();
    });

    it("neutralizes duplicates when a crash happens after publication", async () => {
        const event = defineEvent({ name: name("crash.event"), payload: t.object({ id: t.string() }) });
        let calls = 0;

        @EventSubscriber({ name: `crash-${sequence}`, idempotency: true })
        class CrashSubscriber {
            @OnEvent(event)
            handle() {
                calls += 1;
            }
        }

        const store = new CrashAfterPublishStore();
        const harness = createEventHarness({ subscribers: [CrashSubscriber], outboxStore: store });
        await harness.publish(event, { id: "1" }, { outbox: true });

        const publish = (envelope: any) => harness.bus.publishEnvelope(envelope);
        const firstRelay = new OutboxRelay(store, { intervalMs: 60_000, publish });
        firstRelay.start();
        await firstRelay.tick();
        await firstRelay.stop();
        await harness.drain();
        expect(calls).toBe(1);
        const failed = (await store.list!())[0];
        expect(failed.status).toBe("failed");
        expect(failed.attempts).toBe(1);

        const secondRelay = new OutboxRelay(store, { intervalMs: 60_000, publish });
        secondRelay.start();
        await secondRelay.tick();
        await secondRelay.stop();
        await harness.drain();
        expect(calls).toBe(1);
        const sent = (await store.list!())[0];
        expect(sent.status).toBe("sent");
        expect(sent.attempts).toBe(2);
        await harness.stop();
    });
});

describe("shutdown", () => {
    it("processes a burst without loss", async () => {
        const event = defineEvent({ name: name("burst.event"), payload: t.object({ index: t.number() }) });
        const seen: number[] = [];

        @EventSubscriber({ name: `burst-${sequence}`, concurrency: 8, maxInFlight: 100 })
        class BurstSubscriber {
            @OnEvent(event)
            async handle(ctx: EventContextInterface<{ index: number }>) {
                await sleep(1);
                seen.push(ctx.payload.index);
            }
        }

        const harness = createEventHarness({ subscribers: [BurstSubscriber] });
        for (let index = 0; index < 100; index++) {
            await harness.publish(event, { index });
        }
        await harness.drain(10_000);
        expect(seen).toHaveLength(100);
        expect(new Set(seen).size).toBe(100);
        await harness.stop();
    });

    it("drains in-flight handlers before returning", async () => {
        const event = defineEvent({ name: name("shutdown.event"), payload: t.object({ id: t.string() }) });
        let completed = false;

        @EventSubscriber({ name: `shutdown-${sequence}` })
        class ShutdownSubscriber {
            @OnEvent(event)
            async handle() {
                await sleep(30);
                completed = true;
            }
        }

        const harness = createEventHarness({ subscribers: [ShutdownSubscriber] });
        await harness.publish(event, { id: "1" });
        await sleep(5);
        await harness.stop();
        expect(completed).toBe(true);
    });
});

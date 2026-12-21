import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { defineEvent, t } from "../source/contracts/index.ts";
import { EventSubscriber, OnEvent } from "../source/framework/decorators/event.decorator.ts";
import { createEventHarness } from "../source/framework/events/testing.ts";
import { EventBusManager } from "../source/core/events/manager.ts";
import { EventBus } from "../source/core/events/bus.ts";
import { getEventDefinition, getEventEntry } from "../source/core/events/registry.ts";
import { getEventSubscribers, clearEventSubscriberRegistry } from "../source/core/events/metadata.ts";
import { Injection } from "../source/core/injection/injection.ts";
import { MemoryIdempotencyStore } from "../source/core/events/idempotency.ts";
import { retryDelay, resolveRetryPolicy } from "../source/core/events/retry.ts";
import { generateAsyncApi } from "../source/manifest/asyncapi.ts";
import { checkEventContracts } from "../source/manifest/events-contract.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { EventError } from "../source/core/events/errors.ts";
import type { EventContextInterface } from "../source/types/events.ts";

let sequence = 0;

function unique(base: string): string {
    sequence += 1;
    return `tests${sequence}.${base}`;
}

function resetSubscribers() {
    for (const registration of getEventSubscribers()) {
        Injection.unregister(registration.name);
    }
    clearEventSubscriberRegistry();
}

afterEach(async () => {
    await EventBusManager.reset();
    resetSubscribers();
    RaitonConfig.reset();
});

describe("defineEvent", () => {
    it("creates a typed contract, validates payloads and builds an envelope", async () => {
        const event = defineEvent({
            name: unique("user.created"),
            version: 2,
            description: "A user was created",
            payload: t.object({
                userId: t.string().min(1),
                email: t.string().email(),
            }),
            metadata: t.object({ tenantId: t.optional(t.string()) }),
            examples: [{ name: "default", payload: { userId: "u1", email: "a@b.com" } }],
        });

        expect(event.version).toBe(2);
        expect(event.description).toBe("A user was created");
        expect(event.jsonSchema().type).toBe("object");
        expect(getEventDefinition(event.name, 2)).toBe(event);
        expect(getEventEntry(event.name)?.definition).toBe(event);

        const valid = await event.validate({ userId: "u1", email: "a@b.com" });
        expect(valid.success).toBe(true);
        const invalid = await event.validate({ userId: "", email: "nope" });
        expect(invalid.success).toBe(false);
        expect(invalid.issues.length).toBe(2);

        const envelope = event.create(
            { userId: "u1", email: "a@b.com" },
            {
                correlationId: "corr",
                causationId: "cause",
                id: "fixed",
            },
        );
        expect(envelope.id).toBe("fixed");
        expect(envelope.name).toBe(event.name);
        expect(envelope.version).toBe(2);
        expect(envelope.headers["correlation-id"]).toBe("corr");
        expect(envelope.headers["causation-id"]).toBe("cause");
        expect(envelope.headers["x-raiton-schema"]).toBe(`${event.name}@2`);

        const parsed = await event.parse(envelope);
        expect(parsed.payload).toEqual({ userId: "u1", email: "a@b.com" });
    });

    it("rejects invalid names and versions", () => {
        expect(() => defineEvent({ name: "Invalid Name", payload: t.object({}) })).toThrow(EventError);
        expect(() => defineEvent({ name: unique("x.y"), version: 0, payload: t.object({}) })).toThrow(EventError);
    });

    it("rejects invalid envelopes at parse time", async () => {
        const event = defineEvent({ name: unique("invoice.paid"), payload: t.object({ id: t.string() }) });
        await expect(event.parse({ name: event.name })).rejects.toBeInstanceOf(EventError);
        await expect(
            event.parse({
                id: "1",
                name: event.name,
                version: event.version,
                occurredAt: new Date().toISOString(),
                producer: "test",
                headers: {},
                payload: {},
            }),
        ).rejects.toBeInstanceOf(EventError);
    });
});

describe("decorators", () => {
    it("rejects a duplicate handler for the same event", () => {
        const event = defineEvent({ name: unique("dup.event"), payload: t.object({}) });
        expect(() => {
            @EventSubscriber()
            class DuplicateSubscriber {
                @OnEvent(event)
                first() {}

                @OnEvent(event)
                firstAgain() {}
            }
            void DuplicateSubscriber;
        }).not.toThrow();

        expect(() => {
            const duplicate = defineEvent({ name: unique("dup.event2"), payload: t.object({}) });
            @EventSubscriber()
            class DuplicateSubscriberTwo {
                @OnEvent(duplicate)
                @OnEvent(duplicate)
                same() {}
            }
            void DuplicateSubscriberTwo;
        }).toThrow(EventError);
    });

    it("validates an empty subscriber at compile time", async () => {
        const { compileEventSubscriber } = await import("../source/core/events/builder.ts");
        @EventSubscriber({ name: `empty-${sequence}` })
        class EmptySubscriber {}
        await expect(compileEventSubscriber(EmptySubscriber)).rejects.toBeInstanceOf(EventError);
    });
});

describe("runtime memory", () => {
    it("publishes to a subscriber and exposes handled envelopes", async () => {
        const event = defineEvent({
            name: unique("order.created"),
            payload: t.object({ id: t.string() }),
        });
        const received: any[] = [];

        @EventSubscriber({ name: `orders-${sequence}` })
        class OrdersSubscriber {
            @OnEvent(event)
            handle(ctx: EventContextInterface<{ id: string }>) {
                received.push(ctx.payload);
            }
        }

        const harness = createEventHarness({ subscribers: [OrdersSubscriber] });
        const receipt = await harness.publish(event, { id: "o1" });
        expect(receipt.name).toBe(event.name);
        await harness.drain();

        expect(received).toEqual([{ id: "o1" }]);
        expect(harness.received(event.name)).toHaveLength(1);
        expect(harness.handled(event.name)).toHaveLength(1);
        expect(harness.dlq()).toHaveLength(0);
        await harness.stop();
    });

    it("fans out to two subscribers", async () => {
        const event = defineEvent({ name: unique("user.updated"), payload: t.object({ id: t.string() }) });
        let users = 0;
        let audit = 0;

        @EventSubscriber({ name: `users-${sequence}` })
        class UsersSubscriber {
            @OnEvent(event)
            handle() {
                users += 1;
            }
        }

        @EventSubscriber({ name: `audit-${sequence}` })
        class AuditSubscriber {
            @OnEvent(event)
            handle() {
                audit += 1;
            }
        }

        const harness = createEventHarness({ subscribers: [UsersSubscriber, AuditSubscriber] });
        await harness.publish(event, { id: "u1" });
        await harness.drain();
        expect(users).toBe(1);
        expect(audit).toBe(1);
        await harness.stop();
    });

    it("accepts a publication without any subscriber", async () => {
        const event = defineEvent({ name: unique("orphan.event"), payload: t.object({ id: t.string() }) });
        const harness = createEventHarness();
        const receipt = await harness.publish(event, { id: "1" });
        expect(receipt.transport).toBe("memory");
        expect(harness.handled(event.name)).toHaveLength(0);
        await harness.stop();
    });

    it("rejects an invalid payload before the transport", async () => {
        const event = defineEvent({ name: unique("strict.event"), payload: t.object({ id: t.string().uuid() }) });
        const manager = EventBusManager.current;
        manager.configure({ enabled: false });
        await expect(EventBus.current.publish(event, { id: "not-a-uuid" })).rejects.toMatchObject({
            code: "EVENT_PAYLOAD_INVALID",
        });
    });

    it("publishes many messages in order and supports local publication", async () => {
        const event = defineEvent({ name: unique("batch.event"), payload: t.object({ index: t.number() }) });
        const seen: number[] = [];

        @EventSubscriber({ name: `batch-${sequence}` })
        class BatchSubscriber {
            @OnEvent(event)
            handle(ctx: EventContextInterface<{ index: number }>) {
                seen.push(ctx.payload.index);
            }
        }

        const harness = createEventHarness({ subscribers: [BatchSubscriber] });
        const receipts = await harness.bus.publishMany([
            { event, payload: { index: 1 } },
            { event, payload: { index: 2 } },
            { event, payload: { index: 3 } },
        ]);
        expect(receipts).toHaveLength(3);
        await harness.drain();
        expect(seen).toEqual([1, 2, 3]);

        await harness.publishLocal(event, { index: 4 });
        await harness.drain();
        expect(seen).toEqual([1, 2, 3, 4]);
        await harness.stop();
    });

    it("supports delayed publication on the memory transport", async () => {
        const event = defineEvent({ name: unique("later.event"), payload: t.object({ id: t.string() }) });
        let handled = 0;

        @EventSubscriber({ name: `later-${sequence}` })
        class LaterSubscriber {
            @OnEvent(event)
            handle() {
                handled += 1;
            }
        }

        const harness = createEventHarness({ subscribers: [LaterSubscriber] });
        await harness.bus.publishLater(event, { id: "1" }, 20);
        await harness.drain();
        expect(handled).toBe(1);
        await harness.stop();
    });

    it("propagates correlation and causation to derived events", async () => {
        const first = defineEvent({ name: unique("chain.first"), payload: t.object({ id: t.string() }) });
        const second = defineEvent({ name: unique("chain.second"), payload: t.object({ id: t.string() }) });
        let parentId = "";
        const derived: any[] = [];

        @EventSubscriber({ name: `chain-a-${sequence}` })
        class ChainASubscriber {
            @OnEvent(first)
            async handle(ctx: EventContextInterface<{ id: string }>) {
                parentId = ctx.id;
                await ctx.publish(second, { id: ctx.payload.id });
            }
        }

        @EventSubscriber({ name: `chain-b-${sequence}` })
        class ChainBSubscriber {
            @OnEvent(second)
            handle(ctx: EventContextInterface<{ id: string }>) {
                derived.push({
                    correlationId: ctx.envelope.correlationId,
                    causationId: ctx.envelope.causationId,
                });
            }
        }

        const harness = createEventHarness({ subscribers: [ChainASubscriber, ChainBSubscriber] });
        await harness.publish(first, { id: "1" }, { correlationId: "req-123" });
        await harness.drain();
        expect(derived).toEqual([{ correlationId: "req-123", causationId: parentId }]);
        await harness.stop();
    });

    it("does not start a transport when the runtime is disabled", async () => {
        const manager = EventBusManager.current;
        manager.configure({ enabled: false });
        await manager.start();
        expect(manager.running).toBe(false);
        expect(manager.getTransport("memory")).toBeDefined();
        const stats = await manager.getTransport("memory")!.stats!();
        expect(stats.connected).toBe(false);
        await manager.stop();
    });
});

describe("reliability", () => {
    it("retries the configured number of times then succeeds", async () => {
        const event = defineEvent({ name: unique("retry.event"), payload: t.object({ id: t.string() }) });
        let calls = 0;

        @EventSubscriber({
            name: `retry-${sequence}`,
            retry: { attempts: 3, backoff: "fixed", baseDelayMs: 0, maxDelayMs: 0, jitter: false },
        })
        class RetrySubscriber {
            @OnEvent(event)
            handle() {
                calls += 1;
                if (calls < 3) throw new Error("transient");
            }
        }

        const harness = createEventHarness({ subscribers: [RetrySubscriber] });
        await harness.publish(event, { id: "1" });
        await harness.drain();
        expect(calls).toBe(3);
        expect(harness.dlq()).toHaveLength(0);
        expect(await EventBusManager.current.getStats().retried).toBeGreaterThanOrEqual(2);
        await harness.stop();
    });

    it("dead-letters after the retry policy is exhausted", async () => {
        const event = defineEvent({ name: unique("fail.event"), payload: t.object({ id: t.string() }) });

        @EventSubscriber({
            name: `fail-${sequence}`,
            retry: { attempts: 1, backoff: "fixed", baseDelayMs: 0, maxDelayMs: 0, jitter: false },
        })
        class FailSubscriber {
            @OnEvent(event)
            handle() {
                throw new Error("permanent");
            }
        }

        const harness = createEventHarness({ subscribers: [FailSubscriber] });
        await harness.publish(event, { id: "1" });
        await harness.drain();
        const dead = harness.dlq();
        expect(dead).toHaveLength(1);
        expect(dead[0].original.name).toBe(event.name);
        expect(dead[0].attempts).toBe(2);
        expect(dead[0].error.message).toContain("permanent");
        await harness.stop();
    });

    it("executes a duplicated event id once when idempotency is enabled", async () => {
        const event = defineEvent({ name: unique("idem.event"), payload: t.object({ id: t.string() }) });
        let calls = 0;

        @EventSubscriber({ name: `idem-${sequence}`, idempotency: true })
        class IdempotentSubscriber {
            @OnEvent(event)
            handle() {
                calls += 1;
            }
        }

        const harness = createEventHarness({ subscribers: [IdempotentSubscriber] });
        const envelope = event.create({ id: "same" }, { id: "fixed-event-id" });
        await harness.bus.publishEnvelope(envelope);
        await harness.drain();
        await harness.bus.publishEnvelope({ ...envelope });
        await harness.drain();
        expect(calls).toBe(1);
        expect(EventBusManager.current.getStats().duplicates).toBe(1);
        await harness.stop();
    });

    it("serializes handlers that share an ordering key", async () => {
        const event = defineEvent({ name: unique("order.key"), payload: t.object({ step: t.string() }) });
        const order: string[] = [];

        @EventSubscriber({ name: `ordered-${sequence}`, orderingKey: "tenant-id", concurrency: 4 })
        class OrderedSubscriber {
            @OnEvent(event)
            async handle(ctx: EventContextInterface<{ step: string }>) {
                await new Promise((resolve) => setTimeout(resolve, ctx.payload.step === "a" ? 25 : 0));
                order.push(ctx.payload.step);
            }
        }

        const harness = createEventHarness({ subscribers: [OrderedSubscriber] });
        await harness.publish(event, { step: "a" }, { headers: { "tenant-id": "acme" } });
        await harness.publish(event, { step: "b" }, { headers: { "tenant-id": "acme" } });
        await harness.drain();
        expect(order).toEqual(["a", "b"]);
        await harness.stop();
    });

    it("does not deliver to a disabled subscriber", async () => {
        const event = defineEvent({ name: unique("disabled.event"), payload: t.object({ id: t.string() }) });
        let calls = 0;

        @EventSubscriber({ name: `disabled-${sequence}`, enabled: false })
        class DisabledSubscriber {
            @OnEvent(event)
            handle() {
                calls += 1;
            }
        }

        const harness = createEventHarness({ subscribers: [DisabledSubscriber] });
        await harness.publish(event, { id: "1" });
        await harness.drain();
        expect(calls).toBe(0);
        await harness.stop();
    });

    it("computes deterministic retry delays", () => {
        const policy = resolveRetryPolicy({
            attempts: 3,
            backoff: "exponential",
            baseDelayMs: 100,
            maxDelayMs: 250,
            jitter: false,
        });
        expect(retryDelay(policy, 1)).toBe(100);
        expect(retryDelay(policy, 2)).toBe(200);
        expect(retryDelay(policy, 3)).toBe(250);
    });

    it("implements memory idempotency transitions", async () => {
        const store = new MemoryIdempotencyStore();
        expect(await store.begin("k", 10_000)).toBe("acquired");
        expect(await store.begin("k", 10_000)).toBe("in-progress");
        await store.release("k");
        expect(await store.begin("k", 10_000)).toBe("acquired");
        await store.complete("k", 10_000);
        expect(await store.begin("k", 10_000)).toBe("duplicate");
    });
});

describe("catalogue and checks", () => {
    it("detects breaking schema changes", () => {
        const baseline = {
            events: {
                contracts: [
                    {
                        name: "user.created",
                        version: 1,
                        payloadSchema: {
                            type: "object",
                            properties: {
                                email: { type: "string" },
                                age: { type: "number" },
                            },
                            required: ["email"],
                        },
                    },
                ],
            },
        };
        const current = {
            events: {
                contracts: [
                    {
                        name: "user.created",
                        version: 1,
                        payloadSchema: {
                            type: "object",
                            properties: {
                                email: { type: "number" },
                                name: { type: "string" },
                            },
                            required: ["email", "name"],
                        },
                    },
                ],
            },
        };
        const result = checkEventContracts(current as any, baseline);
        expect(result.status).toBe("breaking");
        expect(result.changes.some((change) => change.kind === "type-changed")).toBe(true);
        expect(result.changes.some((change) => change.kind === "field-removed")).toBe(true);
        expect(result.changes.some((change) => change.kind === "field-added-required")).toBe(true);
    });

    it("generates an AsyncAPI 3 document", () => {
        const document = generateAsyncApi({
            events: {
                contracts: [
                    {
                        name: "user.created",
                        version: 1,
                        payloadSchema: { type: "object", properties: { userId: { type: "string" } } },
                    },
                ],
                subscribers: [
                    {
                        name: "user-events",
                        events: ["user.created@1"],
                        transport: "memory",
                        queue: "user-events",
                        concurrency: 1,
                        retries: 3,
                        dlq: true,
                        idempotency: false,
                    },
                ],
                transports: [
                    {
                        name: "memory",
                        type: "memory",
                        capabilities: {
                            fanout: true,
                            consumerGroups: false,
                            ordering: "key",
                            delay: true,
                            replay: true,
                            deadLetter: true,
                        },
                    },
                ],
            },
        } as any);
        expect(document.asyncapi).toBe("3.0.0");
        expect(document.channels["user.created.v1"]).toBeDefined();
        expect(Object.keys(document.operations)).toContain("user-events.user.created.receive");
    });
});

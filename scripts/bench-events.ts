#!/usr/bin/env bun
/**
 * Event runtime benchmark (spec 005).
 *
 * Scenarios: disabled runtime, payload validation, envelope creation, memory
 * publication and full dispatch. Run with `--check` to enforce budgets.
 */
import { defineEvent, t } from "../source/contracts/index.ts";
import { EventSubscriber, OnEvent } from "../source/framework/decorators/event.decorator.ts";
import { createEventHarness } from "../source/framework/events/testing.ts";
import { EventBusManager } from "../source/core/events/manager.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { clearEventSubscriberRegistry } from "../source/core/events/metadata.ts";
import { Injection } from "../source/core/injection/injection.ts";

const check = process.argv.includes("--check");
const json = process.argv.includes("--json");

function percentile(samples: number[], p: number): number {
    const sorted = [...samples].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

async function measure(fn: () => Promise<void> | void, iterations: number, rounds = 5, warmup = 50) {
    for (let index = 0; index < warmup; index++) await fn();
    const samples: number[] = [];
    for (let round = 0; round < rounds; round++) {
        const started = performance.now();
        for (let index = 0; index < iterations; index++) await fn();
        samples.push(((performance.now() - started) / iterations) * 1000);
    }
    return { p50: percentile(samples, 0.5), p90: percentile(samples, 0.9), iterations };
}

const event = defineEvent({
    name: "bench.user.created",
    version: 1,
    payload: t.object({
        userId: t.string(),
        email: t.string().email(),
        age: t.number(),
    }),
});

class BenchSubscriber {
    count = 0;

    handle() {
        this.count += 1;
    }
}
// Decorators are applied programmatically through the public API so the bench
// file itself stays readable.
EventSubscriber({ name: "bench-subscriber" })(BenchSubscriber);
const descriptor = Object.getOwnPropertyDescriptor(BenchSubscriber.prototype, "handle")!;
OnEvent(event)(BenchSubscriber.prototype, "handle");
void descriptor;

const payload = { userId: "u_123", email: "user@example.com", age: 42 };

const validation = await measure(async () => {
    await event.validate(payload);
}, 3_000);

const envelope = await measure(() => {
    event.create(payload);
}, 5_000);

let harness: ReturnType<typeof createEventHarness> | undefined;

const disabled = await measure(async () => {
    const manager = EventBusManager.current;
    void manager.getStats();
}, 10_000);

harness = createEventHarness({ subscribers: [BenchSubscriber] });
await harness.publish(event, payload);
await harness.drain();

const publication = await measure(
    async () => {
        await harness!.bus.publish(event, payload);
    },
    1_000,
    3,
    20,
);
await harness.drain();

const dispatch = await measure(
    async () => {
        await harness!.bus.publish(event, payload);
        await harness!.drain();
    },
    300,
    3,
    10,
);

await harness.stop();
await EventBusManager.reset();
clearEventSubscriberRegistry();
Injection.unregister("BenchSubscriber");
RaitonConfig.reset();

function budget(name: string, fallback: number): number {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

const budgets = {
    disabledP50: budget("EVENT_BENCH_DISABLED_US", 5),
    validationP50: budget("EVENT_BENCH_VALIDATION_US", 30),
    envelopeP50: budget("EVENT_BENCH_ENVELOPE_US", 20),
    publicationP50: budget("EVENT_BENCH_PUBLICATION_US", 50),
    dispatchP50: budget("EVENT_BENCH_DISPATCH_US", 100),
};

const result = {
    schemaVersion: "1.0.0",
    scenarios: { disabled, validation, envelope, publication, dispatch },
    budgets,
    check,
};

const failures: string[] = [];
if (check) {
    if (disabled.p50 > budgets.disabledP50)
        failures.push(`disabled ${disabled.p50.toFixed(2)}µs > ${budgets.disabledP50}µs`);
    if (validation.p50 > budgets.validationP50)
        failures.push(`validation ${validation.p50.toFixed(2)}µs > ${budgets.validationP50}µs`);
    if (envelope.p50 > budgets.envelopeP50)
        failures.push(`envelope ${envelope.p50.toFixed(2)}µs > ${budgets.envelopeP50}µs`);
    if (publication.p50 > budgets.publicationP50)
        failures.push(`publication ${publication.p50.toFixed(2)}µs > ${budgets.publicationP50}µs`);
    if (dispatch.p50 > budgets.dispatchP50)
        failures.push(`dispatch ${dispatch.p50.toFixed(2)}µs > ${budgets.dispatchP50}µs`);
}

if (json) {
    process.stdout.write(JSON.stringify({ ...result, failures }, null, 2) + "\n");
} else {
    console.log("Raiton events benchmark");
    for (const [name, value] of Object.entries({ disabled, validation, envelope, publication, dispatch })) {
        console.log(
            `  ${name.padEnd(12)} p50 ${value.p50.toFixed(2).padStart(8)}µs  p90 ${value.p90.toFixed(2).padStart(8)}µs`,
        );
    }
    if (check && failures.length) {
        console.error("Budget failures:");
        for (const failure of failures) console.error(`  - ${failure}`);
    } else if (check) {
        console.log("All event budgets respected.");
    }
}

if (failures.length) process.exitCode = 1;

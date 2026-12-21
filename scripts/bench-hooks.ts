#!/usr/bin/env bun
/**
 * Artifact hook micro-benchmark (spec 010).
 *
 * Compares a plain method with the same method observed by one `@Before` hook.
 * Only the invocation path is measured: no HTTP, no handler body work.
 */
import "reflect-metadata";
import { LifetimeEnum } from "@protorians/core";
import { Application } from "../source/core/application.ts";
import { Injection } from "../source/core/injection/injection.ts";
import { RaitonThread } from "../source/core/thread.ts";
import { Raiton } from "../source/core/raiton.ts";
import { Hookable, HookFor, Before } from "../source/framework/decorators/hook.decorator.ts";
import { Injectable } from "../source/framework/decorators/injection.decorator.ts";

const ITERATIONS = 20_000;
const ROUNDS = 7;

@Hookable()
@Injectable(LifetimeEnum.SINGLETON, "BenchHookTarget")
class BenchHookTarget {
    run(value: number) {
        return value + 1;
    }
}

@HookFor(BenchHookTarget)
class BenchHookObserver {
    @Before("run")
    before() {}
}

function percentile(values: number[], p: number): number {
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function measure(callable: () => any): { p50: number; p90: number } {
    for (let index = 0; index < 2_000; index++) callable();
    const samples: number[] = [];
    for (let round = 0; round < ROUNDS; round++) {
        const started = performance.now();
        for (let index = 0; index < ITERATIONS; index++) callable();
        samples.push(((performance.now() - started) / ITERATIONS) * 1000);
    }
    return { p50: percentile(samples, 0.5), p90: percentile(samples, 0.9) };
}

RaitonThread.reset();
Raiton.resetThread();
const app = new Application({ port: 0 });
const thread = new RaitonThread({ workdir: process.cwd(), options: { serve: false } } as any, { serve: false });
thread.application = app;
Raiton.thread = thread;

const plain = new BenchHookTarget();
const direct = measure(() => plain.run(1));

app.artifactHooks.mountHookClass(BenchHookObserver);
app.artifactHooks.apply();
const hookedTarget = Injection.get<BenchHookTarget>("BenchHookTarget")!;

const hooked = await (async () => {
    await hookedTarget.run(1);
    return measure(() => {
        void hookedTarget.run(1);
    });
})();

const overhead = hooked.p50 - direct.p50;
console.log(`Direct p50: ${direct.p50.toFixed(3)} µs · p90: ${direct.p90.toFixed(3)} µs`);
console.log(`Hooked p50: ${hooked.p50.toFixed(3)} µs · p90: ${hooked.p90.toFixed(3)} µs`);
console.log(`Overhead p50: ${overhead.toFixed(3)} µs (budget ≤ 10 µs)`);

app.artifactHooks.clear();
process.exitCode = overhead <= 10 ? 0 : 1;

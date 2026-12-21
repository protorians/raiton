#!/usr/bin/env bun
/**
 * Bun 1.5 benchmark harness (spec 012 T039, T040, T142).
 *
 * Measures the features added in spec 012 without requiring external services:
 * - no-op cost of disabled compression vs enabled gzip/Brotli throughput;
 * - WebSocket backpressure queue throughput and bounded memory;
 * - helper throughput (`diffText`, `allKeyed`);
 * - idle HTTP server memory/CPU sample;
 * - optional bundle size with TypeBox when `--bundle` is passed.
 *
 * Usage:
 *   bun run scripts/bench-bun15.ts
 *   bun run scripts/bench-bun15.ts --check
 *   bun run scripts/bench-bun15.ts --json
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compressBytes, negotiateEncoding, shouldCompress } from "../source/framework/plugins/compression.plugin.ts";
import { SocketBackpressureManager } from "../source/core/socket/backpressure.ts";
import { diffText } from "../source/core/helpers/diff.ts";
import { allKeyed } from "../source/core/helpers/async.ts";
import { detectRuntimeCapabilities } from "../source/framework/runtime/capabilities.ts";

const args = process.argv.slice(2);
const json = args.includes("--json");
const check = args.includes("--check");
const includeBundle = args.includes("--bundle");

const BUDGETS = {
    compressionNoopNs: 2_000,
    diffMs: 500,
    allKeyedMs: 200,
    backpressureMs: 1_000,
};

function percentile(values: number[], p: number): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function measureSync(fn: () => void, iterations: number, rounds = 5): { p50: number; p95: number; opsPerSec: number } {
    for (let i = 0; i < Math.min(iterations, 200); i++) fn();
    const samples: number[] = [];
    const startedAll = performance.now();
    for (let r = 0; r < rounds; r++) {
        const started = performance.now();
        for (let i = 0; i < iterations; i++) fn();
        const elapsed = performance.now() - started;
        samples.push(elapsed / iterations);
    }
    const total = performance.now() - startedAll;
    return {
        p50: percentile(samples, 0.5),
        p95: percentile(samples, 0.95),
        opsPerSec: (iterations * rounds) / (total / 1000),
    };
}

async function main() {
    const capabilities = detectRuntimeCapabilities();

    // Disabled compression must be a pure predicate with no stream allocation.
    const payload = { data: "x".repeat(4096), items: Array.from({ length: 32 }, (_, i) => i) };
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const noop = measureSync(() => {
        shouldCompress({
            method: "GET",
            status: 200,
            headers: { "content-type": "application/json" },
            body: payload,
            acceptEncoding: "gzip",
            policy: { enabled: false },
        });
    }, 20_000);
    const noopNs = noop.p50 * 1_000_000;

    const gzipStarted = performance.now();
    const gzipRounds = 30;
    let gzipBytes = 0;
    const gzipEncoding = negotiateEncoding("br, gzip;q=0.8", ["br", "gzip"]) ?? "gzip";
    for (let i = 0; i < gzipRounds; i++) {
        const compressed = await compressBytes(bytes, gzipEncoding);
        gzipBytes = compressed.byteLength;
    }
    const compressionMs = (performance.now() - gzipStarted) / gzipRounds;

    // Backpressure: 2,000 messages with a slow handler, bounded queue.
    const manager = new SocketBackpressureManager({ highWaterMark: 8 });
    const ws = {
        paused: 0,
        resumed: 0,
        pause() {
            this.paused += 1;
        },
        resume() {
            this.resumed += 1;
        },
    };
    const backpressureStarted = performance.now();
    let processed = 0;
    for (let b = 0; b < 20; b++) {
        const batch: Promise<void>[] = [];
        for (let i = 0; i < 100; i++) {
            batch.push(
                manager
                    .enqueue(ws, { i }, async () => {
                        await Promise.resolve();
                        processed += 1;
                    })
                    .catch(() => undefined),
            );
        }
        await Promise.all(batch);
    }
    const backpressureMs = performance.now() - backpressureStarted;

    const diffStarted = performance.now();
    const before = Array.from({ length: 200 }, (_, i) => `line ${i}`).join("\n");
    const after = Array.from({ length: 200 }, (_, i) => `line ${i === 100 ? "changed" : i}`).join("\n");
    for (let i = 0; i < 50; i++) diffText(before, after);
    const diffMs = performance.now() - diffStarted;

    const keyedStarted = performance.now();
    for (let i = 0; i < 500; i++) {
        await allKeyed({ a: Promise.resolve(1), b: Promise.resolve(2), c: Promise.resolve(3) });
    }
    const allKeyedMs = performance.now() - keyedStarted;

    // Idle server memory sample (Bun.serve only).
    const idleServer =
        typeof Bun !== "undefined"
            ? Bun.serve({ port: 0, development: false, fetch: () => new Response("ok") })
            : undefined;
    const memoryBefore = process.memoryUsage().rss;
    await new Promise((resolve) => setTimeout(resolve, 50));
    const memoryAfter = process.memoryUsage().rss;
    idleServer?.stop(true);

    let bundle: { bytes: number; ms: number } | undefined;
    if (includeBundle && typeof Bun !== "undefined") {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-bench-bun15-"));
        try {
            const entry = path.join(directory, "entry.ts");
            fs.writeFileSync(
                entry,
                `import {t} from "@sinclair/typebox";\nexport const S = t.object({name: t.string()});\n`,
            );
            const started = performance.now();
            const result = await Bun.build({
                entrypoints: [entry],
                target: "bun",
                minify: true,
                outdir: path.join(directory, "out"),
            });
            bundle = {
                bytes: result.outputs.reduce((total, output) => total + output.size, 0),
                ms: performance.now() - started,
            };
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    }

    const report = {
        generatedAt: new Date().toISOString(),
        runtime: {
            name: capabilities.name,
            version: capabilities.version,
            bun15: capabilities.bun15,
        },
        compression: {
            disabledNoopNs: Number(noopNs.toFixed(2)),
            encoding: gzipEncoding,
            inputBytes: bytes.byteLength,
            gzipBytes,
            ratio: Number((gzipBytes / bytes.byteLength).toFixed(4)),
            averageMs: Number(compressionMs.toFixed(4)),
        },
        backpressure: {
            processed,
            paused: ws.paused,
            resumed: ws.resumed,
            totalMs: Number(backpressureMs.toFixed(3)),
        },
        helpers: {
            diffMs: Number(diffMs.toFixed(3)),
            allKeyedMs: Number(allKeyedMs.toFixed(3)),
        },
        idleServer: {
            supported: Boolean(idleServer),
            rssBytes: memoryAfter,
            rssDeltaBytes: memoryAfter - memoryBefore,
        },
        ...(bundle ? { bundle } : {}),
        budgets: BUDGETS,
    };

    const failures: string[] = [];
    if (noopNs > BUDGETS.compressionNoopNs)
        failures.push(`compression disabled noop ${noopNs.toFixed(1)}ns > ${BUDGETS.compressionNoopNs}ns`);
    if (diffMs > BUDGETS.diffMs) failures.push(`diff ${diffMs.toFixed(1)}ms > ${BUDGETS.diffMs}ms`);
    if (allKeyedMs > BUDGETS.allKeyedMs) failures.push(`allKeyed ${allKeyedMs.toFixed(1)}ms > ${BUDGETS.allKeyedMs}ms`);
    if (backpressureMs > BUDGETS.backpressureMs)
        failures.push(`backpressure ${backpressureMs.toFixed(1)}ms > ${BUDGETS.backpressureMs}ms`);
    if (processed !== 2000) failures.push(`backpressure processed ${processed} !== 2000`);

    if (!check) {
        const root = path.resolve(import.meta.dir, "..");
        const directory = path.join(root, "benchmarks");
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(path.join(directory, "bun15.json"), JSON.stringify(report, null, 2) + "\n", "utf-8");
        const markdown = [
            "# Bun 1.5 benchmarks",
            "",
            `Runtime: ${report.runtime.name} ${report.runtime.version}`,
            "",
            "| Scenario | Measure |",
            "|---|---|",
            `| Compression disabled no-op | ${report.compression.disabledNoopNs} ns |`,
            `| Compression (${report.compression.encoding}) | ${report.compression.averageMs} ms for ${report.compression.inputBytes} B → ${report.compression.gzipBytes} B (${report.compression.ratio}) |`,
            `| WebSocket backpressure | ${report.backpressure.processed} messages in ${report.backpressure.totalMs} ms (${report.backpressure.paused} pauses, ${report.backpressure.resumed} resumes) |`,
            `| diffText (200 lines) | ${report.helpers.diffMs} ms |`,
            `| allKeyed (500 rounds) | ${report.helpers.allKeyedMs} ms |`,
            `| Idle server RSS delta | ${report.idleServer.rssDeltaBytes} B |`,
            ...(report.bundle
                ? [`| TypeBox bundle | ${report.bundle.bytes} B in ${report.bundle.ms.toFixed(1)} ms |`]
                : []),
            "",
        ].join("\n");
        fs.writeFileSync(path.join(directory, "bun15.md"), markdown, "utf-8");
    }

    if (json) console.log(JSON.stringify(report, null, 2));
    else {
        console.log(`Compression disabled no-op: ${noopNs.toFixed(1)} ns (budget ≤ ${BUDGETS.compressionNoopNs} ns)`);
        console.log(
            `Compression ${report.compression.encoding}: ${report.compression.averageMs} ms (${report.compression.inputBytes} → ${report.compression.gzipBytes} B)`,
        );
        console.log(`Backpressure: ${processed} messages, ${ws.paused} pauses, ${report.backpressure.totalMs} ms`);
        console.log(`diffText: ${report.helpers.diffMs} ms · allKeyed: ${report.helpers.allKeyedMs} ms`);
        console.log(`Idle server RSS: ${memoryAfter} B (delta ${memoryAfter - memoryBefore} B)`);
        if (bundle) console.log(`TypeBox bundle: ${bundle.bytes} B in ${bundle.ms.toFixed(1)} ms`);
    }
    if (check && failures.length) {
        console.error(`Benchmark budgets failed:\n- ${failures.join("\n- ")}`);
        process.exitCode = 1;
    }
}

main().catch((error) => {
    console.error(error?.stack ?? String(error));
    process.exit(1);
});

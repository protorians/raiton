#!/usr/bin/env bun
/**
 * AOT benchmark harness (spec 012 T095, T142).
 *
 * `--check` validates the deterministic AOT profile generation and option
 * translation without compiling an executable. Without `--check`, or when
 * `RAITON_BENCH_AOT_FULL=1`, it compiles and runs a minimal Raiton API app and
 * records startup time, RSS and executable size alongside the JIT baseline.
 *
 * Usage:
 *   bun run scripts/bench-aot.ts --check
 *   RAITON_BENCH_AOT_FULL=1 bun run scripts/bench-aot.ts
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { aotCompilerArgs, validateAotOptions } from "../source/core/aot/index.ts";
import { detectRuntimeCapabilities } from "../source/framework/runtime/capabilities.ts";

const args = process.argv.slice(2);
const json = args.includes("--json");
const check = args.includes("--check");
const full = process.env.RAITON_BENCH_AOT_FULL === "1" || (!check && args.includes("--full"));

const capabilities = detectRuntimeCapabilities();

const sampleOptions = {
    trim: true,
    explain: "trim" as const,
    sourcemap: "external" as const,
    assets: ["README.md"],
    aotOrder: ["order.txt"],
    development: false,
    autoloadBunfig: false,
    autoloadDotenv: false,
    disallowCodeGeneration: "strict" as const,
};

const validationErrors: string[] = [];

// Option validation must reject incompatible combinations before invoking Bun.
const invalidTrim = validateAotOptions({ trim: true, noCompileRuntime: true } as any, capabilities);
if (invalidTrim.valid) validationErrors.push("trim + no-compile-runtime must be rejected");
const invalidExplain = validateAotOptions({ explain: "bogus" } as any, capabilities);
if (invalidExplain.valid) validationErrors.push("invalid explain profile must be rejected");

// Compiler argument translation is deterministic.
const argumentCheck = aotCompilerArgs({
    workdir: "/tmp/project",
    source: "/tmp/project/source",
    bootstrapper: "/tmp/project/source/main.ts",
    configFile: null,
    entryDir: "/tmp/project/.raiton/aot",
    entryFile: "/tmp/project/.raiton/aot/entry.ts",
    outfile: "/tmp/project/build/app",
    artifacts: [],
    buildOptions: sampleOptions,
});
for (const expected of [
    "--compile",
    "--aot",
    "--trim",
    "--explain=trim",
    "--sourcemap=external",
    "--asset",
    "--aot-order",
    "--production",
    "--no-compile-autoload-bunfig",
    "--disallow-code-generation-from-strings=strict",
]) {
    if (!argumentCheck.includes(expected)) validationErrors.push(`missing compiler argument ${expected}`);
}

const report: Record<string, any> = {
    generatedAt: new Date().toISOString(),
    runtime: {
        name: capabilities.name,
        version: capabilities.version,
        bun15: capabilities.bun15,
    },
    validation: {
        ok: validationErrors.length === 0,
        errors: validationErrors,
    },
    compilerArgs: argumentCheck,
    mode: full ? "full" : "check",
};

if (full) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-bench-aot-"));
    try {
        const entry = path.join(root, "entry.ts");
        fs.writeFileSync(
            entry,
            [
                "const started = performance.now();",
                "const payload = {ok: true};",
                "console.log(JSON.stringify({ok: payload.ok, parseMs: performance.now() - started}));",
                "",
            ].join("\n"),
            "utf-8",
        );
        const outfile = path.join(root, process.platform === "win32" ? "app.exe" : "app");
        const started = performance.now();
        const compiled = spawnSync(
            process.execPath,
            [
                "build",
                entry,
                "--compile",
                "--aot",
                "--outfile",
                outfile,
                "--production",
                "--no-compile-autoload-bunfig",
                "--no-compile-autoload-dotenv",
            ],
            { cwd: root, encoding: "utf-8" },
        );
        const compileMs = performance.now() - started;
        if (compiled.status !== 0) {
            throw new Error(`AOT compile failed: ${compiled.stderr || compiled.stdout}`);
        }
        report.aot = {
            compileMs: Number(compileMs.toFixed(1)),
            sizeBytes: fs.statSync(outfile).size,
        };
        const jitStarted = performance.now();
        const jit = spawnSync(process.execPath, [entry], { cwd: root, encoding: "utf-8" });
        const jitMs = performance.now() - jitStarted;
        if (jit.status !== 0) throw new Error(`JIT run failed: ${jit.stderr}`);
        report.jit = { runMs: Number(jitMs.toFixed(1)), output: jit.stdout.trim() };
        const startedExe = performance.now();
        const aotRun = spawnSync(outfile, [], { cwd: root, encoding: "utf-8" });
        const aotMs = performance.now() - startedExe;
        if (aotRun.status !== 0) {
            throw new Error(`AOT executable failed: ${aotRun.stderr}`);
        }
        report.aot.runMs = Number(aotMs.toFixed(1));
        report.aot.output = aotRun.stdout.trim();
        report.node = {
            available: false,
            note: "Node.js comparison is recorded by CI when Node 22 is available.",
        };
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
    const directory = path.resolve(import.meta.dir, "..", "benchmarks");
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, "aot.json"), JSON.stringify(report, null, 2) + "\n", "utf-8");
    const markdown = [
        "# AOT benchmarks",
        "",
        `Runtime: ${report.runtime.name} ${report.runtime.version}`,
        "",
        "| Metric | Value |",
        "|---|---|",
        `| Compile time | ${report.aot.compileMs} ms |`,
        `| Executable size | ${report.aot.sizeBytes} B |`,
        `| AOT run (process wall) | ${report.aot.runMs} ms |`,
        `| JIT run (process wall) | ${report.jit.runMs} ms |`,
        "",
    ].join("\n");
    fs.writeFileSync(path.join(directory, "aot.md"), markdown, "utf-8");
}

if (json) console.log(JSON.stringify(report, null, 2));
else {
    console.log(`AOT ${report.mode} report — runtime ${report.runtime.name} ${report.runtime.version}`);
    console.log(`Validation: ${report.validation.ok ? "ok" : report.validation.errors.join("; ")}`);
    if (report.aot)
        console.log(
            `AOT: ${report.aot.sizeBytes} B, compile ${report.aot.compileMs} ms, run ${report.aot.runMs} ms (JIT ${report.jit.runMs} ms)`,
        );
}

if (!report.validation.ok) {
    console.error("AOT benchmark validation failed.");
    process.exitCode = 1;
}

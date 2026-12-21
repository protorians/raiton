#!/usr/bin/env bun
/**
 * Generated Bun project smoke test (spec 012 T144, T091).
 *
 * Generates a Bun API project, links it against this working tree, then runs:
 * check, lint, fmt --check, test, build, build --archive zip, start (health
 * request) and build --compile (AOT executable health request).
 *
 * Usage:
 *   bun run scripts/smoke-project.ts
 *   bun run scripts/smoke-project.ts --skip-compile
 *   bun run scripts/smoke-project.ts --json
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { readArchive } from "../source/core/archive/index.ts";

const args = process.argv.slice(2);
const json = args.includes("--json");
const skipCompile = args.includes("--skip-compile");
const keep = args.includes("--keep");

const repo = path.resolve(import.meta.dir, "..");
const bin = path.join(repo, "source", "bin", "index.ts");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-smoke-"));
const project = path.join(temp, "smoke-app");
const steps: Array<{ name: string; ok: boolean; durationMs: number; detail?: string }> = [];

function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            const port = typeof address === "object" && address ? address.port : 0;
            server.close(() => resolve(port));
        });
    });
}

function run(
    name: string,
    command: string,
    commandArgs: string[],
    cwd: string,
    env: Record<string, string | undefined> = {},
): void {
    const started = performance.now();
    const result = spawnSync(command, commandArgs, {
        cwd,
        encoding: "utf-8",
        env: { ...process.env, NO_COLOR: "1", ...env },
        timeout: 180_000,
    });
    const durationMs = Math.round(performance.now() - started);
    const ok = result.status === 0;
    steps.push({
        name,
        ok,
        durationMs,
        ...(ok ? {} : { detail: `${result.stdout ?? ""}${result.stderr ?? ""}`.trim().slice(-4000) }),
    });
    if (!ok) {
        throw new Error(`Step "${name}" failed (exit ${result.status}):\n${result.stdout ?? ""}${result.stderr ?? ""}`);
    }
}

function linkWorkspaceDependencies(): void {
    const modules = path.join(project, "node_modules");
    fs.mkdirSync(path.join(modules, ".bin"), { recursive: true });
    const repoModules = path.join(repo, "node_modules");
    for (const entry of fs.readdirSync(repoModules)) {
        if (entry === ".bin" || entry === "raiton") continue;
        const target = path.join(modules, entry);
        if (!fs.existsSync(target)) fs.symlinkSync(path.join(repoModules, entry), target, "dir");
    }
    fs.symlinkSync(repo, path.join(modules, "raiton"), "dir");
    const repoBin = path.join(repoModules, ".bin");
    for (const entry of fs.readdirSync(repoBin)) {
        if (entry === "raiton") continue;
        const target = path.join(modules, ".bin", entry);
        if (!fs.existsSync(target)) fs.symlinkSync(path.join(repoBin, entry), target);
    }
    fs.symlinkSync(bin, path.join(modules, ".bin", "raiton"));
}

function replaceConfigPort(port: number): void {
    const configFile = path.join(project, "raiton.config.ts");
    const content = fs.readFileSync(configFile, "utf-8").replace("port: 5711", `port: ${port}`);
    fs.writeFileSync(configFile, content, "utf-8");
}

async function waitForHealth(child: any, url: string, timeoutMs = 20_000): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (child.exitCode !== null) {
            throw new Error(`Server exited early with code ${child.exitCode}`);
        }
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
            if (response.ok) {
                await response.text();
                return;
            }
        } catch {
            // Keep polling until ready.
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error(`Timed out waiting for ${url}`);
}

async function startAndCheck(
    name: string,
    command: string,
    commandArgs: string[],
    url: string,
    cwd: string,
    env: Record<string, string | undefined> = {},
): Promise<void> {
    const started = performance.now();
    let output = "";
    const child = spawn(command, commandArgs, {
        cwd,
        env: { ...process.env, NO_COLOR: "1", ...env },
        stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk) => {
        output += chunk.toString();
    });
    child.stderr?.on("data", (chunk) => {
        output += chunk.toString();
    });
    try {
        await waitForHealth(child, url);
        steps.push({ name, ok: true, durationMs: Math.round(performance.now() - started) });
    } catch (error: any) {
        steps.push({
            name,
            ok: false,
            durationMs: Math.round(performance.now() - started),
            detail: `${error?.message ?? error}\n${output.slice(-4000)}`,
        });
        throw new Error(`Step "${name}" failed: ${error?.message ?? error}\n${output}`);
    } finally {
        if (child.exitCode === null) {
            child.kill("SIGTERM");
            await new Promise((resolve) => setTimeout(resolve, 200));
            if (child.exitCode === null) child.kill("SIGKILL");
        }
    }
}

async function main() {
    try {
        run(
            "new",
            process.execPath,
            [bin, "new", "smoke-app", "--template", "api", "--runtime", "bun", "--yes", "--no-install", "--json"],
            temp,
        );
        linkWorkspaceDependencies();

        const port = await freePort();
        replaceConfigPort(port);

        run("check", process.execPath, ["run", "check"], project);
        run("lint", process.execPath, ["run", "lint"], project);
        run("fmt", process.execPath, ["run", "fmt", "--", "--check"], project);
        run("test", process.execPath, ["test"], project);

        run("build", process.execPath, [bin, "build", "--no-check", "--backend", "esbuild", "--json"], project);
        if (!fs.existsSync(path.join(project, ".raiton", "server", "main.mjs"))) {
            throw new Error("Expected .raiton/server/main.mjs after build");
        }

        run(
            "archive",
            process.execPath,
            [bin, "build", "--no-check", "--backend", "bun", "--archive", "zip", "--json"],
            project,
        );
        const archiveFile = path.join(project, "build", "smoke-app.zip");
        if (!fs.existsSync(archiveFile)) throw new Error("Expected build/smoke-app.zip");
        const entries = await readArchive(archiveFile);
        if (!entries.some((entry) => entry.path.endsWith("main.mjs"))) {
            throw new Error("Archive does not contain main.mjs");
        }

        await startAndCheck(
            "start",
            process.execPath,
            [bin, "start", "--json"],
            `http://127.0.0.1:${port}/api/health`,
            project,
        );

        if (!skipCompile) {
            const outfile = path.join(project, ".raiton", "bin", "smoke-app");
            run(
                "compile",
                process.execPath,
                [bin, "build", "--compile", "--no-check", "--outfile", outfile, "--json"],
                project,
                { NODE_ENV: "production" },
            );
            if (!fs.existsSync(outfile)) throw new Error("Expected compiled executable");
            await startAndCheck("compiled-health", outfile, [], `http://127.0.0.1:${port}/api/health`, project, {
                NODE_ENV: "production",
            });
        }
    } finally {
        if (!keep) fs.rmSync(temp, { recursive: true, force: true });
    }

    const report = {
        ok: true,
        project: keep ? project : undefined,
        skippedCompile: skipCompile,
        steps,
    };
    if (json) console.log(JSON.stringify(report, null, 2));
    else {
        for (const step of steps) {
            console.log(`${step.ok ? "✓" : "✗"} ${step.name} (${step.durationMs}ms)`);
        }
        console.log("Generated Bun project smoke test passed.");
    }
}

main().catch((error) => {
    const report = { ok: false, steps, error: error?.stack ?? String(error) };
    if (json) console.log(JSON.stringify(report, null, 2));
    else console.error(error?.stack ?? String(error));
    process.exit(1);
});

#!/usr/bin/env bun
/**
 * Generate the public `.d.ts` files under `build/types`.
 *
 * Bun >= 1.5 ships `bun build --dts`, which is faster and uses the same
 * TypeScript checker as `bun check`. Older Bun releases and Node.js fall back
 * to `tsc -p tsconfig.build.json`. Both paths are verified against the
 * declaration entry points declared in package.json.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const outdir = path.join(root, "build", "types");
const packageFile = path.join(root, "package.json");

function readPackage(): any {
    return JSON.parse(fs.readFileSync(packageFile, "utf-8"));
}

function bunVersion(): string {
    const versions = process.versions as Record<string, string | undefined>;
    return String((globalThis as any).Bun ? (versions.bun ?? "0.0.0") : "0.0.0");
}

function bunAtLeast(major: number, minor: number): boolean {
    const [a, b] = bunVersion().split(".").map(Number);
    return a > major || (a === major && b >= minor);
}

function declarationEntries(): string[] {
    const pkg = readPackage();
    const entries: string[] = [];
    for (const value of Object.values(pkg.exports ?? {})) {
        const target = typeof value === "string" ? value : ((value as any)?.import ?? (value as any)?.default);
        if (typeof target !== "string" || !target.startsWith("./source/") || !target.endsWith(".ts")) continue;
        if (target.includes("*")) continue;
        const absolute = path.join(root, target.slice(2));
        if (fs.existsSync(absolute)) entries.push(target.slice(2));
    }
    return [...new Set(entries)].sort();
}

function removeScriptOutputs(directory: string): void {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) removeScriptOutputs(target);
        else if (/\.(m?js|cjs|map)$/i.test(entry.name)) fs.rmSync(target, { force: true });
    }
}

function verify(): void {
    const required = [
        "core/index.d.ts",
        "framework/index.d.ts",
        "types/index.d.ts",
        "contracts/index.d.ts",
        "manifest/index.d.ts",
    ];
    for (const file of required) {
        const target = path.join(outdir, file);
        if (!fs.existsSync(target)) {
            throw new Error(`Missing declaration file after build: ${path.relative(root, target)}`);
        }
    }
}

fs.rmSync(outdir, { recursive: true, force: true });
fs.mkdirSync(outdir, { recursive: true });

let status = 1;
if (bunAtLeast(1, 5)) {
    const entries = declarationEntries();
    const result = spawnSync(
        process.execPath,
        ["build", ...entries, "--target=bun", "--dts", "--root", "source", "--outdir", outdir],
        { cwd: root, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] },
    );
    if (result.status === 0) {
        removeScriptOutputs(outdir);
        status = 0;
    } else {
        const detail = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
        console.error(`[build:types] bun build --dts failed, falling back to tsc:\n${detail}`);
    }
}

if (status !== 0) {
    const tsc = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
    const result = spawnSync(tsc, ["-p", "tsconfig.build.json"], {
        cwd: root,
        encoding: "utf-8",
        stdio: "inherit",
    });
    status = result.status ?? 1;
}

if (status !== 0) {
    console.error("[build:types] Declaration generation failed.");
    process.exit(status || 1);
}

verify();
console.log(`[build:types] Declarations generated in ${path.relative(root, outdir)}.`);

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { isDenoUsed, isNodeUsed } from "../../bin/constants.ts";
import { isUpdateCacheFresh, readUpdateCache, updateCachePath, updateCacheTtlMs } from "./cache.ts";
import { DEFAULT_REPOSITORY } from "./releases.ts";
import { isNewerVersion, type ReleaseChannel } from "./version.ts";

export interface NotificationOptions {
    currentVersion: string;
    channel: ReleaseChannel;
    repo?: string;
    argv?: string[];
    stdout?: Pick<NodeJS.WriteStream, "isTTY" | "write">;
    cacheFile?: string;
}

export interface NotificationResult {
    notified: boolean;
    needsRefresh: boolean;
}

function commandArguments(argv: string[]): string[] {
    // Bun and Node expose [runtime, script, ...args]. The CLI only exposes the
    // Deno shape through CliTools, but it keeps the same two leading entries.
    return argv.slice(2);
}

export function shouldCheckForUpdates(argv: string[] = process.argv): boolean {
    if (process.env.RAITON_UPDATE_REFRESH === "1") return false;
    if (process.env.RAITON_NO_UPDATE_CHECK === "1" || process.env.NO_UPDATE_NOTIFIER === "1") return false;
    if (["1", "true", "yes"].includes(String(process.env.CI ?? "").toLowerCase())) return false;
    if (!process.stderr.isTTY) return false;

    const args = commandArguments(argv);
    if (args.includes("--json")) return false;
    if (args.some((arg) => ["--help", "-h", "--version", "-V"].includes(arg))) return false;

    const command = args.find((arg) => !arg.startsWith("-"));
    if (!command) return false;
    if (["update", "upgrade"].includes(command)) return false;
    if (command === "version") return false;

    return true;
}

/** Name of the first command invoked, used to avoid recursion and noise. */
export function invokedCommand(argv: string[] = process.argv): string | null {
    return commandArguments(argv).find((arg) => !arg.startsWith("-")) ?? null;
}

export function notifyCachedUpdate(options: NotificationOptions): NotificationResult {
    const repo = options.repo ?? process.env.RAITON_REPO ?? DEFAULT_REPOSITORY;
    const cacheFile = options.cacheFile ?? updateCachePath();
    const cache = readUpdateCache(cacheFile);
    const fresh = isUpdateCacheFresh(cache, updateCacheTtlMs());
    const matching = Boolean(cache && cache.repo === repo && cache.channel === options.channel);

    if (!matching || !fresh) {
        return { notified: false, needsRefresh: true };
    }

    const latest = cache!.latest;
    if (!latest || !isNewerVersion(latest.version, options.currentVersion)) {
        return { notified: false, needsRefresh: false };
    }

    const output = options.stdout ?? process.stderr;
    const breaking = latest.breaking ? " ⚠ possible breaking changes" : "";
    output.write(
        `\n[raiton] Update available on ${options.channel}: ` +
            `${latest.version} (current ${options.currentVersion})${breaking}\n` +
            `[raiton] Run \`raiton update\` to install it, or \`raiton update check\` for details.\n`,
    );

    return { notified: true, needsRefresh: false };
}

/**
 * Resolve a runnable JS/TS entry for the current CLI. Node cannot import the
 * TypeScript bin directly, so it falls back to the compiled bundle shipped in
 * the package.
 */
function resolveRefreshScript(): string | null {
    const script = process.argv[1];
    if (!script) return null;

    let resolved = script;
    try {
        if (fs.existsSync(script)) resolved = fs.realpathSync(script);
    } catch {
        // Keep the original path.
    }

    if (isNodeUsed && resolved.endsWith(".ts")) {
        const built = path.resolve(path.dirname(resolved), "..", "..", "build", "bin", "index.mjs");
        return fs.existsSync(built) ? built : null;
    }

    return resolved;
}

/**
 * Refresh the cache in a detached process. The current invocation never waits
 * for the network and the child output stays invisible.
 */
export function refreshUpdateCacheInBackground(options: NotificationOptions): boolean {
    if (process.env.RAITON_UPDATE_REFRESH === "1") return false;
    const script = resolveRefreshScript();
    if (!script) return false;

    const args = ["update", "check", "--refresh", "--quiet", "--json"];
    let command = process.execPath;
    let commandArgs = [script, ...args];

    if (isDenoUsed) {
        command = process.execPath || "deno";
        commandArgs = ["run", "-A", script, ...args];
    }

    try {
        const child = spawn(command, commandArgs, {
            detached: true,
            stdio: "ignore",
            windowsHide: true,
            env: {
                ...process.env,
                RAITON_UPDATE_REFRESH: "1",
                NO_COLOR: process.env.NO_COLOR ?? "1",
            },
        });
        child.unref();
        return true;
    } catch {
        return false;
    }
}

/**
 * Passive update notification used by the bootstrapper.
 *
 * - A cached result is printed immediately to stderr (never stdout, so `--json`
 *   consumers are unaffected).
 * - A stale/missing cache schedules one detached `update check` so the next CLI
 *   invocation can show the notice without delaying the current command.
 */
export function maybeNotifyUpdate(options: NotificationOptions): NotificationResult {
    if (!shouldCheckForUpdates(options.argv)) {
        return { notified: false, needsRefresh: false };
    }

    const result = notifyCachedUpdate(options);
    if (result.needsRefresh) refreshUpdateCacheInBackground(options);
    return result;
}

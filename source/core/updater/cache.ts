import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {GithubRelease} from "./releases.ts";
import type {ReleaseChannel} from "./version.ts";

export const UPDATE_CACHE_SCHEMA = 1;
export const DEFAULT_UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface CachedRelease {
    version: string;
    tagName: string;
    name: string;
    url: string;
    publishedAt: string;
    prerelease: boolean;
    breaking: boolean;
}

export interface UpdateCache {
    schema: number;
    checkedAt: number;
    repo: string;
    channel: ReleaseChannel;
    currentVersion: string;
    latest: CachedRelease | null;
}

export function updateCachePath(): string {
    const explicit = process.env.RAITON_UPDATE_CACHE_FILE;
    if (explicit) return path.resolve(explicit);

    const cacheRoot = process.env.RAITON_CACHE_DIR
        ?? process.env.XDG_CACHE_HOME
        ?? path.join(os.homedir(), ".cache");

    return path.join(cacheRoot, "raiton", "update-check.json");
}

export function updateCacheTtlMs(): number {
    const value = Number(process.env.RAITON_UPDATE_CHECK_TTL_MS);
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_UPDATE_CACHE_TTL_MS;
}

export function readUpdateCache(file = updateCachePath()): UpdateCache | null {
    try {
        if (!fs.existsSync(file)) return null;
        const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
        if (parsed?.schema !== UPDATE_CACHE_SCHEMA) return null;
        if (typeof parsed.checkedAt !== "number") return null;
        if (typeof parsed.repo !== "string") return null;
        if (!["stable", "alpha", "beta"].includes(parsed.channel)) return null;
        if (typeof parsed.currentVersion !== "string") return null;
        if (parsed.latest !== null && typeof parsed.latest?.version !== "string") return null;
        return parsed as UpdateCache;
    } catch {
        return null;
    }
}

export function writeUpdateCache(cache: UpdateCache, file = updateCachePath()): void {
    try {
        fs.mkdirSync(path.dirname(file), {recursive: true});
        const temporary = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(temporary, JSON.stringify(cache, null, 2) + "\n", "utf-8");
        fs.renameSync(temporary, file);
    } catch {
        // The update check must never break the actual command. A read-only
        // home/cache directory only disables the passive notification.
    }
}

export function clearUpdateCache(file = updateCachePath()): void {
    try {
        fs.rmSync(file, {force: true});
    } catch {
        // Ignore.
    }
}

export function isUpdateCacheFresh(cache: UpdateCache | null, ttlMs = updateCacheTtlMs()): boolean {
    return Boolean(cache) && Date.now() - cache!.checkedAt <= ttlMs;
}

export function cachedReleaseFromGithub(
    release: GithubRelease,
    breaking: boolean,
): CachedRelease {
    return {
        version: release.version,
        tagName: release.tagName,
        name: release.name,
        url: release.htmlUrl,
        publishedAt: release.publishedAt,
        prerelease: release.prerelease,
        breaking,
    };
}

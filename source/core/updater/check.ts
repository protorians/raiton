import {
    cachedReleaseFromGithub,
    isUpdateCacheFresh,
    readUpdateCache,
    updateCachePath,
    updateCacheTtlMs,
    writeUpdateCache,
    type CachedRelease,
} from "./cache.ts";
import { DEFAULT_REPOSITORY, checkReleaseUpdate, fetchGithubReleases, type GithubRelease } from "./releases.ts";
import { isNewerVersion, type ReleaseChannel } from "./version.ts";

export interface CheckForUpdatesOptions {
    currentVersion: string;
    channel: ReleaseChannel;
    repo?: string;
    force?: boolean;
    useCache?: boolean;
    cacheFile?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    ttlMs?: number;
}

export interface UpdateCheckResult {
    schemaVersion: string;
    status: "update-available" | "up-to-date" | "no-release";
    channel: ReleaseChannel;
    currentVersion: string;
    latest: CachedRelease | null;
    tagName: string | null;
    url: string | null;
    publishedAt: string | null;
    breaking: boolean;
    fromCache: boolean;
    checkedAt: number;
    releases?: GithubRelease[];
}

const CHECK_SCHEMA_VERSION = "1.0.0";

function fromCache(cached: ReturnType<typeof readUpdateCache>, currentVersion: string): UpdateCheckResult {
    const latest = cached!.latest;

    // The cached result belongs to a previous invocation. Re-evaluate the
    // comparison against the version running right now so an update performed
    // in another terminal is reflected immediately.
    let updateAvailable = false;
    if (latest) {
        updateAvailable = isNewerVersion(latest.version, currentVersion);
    }

    return {
        schemaVersion: CHECK_SCHEMA_VERSION,
        status: latest ? (updateAvailable ? "update-available" : "up-to-date") : "no-release",
        channel: cached!.channel,
        currentVersion,
        latest,
        tagName: latest?.tagName ?? null,
        url: latest?.url ?? null,
        publishedAt: latest?.publishedAt ?? null,
        breaking: Boolean(latest?.breaking),
        fromCache: true,
        checkedAt: cached!.checkedAt,
    };
}

/**
 * Resolve the latest release for a channel, using a short-lived cache unless
 * `force` is set. Fetched results are written back to the cache so the passive
 * CLI notification can reuse them.
 */
export async function checkForUpdates(options: CheckForUpdatesOptions): Promise<UpdateCheckResult> {
    const repo = options.repo ?? process.env.RAITON_REPO ?? DEFAULT_REPOSITORY;
    const cacheFile = options.cacheFile ?? updateCachePath();
    const useCache = options.useCache !== false && !options.force;
    const cached = readUpdateCache(cacheFile);

    if (
        useCache &&
        cached &&
        cached.repo === repo &&
        cached.channel === options.channel &&
        isUpdateCacheFresh(cached, options.ttlMs ?? updateCacheTtlMs())
    ) {
        return fromCache(cached, options.currentVersion);
    }

    const releases = await fetchGithubReleases({
        repo,
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
    });

    const check = checkReleaseUpdate(options.currentVersion, releases, options.channel);
    const checkedAt = Date.now();
    const latest = check.latest ? cachedReleaseFromGithub(check.latest, check.breaking) : null;

    writeUpdateCache(
        {
            schema: 1,
            checkedAt,
            repo,
            channel: options.channel,
            currentVersion: options.currentVersion,
            latest,
        },
        cacheFile,
    );

    return {
        schemaVersion: CHECK_SCHEMA_VERSION,
        status: latest ? (check.updateAvailable ? "update-available" : "up-to-date") : "no-release",
        channel: options.channel,
        currentVersion: options.currentVersion,
        latest,
        tagName: check.latest?.tagName ?? null,
        url: check.latest?.htmlUrl ?? null,
        publishedAt: check.latest?.publishedAt ?? null,
        breaking: check.breaking,
        fromCache: false,
        checkedAt,
        releases,
    };
}

/** Cache a specific release after a successful update. */
export function rememberRelease(options: {
    currentVersion: string;
    channel: ReleaseChannel;
    repo?: string;
    latest: CachedRelease | null;
    cacheFile?: string;
}): void {
    writeUpdateCache(
        {
            schema: 1,
            checkedAt: Date.now(),
            repo: options.repo ?? process.env.RAITON_REPO ?? DEFAULT_REPOSITORY,
            channel: options.channel,
            currentVersion: options.currentVersion,
            latest: options.latest,
        },
        options.cacheFile ?? updateCachePath(),
    );
}

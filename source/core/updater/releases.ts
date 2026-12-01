import {UpdateError} from "./errors.ts";
import {
    channelFromVersion,
    compareVersions,
    isPotentiallyBreakingUpdate,
    matchesChannel,
    parseVersion,
    type ReleaseChannel,
} from "./version.ts";

/** Normalized GitHub release. */
export interface GithubRelease {
    tagName: string;
    name: string;
    version: string;
    prerelease: boolean;
    draft: boolean;
    publishedAt: string;
    htmlUrl: string;
    body: string;
}

export interface FetchReleasesOptions {
    repo?: string;
    token?: string;
    apiUrl?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
}

export interface ReleaseCheck {
    channel: ReleaseChannel;
    currentVersion: string;
    latest: GithubRelease | null;
    updateAvailable: boolean;
    breaking: boolean;
}

export const DEFAULT_REPOSITORY = "protorians/raiton";

export function stripVersionPrefix(version: string): string {
    return version.trim().replace(/^v/i, "");
}

/** Convert one item of the GitHub `/releases` payload. */
export function mapGithubRelease(raw: any): GithubRelease | null {
    const tagName = typeof raw?.tag_name === "string" ? raw.tag_name.trim() : "";
    if (!tagName) return null;

    return {
        tagName,
        name: typeof raw?.name === "string" && raw.name ? raw.name : tagName,
        version: stripVersionPrefix(tagName),
        prerelease: raw?.prerelease === true,
        draft: raw?.draft === true,
        publishedAt: typeof raw?.published_at === "string" ? raw.published_at : "",
        htmlUrl: typeof raw?.html_url === "string" ? raw.html_url : "",
        body: typeof raw?.body === "string" ? raw.body : "",
    };
}

/** Channel exposed by a release. The tag is authoritative, not the flag. */
export function releaseChannel(release: GithubRelease): ReleaseChannel | null {
    if (!release.version || !parseVersion(release.version)) return null;

    const channel = channelFromVersion(release.version);
    if (!matchesChannel(release.version, channel)) return null;
    if (channel === "stable" && release.prerelease) {
        // A release explicitly flagged as a pre-release must never be offered
        // to stable projects, even when its tag has no suffix.
        return null;
    }
    return channel;
}

/** Newest non-draft release for a channel. */
export function selectLatestRelease(
    releases: GithubRelease[],
    channel: ReleaseChannel,
): GithubRelease | null {
    return releases
        .filter(release => !release.draft)
        .filter(release => releaseChannel(release) === channel)
        .sort((a, b) => {
            try {
                return compareVersions(b.version, a.version);
            } catch {
                return 0;
            }
        })[0] ?? null;
}

/** Find one release by version, with or without the `v` prefix. */
export function findReleaseByVersion(
    releases: GithubRelease[],
    version: string,
): GithubRelease | null {
    const wanted = stripVersionPrefix(version);
    return releases.find(release => !release.draft && release.version === wanted) ?? null;
}

export function checkReleaseUpdate(
    currentVersion: string,
    releases: GithubRelease[],
    channel: ReleaseChannel,
): ReleaseCheck {
    const latest = selectLatestRelease(releases, channel);
    let updateAvailable = false;
    let breaking = false;

    if (latest) {
        try {
            updateAvailable = compareVersions(latest.version, currentVersion) > 0;
            breaking = isPotentiallyBreakingUpdate(currentVersion, latest.version, latest.body);
        } catch {
            updateAvailable = false;
        }
    }

    return {channel, currentVersion, latest, updateAvailable, breaking};
}

/**
 * Fetch public releases from the GitHub REST API.
 *
 * `RAITON_UPDATE_API_URL` can point at a mirror/proxy (also used by tests).
 */
export async function fetchGithubReleases(options: FetchReleasesOptions = {}): Promise<GithubRelease[]> {
    const repo = options.repo ?? process.env.RAITON_REPO ?? DEFAULT_REPOSITORY;
    const apiUrl = options.apiUrl
        ?? process.env.RAITON_UPDATE_API_URL
        ?? `https://api.github.com/repos/${repo}/releases?per_page=100`;
    const token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    const timeoutMs = options.timeoutMs ?? 8_000;

    if (typeof fetchImpl !== "function") {
        throw new UpdateError("No fetch implementation available to check GitHub releases", {
            code: "UPDATE_FETCH_UNAVAILABLE",
            hint: "Use Node.js 18+, Bun or Deno and run `raiton update check` again.",
        });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const headers: Record<string, string> = {
            Accept: "application/vnd.github+json",
            "User-Agent": "raiton-updater",
        };
        if (token) headers.Authorization = `Bearer ${token}`;

        const response = await fetchImpl(apiUrl, {headers, signal: controller.signal});
        if (!response.ok) {
            throw new UpdateError(
                `GitHub release lookup failed with HTTP ${response.status}`,
                {
                    code: response.status === 403 ? "UPDATE_RATE_LIMITED" : "UPDATE_FETCH_FAILED",
                    hint: response.status === 403
                        ? "GitHub rate limit reached. Retry later or set GITHUB_TOKEN."
                        : "Check your network connection and try `raiton update check` again.",
                },
            );
        }

        const payload = await response.json();
        if (!Array.isArray(payload)) {
            throw new UpdateError("Unexpected GitHub release payload", {
                code: "UPDATE_INVALID_PAYLOAD",
            });
        }

        return payload
            .map(mapGithubRelease)
            .filter((release): release is GithubRelease => release !== null);
    } catch (error: any) {
        if (error instanceof UpdateError) throw error;
        if (error?.name === "AbortError" || error?.name === "TimeoutError") {
            throw new UpdateError(`GitHub release lookup timed out after ${timeoutMs}ms`, {
                code: "UPDATE_TIMEOUT",
                hint: "Check your network connection and retry.",
            });
        }
        throw new UpdateError(`Could not read GitHub releases: ${error?.message ?? error}`, {
            code: "UPDATE_FETCH_FAILED",
            hint: "Check your network connection and retry.",
        });
    } finally {
        clearTimeout(timer);
    }
}

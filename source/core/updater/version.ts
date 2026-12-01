/**
 * Channel and semver helpers used by the updater.
 *
 * Raiton publishes one channel per branch:
 * - `main` -> stable releases (`X.Y.Z`)
 * - `beta` -> beta pre-releases (`X.Y.Z-beta.N`)
 * - `alpha` -> alpha pre-releases (`X.Y.Z-alpha.N`)
 *
 * Release candidates (`rc`) are treated as beta: they are pre-releases that
 * should not be offered to stable projects.
 */

export type ReleaseChannel = "stable" | "alpha" | "beta";

export interface ParsedVersion {
    major: number;
    minor: number;
    patch: number;
    prerelease: string[];
    build: string[];
    raw: string;
}

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

/** Parse a semver string, accepting an optional leading `v`. */
export function parseVersion(input: string | null | undefined): ParsedVersion | null {
    if (!input) return null;
    const match = String(input).trim().match(VERSION_RE);
    if (!match) return null;

    return {
        major: Number(match[1]),
        minor: Number(match[2]),
        patch: Number(match[3]),
        prerelease: match[4] ? match[4].split(".").filter(Boolean) : [],
        build: match[5] ? match[5].split(".").filter(Boolean) : [],
        raw: String(input).trim(),
    };
}

function comparePrereleaseIdentifier(a: string, b: string): number {
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);

    if (aNumeric && bNumeric) return Number(a) - Number(b);
    if (aNumeric) return -1;
    if (bNumeric) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Compare two versions using semver precedence.
 * Returns a negative number when `a < b`, zero when equal and a positive
 * number when `a > b`.
 */
export function compareVersions(a: string, b: string): number {
    const left = parseVersion(a);
    const right = parseVersion(b);

    if (!left || !right) {
        throw new Error(`Cannot compare invalid versions: "${a}" and "${b}"`);
    }

    for (const key of ["major", "minor", "patch"] as const) {
        if (left[key] !== right[key]) return left[key] - right[key];
    }

    // A stable version always has precedence over a pre-release of the same
    // major.minor.patch tuple.
    if (!left.prerelease.length && !right.prerelease.length) return 0;
    if (!left.prerelease.length) return 1;
    if (!right.prerelease.length) return -1;

    const length = Math.max(left.prerelease.length, right.prerelease.length);
    for (let index = 0; index < length; index += 1) {
        const leftIdentifier = left.prerelease[index];
        const rightIdentifier = right.prerelease[index];

        if (leftIdentifier === undefined) return -1;
        if (rightIdentifier === undefined) return 1;

        const comparison = comparePrereleaseIdentifier(leftIdentifier, rightIdentifier);
        if (comparison !== 0) return comparison;
    }

    return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
    try {
        return compareVersions(candidate, current) > 0;
    } catch {
        return false;
    }
}

/** Pre-release label (`alpha`, `beta`, `rc`, ...) or `null` for a stable version. */
export function prereleaseLabel(version: string): string | null {
    return parseVersion(version)?.prerelease[0]?.toLowerCase() ?? null;
}

/**
 * Release channel inferred from a version string.
 * Unknown pre-release labels are treated as beta (pre-stable) rather than
 * stable, so they are never offered to a stable project.
 */
export function channelFromVersion(version: string): ReleaseChannel {
    const label = prereleaseLabel(version);
    if (!label) return "stable";
    if (label.startsWith("alpha")) return "alpha";
    return "beta";
}

/** Release channel inferred from a branch name. */
export function channelFromBranch(branch: string | null | undefined): ReleaseChannel {
    const value = (branch ?? "").trim().toLowerCase();
    if (value === "alpha" || value.startsWith("alpha-") || value.startsWith("alpha/")) return "alpha";
    if (value === "beta" || value.startsWith("beta-") || value.startsWith("beta/")) return "beta";
    return "stable";
}

/** Normalize user-facing channel names. */
export function normalizeChannel(value: string | null | undefined): ReleaseChannel | null {
    const normalized = (value ?? "").trim().toLowerCase();
    if (!normalized) return null;
    if (["main", "master", "release", "releases", "stable", "latest", "prod", "production"].includes(normalized)) {
        return "stable";
    }
    if (["alpha", "canary", "nightly"].includes(normalized)) return "alpha";
    if (["beta", "rc", "candidate", "preview", "next"].includes(normalized)) return "beta";
    return null;
}

/** Whether a version belongs to the requested release channel. */
export function matchesChannel(version: string, channel: ReleaseChannel): boolean {
    const parsed = parseVersion(version);
    if (!parsed) return false;

    if (channel === "stable") return parsed.prerelease.length === 0;

    const label = parsed.prerelease[0]?.toLowerCase() ?? "";
    if (channel === "alpha") return label.startsWith("alpha");
    return label.startsWith("beta") || label === "rc" || label.startsWith("rc.");
}

/** Compare two versions and expose the kind of update. */
export function updateKind(from: string, to: string): "none" | "patch" | "minor" | "major" | "prerelease" {
    const left = parseVersion(from);
    const right = parseVersion(to);
    if (!left || !right) return "none";
    if (compareVersions(from, to) >= 0) return "none";
    if (left.major !== right.major) return right.major > left.major ? "major" : "none";
    if (left.minor !== right.minor) return right.minor > left.minor ? "minor" : "none";
    if (left.patch !== right.patch) return right.patch > left.patch ? "patch" : "none";
    return "prerelease";
}

/** Release notes often carry the conventional-changelog breaking section. */
export function releaseNotesHaveBreakingChanges(body: string | null | undefined): boolean {
    if (!body) return false;
    return /^#{1,6}\s+Breaking Changes\b/im.test(body)
        || /\bBREAKING[ -]CHANGE\b/i.test(body)
        || /^###\s+💥/m.test(body);
}

/**
 * A pragmatic compatibility hint shown before an update. Major bumps are
 * always suspicious, and 0.x minor bumps may break too. Explicit breaking
 * sections in the GitHub release notes are also surfaced.
 */
export function isPotentiallyBreakingUpdate(from: string, to: string, body?: string | null): boolean {
    const left = parseVersion(from);
    const right = parseVersion(to);
    if (!left || !right) return false;
    if (right.major > left.major) return true;
    if (left.major === 0 && right.minor > left.minor) return true;
    return releaseNotesHaveBreakingChanges(body);
}

/**
 * Central runtime capability detection (spec 012).
 *
 * This module is intentionally dependency-free and cheap to import: it never
 * touches the filesystem, never spawns a process and never loads an adapter.
 * All checks are lazy `typeof` guards against the current global object.
 */

export type RuntimeName = "bun" | "node" | "deno" | "unknown";

export interface RuntimeToolCapabilities {
    /** `bun check` integrated type checker (Bun >= 1.5). */
    check: boolean;
    /** `bun lint` integrated linter (Bun >= 1.5). */
    lint: boolean;
    /** `bun fmt` integrated formatter (Bun >= 1.5). */
    fmt: boolean;
    /** `bun compile` / AOT compiler (Bun >= 1.5). */
    compile: boolean;
    /** `bun test` advanced flags (JUnit, isolate, AOT). */
    test: boolean;
    /** `bun build` bundler. */
    bundle: boolean;
}

export interface RuntimeApiCapabilities {
    /** HTTP/2 in `Bun.serve()` with TLS. */
    http2: boolean;
    /** `Bun.FetchSession` (proxy/TLS/keep-alive session). */
    fetchSession: boolean;
    /** `Bun.Archive` (tar/gzip archive API). */
    archive: boolean;
    /** `Bun.SQL` native SQL client. */
    sql: boolean;
    /** `Bun.redis` / `Bun.RedisClient`. */
    redis: boolean;
    /** `Bun.diff` structured diff helpers. */
    diff: boolean;
    /** `Promise.allKeyed` / `Promise.allSettledKeyed`. */
    allKeyed: boolean;
    /** `import.meta.glob` (transformed by the Bun bundler). */
    importMetaGlob: boolean;
    /** `Bun.ModuleGraph` experimental module graph. */
    moduleGraph: boolean;
    /** `Bun.Glob` pattern matching (extglob, brace ranges). */
    glob: boolean;
    /** `Bun.write(path, Response | ReadableStream)` streaming writes. */
    streamingWrite: boolean;
    /** `Bun.serve()` server options validation. */
    reusePort: boolean;
    /** `CompressionStream` with configurable gzip level. */
    compressionStream: boolean;
    /** `Bun.cron` file-based cron. */
    cron: boolean;
    /** `Bun.Image` image pipeline. */
    image: boolean;
    /** S3 client. */
    s3: boolean;
    /** Happy Eyeballs and Unix sockets in `fetch`. */
    fetchUnixSockets: boolean;
    /** `Bun.serve()` HTTP/2 supports WebSockets. */
    http2WebSockets: boolean;
    /** Built-in TLS CA options (`ca: []`, requestCert). */
    tls: boolean;
}

export interface RuntimeCapabilities {
    /** Runtime name. */
    name: RuntimeName;
    /** Alias for `name`. */
    runtime: RuntimeName;
    /** Runtime version string. */
    version: string;
    /** Bun version when running on Bun, otherwise undefined. */
    bunVersion?: string;
    /** True when the runtime is Bun. */
    isBun: boolean;
    /** True when the runtime is Node.js. */
    isNode: boolean;
    /** True when the runtime is Deno. */
    isDeno: boolean;
    /** True when the runtime is Bun and its version is >= 1.5. */
    bun15: boolean;
    /** True when the runtime is Bun and its version is >= 1.5. */
    supported: boolean;
    /** False for Bun < 1.5 (non-blocking, diagnostics only). */
    recommended: boolean;
    /** Integrated Bun tool capabilities. */
    tools: RuntimeToolCapabilities;
    /** Runtime API capabilities. */
    apis: RuntimeApiCapabilities;
    /** Flat aliases for the API capabilities. */
    http2: boolean;
    fetchSession: boolean;
    archive: boolean;
    sql: boolean;
    redis: boolean;
    diff: boolean;
    allKeyed: boolean;
    importMetaGlob: boolean;
    moduleGraph: boolean;
    glob: boolean;
    streamingWrite: boolean;
    /** Known limitations for the detected runtime. */
    limitations: string[];
}

export interface RuntimeVersionRef {
    version?: string;
}

/** Parse `major.minor.patch-prerelease` into comparable numbers. */
export function parseVersion(version: string | undefined | null): [number, number, number] {
    if (!version) return [0, 0, 0];
    const match = String(version)
        .trim()
        .match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (!match) return [0, 0, 0];
    return [Number(match[1] ?? 0), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

/** Returns true when `version` >= `minimum`. */
export function versionAtLeast(version: string | undefined | null, minimum: string): boolean {
    const left = parseVersion(version);
    const right = parseVersion(minimum);
    for (let index = 0; index < 3; index++) {
        if (left[index] > right[index]) return true;
        if (left[index] < right[index]) return false;
    }
    return true;
}

function detectRuntimeName(): RuntimeName {
    const global = globalThis as any;
    if (typeof global.Bun !== "undefined" || typeof (process as any)?.versions?.bun === "string") return "bun";
    if (typeof global.Deno !== "undefined") return "deno";
    if (typeof process !== "undefined" && process.versions?.node) return "node";
    return "unknown";
}

function runtimeVersion(name: RuntimeName): string {
    const versions = (typeof process !== "undefined" ? (process.versions as any) : {}) ?? {};
    if (name === "bun") return String(versions.bun ?? "unknown");
    if (name === "deno") return String((globalThis as any).Deno?.version?.deno ?? versions.deno ?? "unknown");
    if (name === "node") return String(versions.node ?? "unknown");
    return "unknown";
}

/**
 * Detect the capabilities of the current runtime. Safe to call at any time and
 * cheap enough for diagnostics and one-time server setup.
 */
export function detectRuntimeCapabilities(ref?: RuntimeVersionRef): RuntimeCapabilities {
    const name = ref?.version && (globalThis as any).Bun ? "bun" : detectRuntimeName();
    const version = ref?.version ?? runtimeVersion(name);
    const isBun = name === "bun";
    const isDeno = name === "deno";
    const isNode = name === "node";
    const bunVersion = isBun ? version : undefined;
    const bun15 = isBun && versionAtLeast(version, "1.5.0");
    const global = globalThis as any;
    const bun = isBun ? global.Bun : undefined;

    const hasBunApi = (key: string): boolean => Boolean(bun && bun[key] !== undefined);
    const hasBunObject = (key: string, child?: string): boolean => {
        if (!bun || bun[key] === undefined) return false;
        return child ? bun[key][child] !== undefined : true;
    };

    const tools: RuntimeToolCapabilities = {
        check: bun15,
        lint: bun15,
        fmt: bun15,
        compile: bun15,
        test: isBun && versionAtLeast(version, "1.5.0"),
        bundle: isBun,
    };

    const apis: RuntimeApiCapabilities = {
        http2: bun15,
        fetchSession: hasBunApi("FetchSession"),
        archive: hasBunApi("Archive"),
        sql: hasBunApi("SQL"),
        redis: hasBunApi("redis") || hasBunApi("RedisClient"),
        diff: hasBunApi("diff"),
        allKeyed: typeof (Promise as any).allKeyed === "function",
        importMetaGlob: isBun,
        moduleGraph: hasBunApi("ModuleGraph"),
        glob: hasBunApi("Glob"),
        streamingWrite: hasBunApi("write"),
        reusePort: bun15,
        compressionStream: typeof (globalThis as any).CompressionStream === "function",
        cron: hasBunApi("cron"),
        image: hasBunApi("Image"),
        s3: hasBunObject("S3") || hasBunApi("S3Client"),
        fetchUnixSockets: isBun && versionAtLeast(version, "1.5.0"),
        http2WebSockets: false,
        tls: isBun,
    };

    const limitations: string[] = [];
    if (isBun) {
        if (!bun15) {
            limitations.push(
                `Bun ${version} is older than 1.5: integrated tooling (check/lint/fmt), ` +
                    "HTTP/2, AOT compilation and FetchSession/Archive/diff require Bun >= 1.5.",
            );
        }
        limitations.push("HTTP/2 on Bun 1.5 does not support WebSockets, server push or trailers.");
    } else if (isNode) {
        limitations.push(
            "Bun-only capabilities are unavailable on Node.js: HTTP/2 Bun.server options, " +
                "integrated tooling, AOT, FetchSession and Archive fall back or report an explicit diagnostic.",
        );
    } else if (isDeno) {
        limitations.push(
            "Bun-only capabilities are unavailable on Deno: HTTP/2 Bun.server options, " +
                "integrated tooling, AOT, FetchSession and Archive fall back or report an explicit diagnostic.",
        );
    }

    return {
        name,
        runtime: name,
        version,
        ...(bunVersion ? { bunVersion } : {}),
        isBun,
        isNode,
        isDeno,
        bun15,
        supported: !isBun || bun15,
        recommended: !isBun || bun15,
        tools,
        apis,
        http2: apis.http2,
        fetchSession: apis.fetchSession,
        archive: apis.archive,
        sql: apis.sql,
        redis: apis.redis,
        diff: apis.diff,
        allKeyed: apis.allKeyed,
        importMetaGlob: apis.importMetaGlob,
        moduleGraph: apis.moduleGraph,
        glob: apis.glob,
        streamingWrite: apis.streamingWrite,
        limitations,
    };
}

export interface RuntimeCapabilityDiagnostic {
    code: string;
    severity: "error" | "warning" | "info";
    message: string;
    action: string;
    docsPath: string;
    version?: string;
    capability?: string;
}

/** Stable, actionable diagnostics for the current (or provided) runtime. */
export function runtimeCapabilityDiagnostics(
    capabilities: RuntimeCapabilities = detectRuntimeCapabilities(),
): RuntimeCapabilityDiagnostic[] {
    const diagnostics: RuntimeCapabilityDiagnostic[] = [];
    if (capabilities.isBun && !capabilities.bun15) {
        diagnostics.push({
            code: "BUN_VERSION",
            severity: "warning",
            message: `Bun ${capabilities.version} is older than the recommended Bun 1.5`,
            action: "Upgrade Bun to >= 1.5 to benefit from integrated tooling, HTTP/2, AOT and security fixes.",
            docsPath: "user-guide/bun-1.5.md",
            version: capabilities.version,
            capability: "runtime",
        });
    }
    if (!capabilities.isBun) {
        diagnostics.push({
            code: "BUN_RECOMMENDED",
            severity: "info",
            message: `${capabilities.name} detected; Bun >= 1.5 is recommended for exposed servers`,
            action: "Run on Bun >= 1.5 or keep using the documented Node.js/Deno fallbacks.",
            docsPath: "user-guide/bun-1.5.md",
            version: capabilities.version,
            capability: "runtime",
        });
    }
    return diagnostics;
}

/** Convenience alias used by diagnostics. */
export const getRuntimeCapabilities = detectRuntimeCapabilities;

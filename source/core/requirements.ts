/**
 * Runtime requirements and prerequisite diagnostics (spec 012 FR-009,
 * FR-010, FR-014, FR-039, T010, T129).
 *
 * Bun >= 1.5 is recommended and required for the Bun 1.5 capabilities
 * (integrated tooling, HTTP/2, AOT, FetchSession, Archive, diff). Older Bun
 * releases stay usable for compatible features with a non-blocking warning.
 */
import {
    detectRuntimeCapabilities,
    runtimeCapabilityDiagnostics,
    versionAtLeast,
    type RuntimeCapabilities,
    type RuntimeCapabilityDiagnostic,
} from "../framework/runtime/capabilities.ts";

export const MINIMUM_BUN_VERSION = "1.5.0";
export const RECOMMENDED_BUN_VERSION = MINIMUM_BUN_VERSION;

export type RuntimeFeature =
    | "bun15"
    | "tools"
    | "check"
    | "lint"
    | "fmt"
    | "test"
    | "http2"
    | "aot"
    | "compile"
    | "compressionStream"
    | "fetchSession"
    | "archive"
    | "diff"
    | "allKeyed"
    | "glob"
    | "moduleGraph"
    | "streamingWrite"
    | "tls";

export interface RuntimeRequirementOptions {
    /** Features that are required for the current operation. */
    requires?: RuntimeFeature[];
    /** Bun version required when `requires` includes Bun-only features. */
    minimumBun?: string;
    /** Current runtime override, mainly for diagnostics/tests. */
    capabilities?: RuntimeCapabilities;
}

export interface RuntimeRequirementIssue {
    code: string;
    severity: "error" | "warning" | "info";
    feature?: RuntimeFeature;
    message: string;
    hint: string;
    docsPath: string;
}

export interface RuntimeRequirementReport {
    ok: boolean;
    runtime: string;
    version: string;
    minimumBun: string;
    issues: RuntimeRequirementIssue[];
    diagnostics: RuntimeCapabilityDiagnostic[];
    capabilities: RuntimeCapabilities;
}

function featureAvailable(capabilities: RuntimeCapabilities, feature: RuntimeFeature): boolean {
    switch (feature) {
        case "bun15":
            return capabilities.bun15 || !capabilities.isBun;
        case "tools":
            return capabilities.tools.check && capabilities.tools.lint && capabilities.tools.fmt;
        case "check":
            return capabilities.tools.check;
        case "lint":
            return capabilities.tools.lint;
        case "fmt":
            return capabilities.tools.fmt;
        case "test":
            return capabilities.tools.test;
        case "aot":
        case "compile":
            return capabilities.tools.compile;
        case "http2":
            return capabilities.http2;
        case "compressionStream":
            return capabilities.apis.compressionStream;
        case "fetchSession":
            return capabilities.fetchSession;
        case "archive":
            return capabilities.archive;
        case "diff":
            return capabilities.diff;
        case "allKeyed":
            return capabilities.allKeyed;
        case "glob":
            return capabilities.glob;
        case "moduleGraph":
            return capabilities.moduleGraph;
        case "streamingWrite":
            return capabilities.streamingWrite;
        case "tls":
            return capabilities.apis.tls;
        default:
            return false;
    }
}

const FEATURE_HINTS: Record<RuntimeFeature, { message: string; hint: string; docsPath: string }> = {
    bun15: {
        message: "Bun >= 1.5 is recommended for exposed servers and Bun 1.5 features.",
        hint: "Upgrade Bun with `bun upgrade` (>= 1.5.0).",
        docsPath: "user-guide/bun-1.5.md",
    },
    tools: {
        message: "Integrated Bun tooling (check, lint, fmt) requires Bun >= 1.5.",
        hint: "Upgrade Bun or use the project's TypeScript/ESLint/Prettier fallback.",
        docsPath: "user-guide/bun-1.5.md",
    },
    check: {
        message: "`bun check` requires Bun >= 1.5; the tsc fallback is used on other runtimes.",
        hint: "Install TypeScript or upgrade Bun to >= 1.5.",
        docsPath: "user-guide/bun-1.5.md",
    },
    lint: {
        message: "`bun lint` requires Bun >= 1.5.",
        hint: "Upgrade Bun to >= 1.5 or run ESLint/oxlint.",
        docsPath: "user-guide/bun-1.5.md",
    },
    fmt: {
        message: "`bun fmt` requires Bun >= 1.5.",
        hint: "Upgrade Bun to >= 1.5 or run Prettier.",
        docsPath: "user-guide/bun-1.5.md",
    },
    test: {
        message: "Advanced `bun test` features require Bun >= 1.5.",
        hint: "Upgrade Bun to >= 1.5.",
        docsPath: "user-guide/bun-1.5.md",
    },
    http2: {
        message: "HTTP/2 (`http2: true`) requires Bun >= 1.5 and TLS.",
        hint: "Enable https with a certificate and run with Bun >= 1.5.",
        docsPath: "user-guide/https.md",
    },
    aot: {
        message: "AOT compilation (`raiton build --compile`) requires Bun >= 1.5.",
        hint: "Upgrade Bun to >= 1.5 and run `raiton check --aot` before building.",
        docsPath: "user-guide/build.md",
    },
    compile: {
        message: "Standalone executables require `bun build --compile` on Bun >= 1.5.",
        hint: "Upgrade Bun to >= 1.5.",
        docsPath: "user-guide/build.md",
    },
    compressionStream: {
        message: "Response compression requires CompressionStream in the runtime.",
        hint: "Run on Bun >= 1.5, Node.js 18+ or Deno 1.30+.",
        docsPath: "user-guide/bun-1.5.md",
    },
    fetchSession: {
        message: "HTTP sessions with proxy/TLS/Unix sockets require Bun.FetchSession (Bun >= 1.5).",
        hint: "Run on Bun >= 1.5 or remove custom http.session proxy/TLS options.",
        docsPath: "user-guide/bun-1.5.md",
    },
    archive: {
        message: "Archive creation/extraction requires Bun.Archive (Bun >= 1.5) for tar archives.",
        hint: "Run the build with Bun >= 1.5 or use ZIP archives.",
        docsPath: "user-guide/build.md",
    },
    diff: {
        message: "Structured diffs use Bun.diff when available and fall back on Node.js/Deno.",
        hint: "No action required; the portable fallback is used.",
        docsPath: "user-guide/bun-1.5.md",
    },
    allKeyed: {
        message: "Promise.allKeyed is used when available and falls back on Node.js/Deno.",
        hint: "No action required; the portable fallback is used.",
        docsPath: "user-guide/bun-1.5.md",
    },
    glob: {
        message: "Bun.Glob extglob/brace ranges require Bun >= 1.5 for full pattern support.",
        hint: "Run on Bun >= 1.5 or use supported glob patterns.",
        docsPath: "user-guide/bun-1.5.md",
    },
    moduleGraph: {
        message: "Bun.ModuleGraph is experimental and not a security sandbox.",
        hint: "Use it only in isolated POCs/tests; never as an isolation boundary.",
        docsPath: "user-guide/bun-1.5.md",
    },
    streamingWrite: {
        message:
            "Streaming Bun.write(path, Response|stream) requires Bun >= 1.5; a portable pipeline is used elsewhere.",
        hint: "No action required; Node.js/Deno use a streaming fallback.",
        docsPath: "user-guide/bun-1.5.md",
    },
    tls: {
        message: "Bun TLS options (ca: [], requestCert) require Bun >= 1.5 for HTTP/2.",
        hint: "Run on Bun >= 1.5.",
        docsPath: "user-guide/https.md",
    },
};

/** Evaluate configuration/runtime prerequisites without throwing. */
export function checkRuntimeRequirements(options: RuntimeRequirementOptions = {}): RuntimeRequirementReport {
    const capabilities = options.capabilities ?? detectRuntimeCapabilities();
    const minimumBun = options.minimumBun ?? RECOMMENDED_BUN_VERSION;
    const issues: RuntimeRequirementIssue[] = [];
    const diagnostics = runtimeCapabilityDiagnostics(capabilities);

    if (capabilities.isBun && !versionAtLeast(capabilities.version, minimumBun)) {
        issues.push({
            code: "BUN_VERSION",
            severity: "warning",
            message: `Bun ${capabilities.version} is older than ${minimumBun}.`,
            hint: `Upgrade Bun with \`bun upgrade\` (>= ${minimumBun}).`,
            docsPath: "user-guide/bun-1.5.md",
        });
    }

    for (const feature of options.requires ?? []) {
        if (feature === "diff" || feature === "allKeyed" || feature === "streamingWrite") {
            // These helpers have full portable fallbacks and never block.
            continue;
        }
        if (featureAvailable(capabilities, feature)) continue;
        const hint = FEATURE_HINTS[feature];
        issues.push({
            code:
                feature === "http2"
                    ? "HTTP2_UNSUPPORTED_RUNTIME"
                    : feature === "aot" || feature === "compile"
                      ? "AOT_UNSUPPORTED_RUNTIME"
                      : feature === "fetchSession"
                        ? "HTTP_SESSION_UNSUPPORTED_RUNTIME"
                        : feature === "archive"
                          ? "BUN_ARCHIVE_UNSUPPORTED_RUNTIME"
                          : `BUN_FEATURE_UNSUPPORTED`,
            severity: "error",
            feature,
            message: hint.message,
            hint: hint.hint,
            docsPath: hint.docsPath,
        });
    }

    return {
        ok: !issues.some((issue) => issue.severity === "error"),
        runtime: capabilities.name,
        version: capabilities.version,
        minimumBun,
        issues,
        diagnostics,
        capabilities,
    };
}

/** Throw an actionable error when a required feature is unavailable. */
export function assertRuntimeRequirement(
    feature: RuntimeFeature,
    options: RuntimeRequirementOptions = {},
): RuntimeCapabilities {
    const report = checkRuntimeRequirements({ ...options, requires: [feature] });
    const failure =
        report.issues.find((issue) => issue.severity === "error" && issue.feature === feature) ??
        report.issues.find((issue) => issue.severity === "error");
    if (failure) {
        const error = new Error(`${failure.message} ${failure.hint}`) as any;
        error.code = failure.code;
        error.feature = feature;
        error.hint = failure.hint;
        throw error;
    }
    return report.capabilities;
}

/** True when the current runtime satisfies the Bun >= 1.5 recommendation. */
export function supportsBun15(capabilities: RuntimeCapabilities = detectRuntimeCapabilities()): boolean {
    return !capabilities.isBun || capabilities.bun15;
}

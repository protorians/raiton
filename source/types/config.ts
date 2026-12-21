import type { ArtifactsConfigInterface } from "./artifact.ts";
import type { HttpsConfigInput } from "../framework/utilities/https.util.ts";
import type { EventsConfigInterface } from "./events.ts";
import type { OrmType } from "./orm.ts";
import type { AuthConfigInterface } from "./auth.ts";
import type { GraphQLConfigInterface } from "./graphql.ts";
import type { QueuesConfigInterface } from "./queues.ts";
import type { CqrsConfigInterface } from "./cqrs.ts";
import type { ModuleConfig } from "./module.ts";
import type { AiUsageStore } from "./ai.ts";
import type { PqcConfig } from "./pqc.ts";

export type ObservabilityMode = "off" | "metrics" | "traces" | "all";

export interface ObservabilityConfigInterface {
    /** Defaults to `off`: no metrics, no traces, no exporter. */
    mode?: ObservabilityMode;
    /** Prometheus exposition path. @default '/metrics' */
    metricsPath?: string;
    /** OTLP HTTP endpoint used when traces are enabled. */
    otelEndpoint?: string;
    /** Header carrying the correlation id. @default 'x-request-id' */
    requestIdHeader?: string;
    /** Service name attached to traces. */
    serviceName?: string;
}

export interface ValidationConfigInterface {
    /**
     * Output validation. `auto` enables it in development and disables it in
     * production. A boolean forces the value.
     * @default 'auto'
     */
    responses?: boolean | "auto";
}

export interface ShutdownConfigInterface {
    /** Maximum time spent draining in-flight requests. @default 10000 */
    timeoutMs?: number;
}

export interface DevPageConfigInterface {
    /** Mount the development page. Defaults to the HMR/dev mode. */
    enabled?: boolean;
    /** Page route. @default '/__dev' */
    path?: string;
}

export interface McpConfigInterface {
    /** Expose destructive tools. Defaults to false. */
    exposeDestructive?: boolean;
    /** Per-tool calls per minute. 0 disables the limiter. */
    rateLimitPerMinute?: number;
}

export type DebugCaptureMode = "off" | "metadata" | "full";

export interface DebugJournalConfigInterface {
    /** Capture requests in the bounded in-memory journal. */
    enabled?: boolean;
    /** Maximum number of retained entries. @default 1000 */
    capacity?: number;
    /** Maximum serialized body size, in bytes. @default 65536 */
    maxBodyBytes?: number;
    /** `off`, `metadata` (ids and scalars) or `full` (redacted bodies). */
    capture?: DebugCaptureMode;
    /** Entries older than this are evicted. @default 900000 */
    ttlMs?: number;
    /** Sampling rate between 0 and 1. @default 1 */
    sampleRate?: number;
    /** Additional sensitive keys, merged with the built-in list. */
    redact?: string[];
}

export interface DebugHttpConfigInterface {
    /** Mount the HTTP debug surface. */
    enabled?: boolean;
    /** Base path of the HTTP debug surface. @default '/__raiton' */
    basePath?: string;
    /** Only answer requests originating from the loopback interface. @default true */
    loopbackOnly?: boolean;
    /** Environment variable holding the debug token. @default 'RAITON_DEBUG_TOKEN' */
    tokenEnv?: string;
}

export interface DebugMcpConfigInterface {
    /** Mount the debug MCP server. */
    enabled?: boolean;
    /** MCP endpoint in application mode. @default '/__raiton/mcp' */
    path?: string;
}

export interface DebugReplayConfigInterface {
    /** Allow replaying non-idempotent methods without an explicit flag. */
    allowUnsafeMethods?: boolean;
}

export interface DebugConfigInterface {
    /**
     * Enable every debug surface. Defaults to `true` in development and
     * `false` otherwise; an explicit value always wins.
     */
    enabled?: boolean;
    journal?: DebugJournalConfigInterface;
    http?: DebugHttpConfigInterface;
    mcp?: DebugMcpConfigInterface;
    replay?: DebugReplayConfigInterface;
}

export interface OrmConfigInterface {
    /** ORM selected for the project. */
    type?: OrmType;
    /**
     * Relative directory containing the generated integration kit.
     * @default 'source/database'
     */
    directory?: string;
    /** Container token resolving the provider. Defaults to the ORM name. */
    token?: string;
    /** Environment variable holding the connection string. @default 'DATABASE_URL' */
    connectionStringEnv?: string;
}

export interface ModulesConfigInterface {
    /** Install module artifacts discovered by the scan and the bridge. */
    enabled?: boolean;
    /** Optional allowlist of module names. */
    install?: string[];
    /** Per-module configuration, keyed by module name. */
    modules?: Record<string, ModuleConfig | boolean>;
    /** Fail startup when a required module cannot be installed. */
    strict?: boolean;
}

export interface AiProviderConfigInterface {
    /** Provider implementation name understood by the installed provider module. */
    type?: string;
    /** Environment variable holding the API key. */
    apiKeyEnv?: string;
    /** Base URL for self-hosted or compatible providers. */
    baseUrl?: string;
    /** Default model for this provider. */
    model?: string;
    /** Provider-specific options. */
    options?: Record<string, unknown>;
}

export interface AiConfigInterface {
    enabled?: boolean;
    /** Default provider name. */
    provider?: string;
    /** Default model. */
    model?: string;
    providers?: Record<string, AiProviderConfigInterface>;
    defaults?: {
        temperature?: number;
        maxTokens?: number;
        timeoutMs?: number;
    };
    usage?: {
        enabled?: boolean;
        currency?: string;
    };
    /** Optional custom usage store. */
    store?: AiUsageStore;
}

export interface AgentsConfigInterface {
    enabled?: boolean;
    maxSteps?: number;
    timeoutMs?: number;
    defaultProvider?: string;
    defaultModel?: string;
    expose?: {
        http?: boolean;
        mcp?: boolean;
    };
}

export interface VaultConfigInterface {
    enabled?: boolean;
    provider?: string;
    masterKeyEnv?: string;
    defaultKeyId?: string;
    rotationDays?: number;
    keyPrefix?: string;
}

export interface KitsConfigInterface {
    enabled?: boolean;
    install?: string[];
    kits?: Record<string, { enabled?: boolean; capabilities?: string[] | Record<string, boolean> }>;
}

export type CompressionEncoding = "br" | "gzip" | "deflate";

export interface CompressionConfigInterface {
    /** Enable HTTP response compression. Disabled by default. @default false */
    enabled?: boolean;
    /** Minimum response size in bytes before compressing. @default 1024 */
    threshold?: number;
    /** Encodings accepted during negotiation, in preference order. @default ["br", "gzip"] */
    encodings?: CompressionEncoding[];
    /** Compression level (Bun `CompressionStream` level). */
    level?: number;
    /** Responses below this size are never compressed (alias of threshold). */
    minBytes?: number;
}

export type BuildBackend = "esbuild" | "bun";
export type BuildSourcemap = "none" | "inline" | "external" | "linked";

export interface BuildConfigInterface {
    /** Bundler backend. `esbuild` remains the default fallback. @default "esbuild" */
    backend?: BuildBackend;
    /** Build an AOT executable (`bun build --compile --aot`). @default false */
    aot?: boolean;
    /** Remove unused runtime APIs from a compiled executable. @default false */
    trim?: boolean;
    /** Output file or directory. */
    outfile?: string;
    outdir?: string;
    /** Assets embedded in a compiled executable. */
    assets?: string[];
    /** Sourcemap mode for the Bun backend / AOT build. */
    sourcemap?: BuildSourcemap;
    /** Obfuscate function names in an AOT executable. @default false */
    obfuscate?: boolean;
    /** Allow dynamic code loading from disk in an AOT executable. @default false */
    allowCodeFromDisk?: boolean;
    /** Explain AOT slow paths (`true` or `"trim"`). */
    explain?: boolean | "trim" | "json" | "guards" | "allocations";
    /** Produce a program without the Bun runtime (`bun --aot-program-file`). @default false */
    noCompileRuntime?: boolean;
    /** Order files for `--aot-order`. */
    aotOrder?: string[];
    /** Explicitly build in development mode. */
    development?: boolean;
    /** Autoload bunfig.toml in compiled executable. @default false */
    autoloadBunfig?: boolean;
    /** Autoload `.env` in compiled executable. @default false */
    autoloadDotenv?: boolean;
    /** Block eval/new Function in the compiled executable. */
    disallowCodeGeneration?: boolean | "strict";
    /** Emit declaration files from the Bun backend. @default false */
    dts?: boolean;
    /** Build a publishable library (JS + types). @default false */
    library?: boolean;
    /** Additional Bun loaders keyed by extension, e.g. `{".txt": "text"}`. */
    loaders?: Record<string, string>;
    /** CSS target passed to `Bun.build()`. */
    cssTarget?: string;
    /** Preserve function/class names when minifying. */
    keepNames?: boolean;
    /** Drop function calls or labels. */
    drop?: string[];
    /** Legal comments mode. */
    legalComments?: "none" | "inline" | "eof" | "linked" | "external";
    /** JSX runtime. */
    jsxRuntime?: "automatic" | "classic" | "preserve";
    /** JSX factory. */
    jsxFactory?: string;
    /** JSX fragment factory. */
    jsxFragment?: string;
    /** JSX import source. */
    jsxImportSource?: string;
    /** Line limit passed to `Bun.build()`. */
    lineLimit?: number;
    /** Raw tsconfig JSON passed to `Bun.build()`. */
    tsconfigRaw?: string | Record<string, any>;
    /** Preserve symlinks during resolution. */
    preserveSymlinks?: boolean;
    /** Use absolute paths in build diagnostics. */
    absPaths?: boolean;
    /** Follow input sourcemaps. */
    inputSourcemaps?: boolean;
    /** Glob entry points for the Bun backend. */
    entrypoints?: string[];
    /** External module patterns. */
    external?: string[];
    /** Define replacements passed to the bundler. */
    define?: Record<string, string>;
    /** Minify output (Bun backend). */
    minify?: boolean | { syntax?: boolean; whitespace?: boolean; identifiers?: boolean };
    /** Enable code splitting (Bun backend). */
    splitting?: boolean;
    /** Target runtime for the Bun backend. @default "bun" */
    target?: "bun" | "node";
    /** Additional entry points. */
    entries?: string[];
    /** Bundle a ZIP/tar archive (`--archive`). */
    archive?: "zip" | "tar" | "tar.gz" | false;
    /** Archive output path. */
    archiveOutfile?: string;
    /** Obfuscation/sourcemap output. */
    keepSourcemap?: boolean;
    /** Allow overwriting input files when bundling. */
    allowOverwrite?: boolean;
    /** Typecheck preflight before build. @default true when tsconfig exists */
    check?: boolean;
    /** Incremental typecheck. @default false */
    incrementalCheck?: boolean;
    /** Only report errors of named files (`bun check --no-follow-imports`). */
    noFollowImports?: boolean;
}

export interface HttpProxyConfigInterface {
    /** Proxy URL. `false` forces a direct connection. */
    url?: string | false;
    /** Extra headers sent to the proxy. */
    headers?: Record<string, string>;
    /** Respect NO_PROXY for this proxy. @default true */
    respectNoProxy?: boolean;
}

export interface HttpTlsConfigInterface {
    /** Custom CA certificate(s). */
    ca?: string | string[];
    /** Client certificate. */
    cert?: string;
    /** Client private key. */
    key?: string;
    /** Reject unauthorized certificates. */
    rejectUnauthorized?: boolean;
    /** Request a client certificate (server side / mtls). */
    requestCert?: boolean;
    /** Passphrase for the private key. */
    passphrase?: string;
    /** Disable certificate validation (testing only). */
    dangerAcceptInvalidCerts?: boolean;
}

export interface HttpKeepAliveConfigInterface {
    /** Enable keep-alive. @default true */
    enabled?: boolean;
    /** Idle timeout in seconds. @default 30 */
    idleTimeout?: number;
    /** Maximum idle sockets per session. @default 8 */
    maxIdleSockets?: number;
}

export interface HttpSessionConfigInterface {
    /** Proxy URL, `false` or detailed proxy options. */
    proxy?: string | false | HttpProxyConfigInterface;
    /** TLS options for session connections. */
    tls?: HttpTlsConfigInterface;
    /** Connection reuse policy. */
    keepAlive?: boolean | HttpKeepAliveConfigInterface;
    /** Unix socket path. */
    unix?: string;
}

export interface HttpConfigInterface {
    /** Outbound HTTP session configuration. */
    session?: HttpSessionConfigInterface;
    /** Allowed hosts for the Bun dev server (`allowedHosts`). */
    allowedHosts?: string[];
}

export interface SecurityConfigInterface {
    /**
     * Block eval/new Function. `false` (default) keeps runtime behaviour,
     * `true` blocks eval/new Function, `"strict"` also blocks every other way
     * to execute code from a string.
     */
    disallowCodeGeneration?: boolean | "strict";
    /** Hostnames accepted by the dev server (Bun `allowedHosts`). */
    allowedHosts?: string[];
}

export interface WebSocketBackpressureConfigInterface {
    /** Enable bounded per-socket queues. @default true */
    enabled?: boolean;
    /** Maximum pending messages per socket before pausing. @default 64 */
    highWaterMark?: number;
    /** Maximum byte budget per socket before pausing. */
    maxBytes?: number;
}

export interface WebSocketConfigInterface {
    backpressure?: boolean | WebSocketBackpressureConfigInterface;
}

export interface ConfigurableInterface {
    rootDir: string;
    version: string;
    artifacts?: ArtifactsConfigInterface;
    port?: number;
    hostname?: string;
    protocole?: "http" | "https";
    pathname?: string;
    prefix?: string;
    develop?: boolean;
    verbose?: boolean;
    https?: HttpsConfigInput;
    /** Enable HTTP/2 on Bun (`Bun.serve({http2: true})`). Requires TLS. */
    http2?: boolean;
    /** Reuse the listening port (`Bun.serve({reusePort: true})`). Explicit opt-in. */
    reusePort?: boolean;
    /** Idle connection timeout in seconds (Bun). */
    idleTimeout?: number;
    /** HTTP response compression (opt-in). */
    compression?: CompressionConfigInterface;
    /** Bundler, AOT and archive options. */
    build?: BuildConfigInterface;
    /** Outbound HTTP session and server HTTP options. */
    http?: HttpConfigInterface;
    /** Security options. */
    security?: SecurityConfigInterface;
    /** WebSocket options (backpressure policy). */
    websocket?: WebSocketConfigInterface;
    observability?: ObservabilityConfigInterface;
    validation?: ValidationConfigInterface;
    shutdown?: ShutdownConfigInterface;
    devPage?: DevPageConfigInterface;
    mcp?: McpConfigInterface;
    /**
     * Persistence layer used by the project. Accepts the ORM name directly
     * (`orm: "prisma"`) or an object with integration options.
     */
    orm?: OrmType | OrmConfigInterface;
    /** Event-driven runtime. Inactive without contract or subscriber. */
    events?: EventsConfigInterface;
    /** Passport-compatible authentication. Disabled by default. */
    auth?: AuthConfigInterface;
    /** GraphQL API. Disabled by default. */
    graphql?: GraphQLConfigInterface;
    /** Bull/BullMQ distributed job queues. Disabled by default. */
    bull?: QueuesConfigInterface;
    /** CQRS command and query buses. Disabled by default. */
    cqrs?: CqrsConfigInterface;
    /** AI-assisted runtime debug surfaces. Opt-in outside development. */
    debug?: DebugConfigInterface;
    /** Capability-based module kernel. */
    modules?: ModulesConfigInterface;
    /** AI gateway (providers, usage, guardrails). */
    ai?: AiConfigInterface;
    /** Agent runtime defaults. */
    agents?: AgentsConfigInterface;
    /** Cryptographic vault and key lifecycle. */
    vault?: VaultConfigInterface;
    /** Opt-in post-quantum envelope encryption and signatures. */
    pqc?: PqcConfig;
    /** Domain kit registry and installation. */
    kits?: KitsConfigInterface;
    /** Documentation generation options. */
    docs?: {
        dir?: string;
        lang?: "fr" | "en";
    };
}

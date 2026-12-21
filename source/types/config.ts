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

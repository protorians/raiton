import path from "node:path";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { ConfigurableInterface, ObservabilityConfigInterface, OrmConfigInterface, OrmType } from "../../types/index.ts";
import { Logger } from "@protorians/logger";
import { Raiton } from "../raiton.ts";
import { ConfigFieldError, ConfigValidationError, validateConfig } from "./schema.ts";

function isConfigValidationError(error: any): error is ConfigValidationError {
    return (
        error instanceof ConfigValidationError ||
        (error?.name === "ConfigValidationError" && Array.isArray(error?.errors))
    );
}

export interface ConfigLoadOptions {
    /** Reload even when a configuration is already cached. */
    force?: boolean;
}

export interface ResolvedOrmConfig {
    /** Configured ORM, or undefined when the project did not choose one. */
    type?: OrmType;
    /** Directory holding the generated integration kit. */
    directory: string;
    /** Container token resolving the provider. */
    token?: string;
    /** Environment variable holding the connection string. */
    connectionStringEnv: string;
}

export class RaitonConfig {
    static readonly current: Map<keyof ConfigurableInterface, ConfigurableInterface[keyof ConfigurableInterface]> =
        new Map();

    /** Field-scoped validation errors from the last load. */
    static errors: ConfigFieldError[] = [];

    /** Source file used by the last successful load. */
    static source: string | null = null;

    /**
     * Documented loading order. TypeScript first so `raiton.config.ts` is the
     * canonical file; JSON remains supported for tooling and generated projects.
     */
    protected static _extensions: string[] = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs", ".json"];

    static get<K extends keyof ConfigurableInterface>(key: K): ConfigurableInterface[K] | undefined {
        return this.current.get(key) as ConfigurableInterface[K];
    }

    static defaultConfig: ConfigurableInterface = {
        rootDir: ".",
        version: "0.0.1",
        observability: { mode: "off" },
        validation: { responses: "auto" },
        shutdown: { timeoutMs: 10_000 },
        mcp: { exposeDestructive: false },
        debug: {},
        modules: { enabled: true, strict: false },
        ai: { enabled: false },
        agents: { enabled: true, maxSteps: 8 },
        vault: { enabled: false, provider: "local", masterKeyEnv: "RAITON_VAULT_MASTER_KEY" },
        pqc: {
            enabled: false,
            provider: "auto",
            defaultScheme: "hybrid-x25519-ml-kem-768",
            defaultSignature: "ml-dsa-65",
            enforceHybrid: false,
            allowLegacyDecrypt: false,
            maxPayloadBytes: 16 * 1024 * 1024,
        },
        kits: { enabled: true },
        http2: false,
        reusePort: false,
        compression: { enabled: false, threshold: 1024, encodings: ["br", "gzip"] },
        artifacts: { mode: "scan", types: [] },
        build: {
            backend: "esbuild",
            aot: false,
            trim: false,
            sourcemap: "external",
            obfuscate: false,
            allowCodeFromDisk: false,
            noCompileRuntime: false,
            autoloadBunfig: false,
            autoloadDotenv: false,
        },
        security: { disallowCodeGeneration: false },
        websocket: { backpressure: { enabled: true, highWaterMark: 64 } },
    };

    /**
     * Apply an already-imported configuration object (used by AOT generated
     * entries where config is bundled statically instead of read from disk).
     */
    static applyLoaded(loaded: Record<string, any>, source: string | null = null): void {
        this.reset();
        const merged: Record<string, any> = { ...this.defaultConfig, ...(loaded ?? {}) };
        for (const [key, base] of Object.entries(this.defaultConfig)) {
            const override = loaded?.[key];
            if (
                override &&
                typeof override === "object" &&
                !Array.isArray(override) &&
                base &&
                typeof base === "object" &&
                !Array.isArray(base)
            ) {
                merged[key] = { ...base, ...override };
            }
        }
        for (const [key, value] of Object.entries(merged)) {
            this.current.set(
                key as keyof ConfigurableInterface,
                value as ConfigurableInterface[keyof ConfigurableInterface],
            );
        }
        this.source = source;
        const validation = validateConfig(merged);
        this.errors = validation.errors;
    }

    static reset(): void {
        this.current.clear();
        this.errors = [];
        this.source = null;
    }

    static toObject(): ConfigurableInterface {
        return Object.fromEntries(this.current.entries()) as unknown as ConfigurableInterface;
    }

    static assertValid(): void {
        if (this.errors.length) throw new ConfigValidationError(this.errors);
    }

    static getObservability(): Required<ObservabilityConfigInterface> {
        const config = this.get("observability") || {};
        const envMode = process.env.RAITON_OBSERVABILITY as ObservabilityConfigInterface["mode"] | undefined;
        const mode = envMode ?? config.mode ?? "off";
        return {
            mode: (["off", "metrics", "traces", "all"].includes(String(mode))
                ? mode
                : "off") as Required<ObservabilityConfigInterface>["mode"],
            metricsPath: process.env.RAITON_METRICS_PATH || config.metricsPath || "/metrics",
            otelEndpoint: process.env.RAITON_OTEL_ENDPOINT || config.otelEndpoint || "",
            requestIdHeader: process.env.RAITON_REQUEST_ID_HEADER || config.requestIdHeader || "x-request-id",
            serviceName: config.serviceName || "raiton",
        };
    }

    static getOrm(): ResolvedOrmConfig {
        const configured = this.get("orm");
        const config: OrmConfigInterface = typeof configured === "string" ? { type: configured } : (configured ?? {});
        const type = config.type;

        return {
            type,
            directory: config.directory || "source/database",
            token: config.token || type,
            connectionStringEnv: config.connectionStringEnv || "DATABASE_URL",
        };
    }

    static getShutdownTimeout(): number {
        const env = process.env.RAITON_SHUTDOWN_TIMEOUT_MS;
        if (env !== undefined && Number.isFinite(Number(env))) return Number(env);
        return this.get("shutdown")?.timeoutMs ?? 10_000;
    }

    static shouldValidateResponses(isDevelopment: boolean): boolean {
        const setting = this.get("validation")?.responses ?? "auto";
        if (setting === "auto") return isDevelopment;
        return setting === true;
    }

    static async sync(
        workdir: string,
        options: ConfigLoadOptions = {},
    ): Promise<Map<keyof ConfigurableInterface, ConfigurableInterface[keyof ConfigurableInterface]>> {
        if (this.current.size && !options.force) return this.current;

        this.reset();

        let loaded: Record<string, any> = {};
        let source: string | null = null;
        let thrownErrors: ConfigFieldError[] | undefined;

        for (const ext of this._extensions) {
            const configPath = path.join(workdir, `${Raiton.identifier}.config${ext}`);
            if (!fs.existsSync(configPath)) continue;

            try {
                if (ext === ".json") {
                    const content = fs.readFileSync(configPath, "utf-8");
                    loaded = JSON.parse(content || "{}") || {};
                } else {
                    const configModule = await import(pathToFileURL(configPath).href);
                    const config = await (configModule?.default ?? configModule);
                    loaded = config && typeof config === "object" ? config : {};
                }
                source = configPath;
                break;
            } catch (error: any) {
                if (isConfigValidationError(error)) {
                    this.source = configPath;
                    thrownErrors = error.errors;
                    loaded = { ...this.defaultConfig };
                    break;
                }

                const detail = error?.message ?? String(error);
                if (ext === ".ts" || ext === ".mts" || ext === ".cts") {
                    // On Node, native TypeScript imports may be unavailable.
                    // Try the next documented format.
                    Logger.warn(
                        `Failed to load ${path.basename(configPath)} on this runtime: ${detail}. ` +
                            `Raiton will try the next supported configuration format.`,
                    );
                } else {
                    // A syntactically invalid JavaScript/JSON config must block
                    // startup rather than silently fall back to defaults.
                    Logger.error(`Failed to load ${path.basename(configPath)}: ${detail}`);
                    thrownErrors = [
                        {
                            field: "config",
                            message: `Cannot load ${path.basename(configPath)}: ${detail}`,
                        },
                    ];
                    source = configPath;
                    loaded = { ...this.defaultConfig };
                    break;
                }
            }
        }

        if (source) {
            const merged = { ...this.defaultConfig, ...loaded };
            if (loaded.observability)
                merged.observability = { ...this.defaultConfig.observability, ...loaded.observability };
            if (loaded.validation) merged.validation = { ...this.defaultConfig.validation, ...loaded.validation };
            if (loaded.shutdown) merged.shutdown = { ...this.defaultConfig.shutdown, ...loaded.shutdown };
            if (loaded.events) {
                merged.events = {
                    ...(this.defaultConfig.events ?? {}),
                    ...loaded.events,
                    retry: { ...(this.defaultConfig.events?.retry ?? {}), ...(loaded.events.retry ?? {}) },
                    dlq: { ...(this.defaultConfig.events?.dlq ?? {}), ...(loaded.events.dlq ?? {}) },
                    idempotency: {
                        ...(this.defaultConfig.events?.idempotency ?? {}),
                        ...(loaded.events.idempotency ?? {}),
                    },
                    outbox: { ...(this.defaultConfig.events?.outbox ?? {}), ...(loaded.events.outbox ?? {}) },
                    shutdown: { ...(this.defaultConfig.events?.shutdown ?? {}), ...(loaded.events.shutdown ?? {}) },
                    transports: {
                        ...(this.defaultConfig.events?.transports ?? {}),
                        ...(loaded.events.transports ?? {}),
                    },
                };
            }
            if (loaded.mcp) merged.mcp = { ...this.defaultConfig.mcp, ...loaded.mcp };
            if (loaded.modules) {
                merged.modules = {
                    ...this.defaultConfig.modules,
                    ...loaded.modules,
                    modules: { ...(this.defaultConfig.modules?.modules ?? {}), ...(loaded.modules.modules ?? {}) },
                };
            }
            if (loaded.ai) {
                merged.ai = {
                    ...this.defaultConfig.ai,
                    ...loaded.ai,
                    providers: { ...(this.defaultConfig.ai?.providers ?? {}), ...(loaded.ai.providers ?? {}) },
                    defaults: { ...(this.defaultConfig.ai?.defaults ?? {}), ...(loaded.ai.defaults ?? {}) },
                    usage: { ...(this.defaultConfig.ai?.usage ?? {}), ...(loaded.ai.usage ?? {}) },
                };
            }
            if (loaded.agents) merged.agents = { ...this.defaultConfig.agents, ...loaded.agents };
            if (loaded.vault) merged.vault = { ...this.defaultConfig.vault, ...loaded.vault };
            if (loaded.pqc) merged.pqc = { ...this.defaultConfig.pqc, ...loaded.pqc };
            if (loaded.kits) {
                merged.kits = {
                    ...this.defaultConfig.kits,
                    ...loaded.kits,
                    kits: { ...(this.defaultConfig.kits?.kits ?? {}), ...(loaded.kits.kits ?? {}) },
                };
            }
            if (loaded.compression) merged.compression = { ...this.defaultConfig.compression, ...loaded.compression };
            if (loaded.build) merged.build = { ...this.defaultConfig.build, ...loaded.build };
            if (loaded.http) {
                merged.http = {
                    ...this.defaultConfig.http,
                    ...loaded.http,
                    session: {
                        ...(this.defaultConfig.http?.session ?? {}),
                        ...(loaded.http.session ?? {}),
                        keepAlive: {
                            ...(typeof this.defaultConfig.http?.session?.keepAlive === "object"
                                ? this.defaultConfig.http.session.keepAlive
                                : {}),
                            ...(typeof loaded.http.session?.keepAlive === "object"
                                ? loaded.http.session.keepAlive
                                : {}),
                        },
                    },
                };
            }
            if (loaded.security) merged.security = { ...this.defaultConfig.security, ...loaded.security };
            if (loaded.websocket) {
                merged.websocket = {
                    ...this.defaultConfig.websocket,
                    ...loaded.websocket,
                    backpressure:
                        typeof loaded.websocket.backpressure === "object"
                            ? {
                                  ...(typeof this.defaultConfig.websocket?.backpressure === "object"
                                      ? this.defaultConfig.websocket.backpressure
                                      : {}),
                                  ...loaded.websocket.backpressure,
                              }
                            : (loaded.websocket.backpressure ?? this.defaultConfig.websocket?.backpressure),
                };
            }
            if (loaded.artifacts) {
                merged.artifacts = {
                    ...this.defaultConfig.artifacts,
                    ...loaded.artifacts,
                    types: loaded.artifacts.types ?? this.defaultConfig.artifacts?.types ?? [],
                };
            }
            if (loaded.debug) {
                merged.debug = {
                    ...this.defaultConfig.debug,
                    ...loaded.debug,
                    journal: { ...(this.defaultConfig.debug?.journal ?? {}), ...(loaded.debug.journal ?? {}) },
                    http: { ...(this.defaultConfig.debug?.http ?? {}), ...(loaded.debug.http ?? {}) },
                    mcp: { ...(this.defaultConfig.debug?.mcp ?? {}), ...(loaded.debug.mcp ?? {}) },
                    replay: { ...(this.defaultConfig.debug?.replay ?? {}), ...(loaded.debug.replay ?? {}) },
                };
            }
            loaded = merged;
        } else {
            loaded = { ...this.defaultConfig };
        }

        for (const [key, value] of Object.entries(loaded))
            this.current.set(
                key as keyof ConfigurableInterface,
                value as ConfigurableInterface[keyof ConfigurableInterface],
            );

        this.source = source;
        const validation = validateConfig(loaded);
        this.errors = thrownErrors ?? validation.errors;

        if (this.errors.length) {
            Logger.error(
                `Invalid ${Raiton.identifier} configuration` +
                    (source ? ` in ${path.relative(workdir, source)}` : "") +
                    `: ${this.errors.map((error) => `${error.field} (${error.message})`).join(", ")}`,
            );
        }

        return this.current;
    }
}

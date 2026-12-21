import type {
    BuilderInterface,
    RuntimeAdapterInterface,
    RuntimeServerInterface,
    RuntimeServerHttpsInterface,
    ThreadInterface,
    ThreadOptionsInterface,
    ThreadSetupOptionsInterface,
    ThreadWaitCallable,
} from "../types/index.ts";
import { EventMessageEnum, RuntimeType } from "../framework/enums/index.ts";
import { ProcessUtility } from "@protorians/core";
import { until } from "./process.util.ts";
import { ApplicationInterface } from "../types/application.ts";
import { Runtime } from "../framework/runtime/index.ts";
import { LBadge, Logger } from "@protorians/logger";
import { ControllerBuilder } from "./controller/index.ts";
import { registerDefaultHealthCheck, HealthCheckManager } from "../framework/health-check.ts";
import { registerEventsHealthCheck } from "./events/health.ts";
import { EventBusManager } from "./events/manager.ts";
import { SchedulerManager } from "./scheduler/index.ts";
import { bodyParserPlugin } from "../framework/plugins/body-parser.plugin.ts";
import { Injection } from "./injection/injection.ts";
import { Throwable } from "../framework/exceptions/index.ts";
import { isBunUsed, isDenoUsed, isNodeUsed } from "../bin/constants.ts";
import { getLanIp } from "../framework/utilities/ip.util.ts";
import { RaitonConfig } from "./config/config.ts";
import { ConfigValidationError, validateConfig } from "./config/schema.ts";
import { Readiness } from "../framework/observability/readiness.ts";
import { shutdown } from "../framework/observability/shutdown.ts";
import { ArtifactRegistry } from "./bridge/registry.ts";
import { BridgeLoader } from "./bridge/loader.ts";
import { AuthManager } from "./auth/manager.ts";
import { QueueManager } from "./queues/manager.ts";
import { ModuleManager } from "./modules/manager.ts";
import { VaultRuntime } from "../framework/vault/runtime.ts";
import { PqcRuntime } from "./pqc/runtime.ts";
import { installCodeGenerationGuard, resolveCodeGenerationPolicy } from "./security/code-generation.ts";
import { disposeHttpSessions } from "../framework/http/session.ts";
import { getStaticArtifactModules } from "./artifact-discovery.ts";
import type { RuntimeServerOptionsInterface } from "../types/index.ts";

export class RaitonThread implements ThreadInterface {
    protected static instance: RaitonThread | null = null;

    public static get current(): RaitonThread | null {
        // if (!RaitonThread.instance) throw new Throwable('Thread not initialized')
        return RaitonThread.instance;
    }

    public static reset(): void {
        RaitonThread.instance = null;
    }

    public application: ApplicationInterface | null = null;
    public runtime: RuntimeAdapterInterface | null = null;
    public runtimeServer: RuntimeServerInterface | null = null;

    readonly appDir: string;

    constructor(
        public readonly builder: BuilderInterface,
        protected _options: ThreadOptionsInterface = {},
    ) {
        this.appDir = isDenoUsed ? (globalThis as any).Deno.cwd() : process.cwd();
        RaitonThread.instance = this;
    }

    public restart(): void {
        if (isDenoUsed) {
            (globalThis as any).Deno.emit?.(EventMessageEnum.RESTART);
            return;
        }
        try {
            if (typeof process.send === "function" && process.connected) {
                process.send(EventMessageEnum.RESTART);
            }
        } catch (e: any) {
            Logger.debug("Restart IPC unavailable", e?.message ?? e);
        }
    }

    public async stop(): Promise<void> {
        // Readiness fails immediately, before any new request is accepted.
        Readiness.markNotReady("shutting down");
        const timeout = RaitonConfig.getShutdownTimeout();
        const result = await shutdown.drain(timeout);
        Logger.info(
            `Shutdown: drained ${result.drained ? "all" : "partially"} ` +
                `(${result.remaining} request(s) remaining, timeout ${timeout}ms)`,
        );

        try {
            await this.runtimeServer?.close();
        } catch (error: any) {
            Logger.debug("Server close failed", error?.message ?? error);
        }

        this.builder.close?.();

        await SchedulerManager.current.stop();
        await QueueManager.current.stop();
        await PqcRuntime.reset();
        await disposeHttpSessions();
        await ModuleManager.current.stopAll();
        await Injection.shutdown();
        if (isDenoUsed) {
            (globalThis as any).Deno.exit(0);
            return;
        }
        process.exit(0);
    }

    public async sleep(milliseconds: number): Promise<unknown> {
        return await ProcessUtility.sleep(milliseconds);
    }

    public async wait(condition: ThreadWaitCallable): Promise<void> {
        return await until(condition);
    }

    protected getNetworkIp(): string | null {
        return getLanIp() ?? null;
    }

    public setup({ application, runtime }: ThreadSetupOptionsInterface): this {
        const defaultRuntime = isBunUsed ? RuntimeType.Bun : isDenoUsed ? RuntimeType.Deno : RuntimeType.Node;
        this.runtime = new Runtime(runtime || defaultRuntime);
        this.application = application;
        // Idempotent: `Application.initialize()` already installs it, but
        // custom ApplicationInterface implementations rely on this setup hook.
        this.application.use(bodyParserPlugin());
        return this;
    }

    async run(): Promise<this> {
        if (!this.application) throw new Throwable("Application not defined");

        if (!this.runtime) throw new Throwable("Runtime not defined");

        // Configuration is validated before any socket is opened.
        if (RaitonConfig.errors.length) throw new ConfigValidationError(RaitonConfig.errors);
        const applicationValidation = validateConfig(this.application.config as any);
        if (!applicationValidation.valid) throw new ConfigValidationError(applicationValidation.errors);

        // Load only the adapter of the selected runtime.
        await (this.runtime as any).prepare?.();

        const scanRoot = isNodeUsed ? this.builder.out || this.builder.source : this.builder.source;

        // Artifact identity is per application instance: reset it before the
        // bridge and the scan register what they mount.
        ArtifactRegistry.clear();
        (this.application as any).artifactHooks?.clear?.();

        // Import the bridge before the suffix scan so external services are
        // available to local controllers, then mount bridge artifacts after the
        // local scan so external controllers can inject local services.
        await BridgeLoader.load({
            workdir: this.builder.workdir,
            development: (this.application as any).development,
        });

        // Artifact hooks are mounted first: controller handlers capture their
        // chain once at compile time, whether they come from the scan or the
        // bridge.
        await BridgeLoader.mountHooks(this.application);

        if (getStaticArtifactModules()) {
            await ControllerBuilder.scan(this.builder.source || this.builder.out || process.cwd());
        } else if (scanRoot) {
            await ControllerBuilder.scan(scanRoot);
        }

        if (BridgeLoader.state.loaded) {
            await BridgeLoader.mount(this.application);
        }

        (this.application as any).artifactHooks?.apply?.();

        // Capability-based modules are installed once the scan and the bridge
        // have registered their definitions. The module manager owns adapter
        // creation, dependency ordering and health.
        const modulesConfig = RaitonConfig.get("modules");
        if (modulesConfig?.enabled !== false) {
            try {
                await ModuleManager.current.installFromProject();
            } catch (error: any) {
                if (modulesConfig?.strict) throw error;
                Logger.warn(`Module installation failed: ${error?.message ?? error}`);
            }
        }

        if (RaitonConfig.get("vault")?.enabled) {
            try {
                await VaultRuntime.configureFromProject();
            } catch (error: any) {
                Logger.warn(`Vault initialization failed: ${error?.message ?? error}`);
            }
        }

        // PQC is opt-in. Disabled, this block performs no import of the
        // optional provider, no provider initialisation and no key lookup.
        if (RaitonConfig.get("pqc")?.enabled) {
            try {
                await PqcRuntime.configureFromProject();
            } catch (error: any) {
                Logger.warn(`PQC initialization failed: ${error?.code ?? error?.message ?? error}`);
            }
        }

        EventBusManager.current.configureFromProject();

        // Authentication configuration is validated before a socket is opened.
        // Disabled auth performs no work, opens no store and imports no
        // strategy module.
        if (RaitonConfig.get("auth")?.enabled) {
            await AuthManager.current.configureFromProject();
        }

        if (scanRoot || getStaticArtifactModules()) {
            registerDefaultHealthCheck(this.application);
        }
        if (RaitonConfig.get("bull")?.enabled) {
            HealthCheckManager.registerCheck({
                name: "queues",
                check: async () => {
                    const health = await QueueManager.current.health();
                    return {
                        status: health.status,
                        message: `${health.queues} queue(s), ${health.processors} processor(s), running=${health.running}`,
                    };
                },
            });
        }
        if (RaitonConfig.get("pqc")?.enabled) {
            HealthCheckManager.registerCheck({
                name: "pqc",
                check: async () => {
                    const health = await PqcRuntime.health();
                    return {
                        status:
                            health.status === "ok"
                                ? "healthy"
                                : health.status === "degraded"
                                  ? "degraded"
                                  : "unhealthy",
                        message: health.reason ?? `${health.keys} PQC key(s), provider=${health.provider}`,
                    };
                },
            });
        }
        if (EventBusManager.current.enabled) {
            registerEventsHealthCheck();
        }

        // The event runtime starts after scan and bridge mounting. Introspection
        // (`serve: false`, `events` unset) never connects a transport.
        if (this._options.serve || this._options.events) {
            await EventBusManager.current.start();
        }

        if (this._options.serve || this._options.events) {
            if (isDenoUsed) {
                const addSignalListener = (globalThis as any).Deno.addSignalListener;
                if (typeof addSignalListener === "function") {
                    addSignalListener("SIGINT", async () => {
                        await this.stop();
                    });
                    addSignalListener("SIGTERM", async () => {
                        await this.stop();
                    });
                }
            } else {
                process.on("SIGINT", async () => {
                    await this.stop();
                });

                process.on("SIGTERM", async () => {
                    await this.stop();
                });
            }
        }

        if (this._options.serve) {
            const port = this.application.config.port || 5712;
            const hostname = this.application.config.hostname || "0.0.0.0";
            const displayHostname = hostname === "0.0.0.0" ? this.getNetworkIp() || "localhost" : hostname;
            const prefix = this.application.config.prefix;
            const httpsConfig = this.application.https;

            const httpsServerOptions: RuntimeServerHttpsInterface | undefined = httpsConfig?.enabled
                ? {
                      enabled: true,
                      environment: httpsConfig.environment,
                      certificate: httpsConfig.certificate!,
                  }
                : undefined;

            const applicationDevelopment = (this.application as any).development === true;
            const rawHttp2 = (this.application.config as any).http2 ?? RaitonConfig.get("http2");
            const http2 = rawHttp2 === true;
            if (http2 && !(this.runtime as any)?.isBun) {
                const error = new Error(
                    "HTTP/2 (http2: true) is only supported on the Bun runtime adapter. " +
                        "Disable http2 or run the application with Bun >= 1.5.",
                ) as any;
                error.code = "HTTP2_UNSUPPORTED_RUNTIME";
                throw error;
            }
            const reusePort =
                (this.application.config as any).reusePort === true || RaitonConfig.get("reusePort") === true;
            const idleTimeout = (this.application.config as any).idleTimeout ?? RaitonConfig.get("idleTimeout");
            const websocketConfig = RaitonConfig.get("websocket")?.backpressure;
            const securityConfig = RaitonConfig.get("security");
            const codeGeneration = resolveCodeGenerationPolicy(
                securityConfig?.disallowCodeGeneration,
                (RaitonConfig.get("build") as any)?.disallowCodeGeneration,
            );
            if (codeGeneration) installCodeGenerationGuard(codeGeneration);

            const serverOptions: RuntimeServerOptionsInterface = {
                prefix,
                https: httpsServerOptions,
                development: applicationDevelopment,
                http2,
                reusePort,
                ...(idleTimeout !== undefined ? { idleTimeout } : {}),
                ...(websocketConfig !== undefined
                    ? {
                          websocket:
                              typeof websocketConfig === "object" ? websocketConfig : { enabled: websocketConfig },
                      }
                    : {}),
                ...(codeGeneration ? { disallowCodeGeneration: codeGeneration } : {}),
                ...(securityConfig?.allowedHosts?.length
                    ? { allowedHosts: securityConfig.allowedHosts }
                    : RaitonConfig.get("http")?.allowedHosts?.length
                      ? { allowedHosts: RaitonConfig.get("http")!.allowedHosts }
                      : {}),
            };

            this.runtimeServer = this.runtime.createServer(
                this.application.handle.bind(this.application),
                serverOptions,
            );

            const protocol = httpsConfig?.enabled ? "https" : "http";

            try {
                await this.runtimeServer.listen(port, hostname);
            } catch (error) {
                Readiness.markNotReady("failed to listen");
                try {
                    await this.runtimeServer?.close();
                } catch {
                    // Keep the original listen error.
                }
                // Stop the HMR watchers: otherwise the process stays alive with
                // no server listening, which looks like a hang to the CLI user.
                this.builder.close?.();
                throw error;
            }

            // Jobs must not start before the HTTP server accepts traffic: a
            // failed listen would otherwise leave the scheduler running.
            // With no registered jobs the scheduler is not booted at all so an
            // idle server does not connect backends or allocate timers.
            if (SchedulerManager.current.getJobs().length > 0) {
                await SchedulerManager.current.start();
            }
            await QueueManager.current.start();
            Readiness.markReady();

            Logger.log(LBadge.info("Local access:"), `${protocol}://localhost:${port}${prefix ?? ""}`);
            Logger.log(LBadge.info("LAN access:"), `${protocol}://${displayHostname}:${port}${prefix ?? ""}`);

            if (httpsConfig?.enabled) {
                Logger.log(LBadge.info("HTTPS:"), `enabled (${httpsConfig.environment ?? "custom"})`);
            }
        } else {
            // Non-serving runs (build/bootstrap) are usable immediately.
            Readiness.markReady();
        }

        return this;
    }
}

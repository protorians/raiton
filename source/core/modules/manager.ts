import type {
    ModuleAdapter,
    ModuleConfig,
    ModuleDefinition,
    ModuleHealth,
    ModuleInstallResult,
    ModuleManagerOptions,
    ModuleServiceLocator,
    ModuleState,
} from "../../types/module.ts";
import {ModuleError} from "./errors.ts";
import {ModuleRegistry} from "./registry.ts";
import {resolveCapabilities, resolveModuleOrder} from "./capabilities.ts";

export class MemoryModuleServices implements ModuleServiceLocator {
    protected readonly values = new Map<string, unknown>();

    get<T = unknown>(token: string): T | undefined {
        return this.values.get(token) as T | undefined;
    }

    set<T = unknown>(token: string, value: T): void {
        this.values.set(token, value);
    }

    has(token: string): boolean {
        return this.values.has(token);
    }

    delete(token: string): boolean {
        return this.values.delete(token);
    }

    clear(): void {
        this.values.clear();
    }
}

/**
 * Installs and supervises Raiton modules.
 *
 * The manager is intentionally small: modules own their adapters and business
 * logic. It provides dependency ordering, capability resolution, setup and
 * teardown, health aggregation and service discovery.
 */
export class ModuleManager {
    protected static instance: ModuleManager | null = null;

    public static get current(): ModuleManager {
        return (ModuleManager.instance ??= new ModuleManager());
    }

    public static reset(): void {
        ModuleManager.instance = null;
    }

    protected readonly states = new Map<string, ModuleState>();
    protected readonly services: ModuleServiceLocator;
    protected readonly configs: Record<string, ModuleConfig | boolean>;
    protected readonly allowed: string[] | undefined;

    constructor(options: ModuleManagerOptions = {}) {
        this.services = options.services ?? new MemoryModuleServices();
        this.configs = options.configs ?? {};
        this.allowed = options.install;
    }

    public get locator(): ModuleServiceLocator {
        return this.services;
    }

    public has(name: string): boolean {
        return this.states.has(name);
    }

    public get(name: string): ModuleState | undefined {
        return this.states.get(name);
    }

    public list(): ModuleState[] {
        return [...this.states.values()].sort((left, right) => left.name.localeCompare(right.name));
    }

    public async installFromProject(): Promise<ModuleInstallResult[]> {
        const {RaitonConfig} = await import("../config/config.ts");
        const configuration = RaitonConfig.get("modules");
        if (configuration?.enabled === false) return [];

        const allowed = configuration?.install?.length ? configuration.install : this.allowed;
        const configs = {...(this.configs), ...(configuration?.modules ?? {})};
        const definitions = ModuleRegistry.list().filter(definition =>
            !allowed?.length || allowed.includes(definition.name),
        );
        if (!definitions.length) return [];

        const ordered = resolveModuleOrder(definitions);
        const results: ModuleInstallResult[] = [];
        for (const definition of ordered) {
            const configured = configs[definition.name];
            const override = configured === true
                ? {}
                : configured === false
                    ? {enabled: false}
                    : configured;
            results.push(await this.install(definition, override));
        }
        return results;
    }

    public async installAll(definitions: ModuleDefinition[] = ModuleRegistry.list()): Promise<ModuleInstallResult[]> {
        const ordered = resolveModuleOrder(definitions);
        const results: ModuleInstallResult[] = [];
        for (const definition of ordered) {
            results.push(await this.install(definition));
        }
        return results;
    }

    public async install(
        definition: ModuleDefinition,
        config?: ModuleConfig,
    ): Promise<ModuleInstallResult> {
        const existing = this.states.get(definition.name);
        if (existing?.status === "installed") {
            return {
                name: definition.name,
                installed: false,
                skipped: "already-installed",
                capabilities: existing.capabilities,
            };
        }

        if (this.allowed?.length && !this.allowed.includes(definition.name)) {
            return {
                name: definition.name,
                installed: false,
                skipped: "not-allowed",
                capabilities: [],
            };
        }

        const resolvedConfig = this.configFor(definition.name, config);
        if (resolvedConfig.enabled === false) {
            return {
                name: definition.name,
                installed: false,
                skipped: "disabled",
                capabilities: [],
            };
        }

        let capabilities: Set<string>;
        try {
            capabilities = resolveCapabilities(definition, resolvedConfig);
            if (definition.requires?.length) {
                for (const required of definition.requires) {
                    const dependency = this.states.get(required);
                    if (!dependency || dependency.status !== "installed") {
                        throw new ModuleError(
                            "MODULE_DEPENDENCY_MISSING",
                            `Module "${definition.name}" requires installed module "${required}"`,
                            definition.name,
                        );
                    }
                }
            }
        } catch (error: any) {
            const message = error?.message ?? String(error);
            this.states.set(definition.name, {
                name: definition.name,
                status: "failed",
                definition,
                config: resolvedConfig,
                capabilities: [],
                error: message,
            });
            throw error;
        }

        const context = {
            name: definition.name,
            config: resolvedConfig,
            capabilities,
            services: this.services,
        };

        const state: ModuleState = {
            name: definition.name,
            status: "installing",
            definition,
            config: resolvedConfig,
            capabilities: [...capabilities],
        };
        this.states.set(definition.name, state);

        try {
            if (definition.adapter) {
                state.adapter = await definition.adapter.create(context);
                this.services.set(`${definition.name}:adapter`, state.adapter);
            }
            await definition.setup?.(context);
            for (const token of definition.provides ?? []) {
                if (!this.services.has(token)) {
                    this.services.set(token, state.adapter ?? context);
                }
            }
            this.services.set(definition.name, state.adapter ?? context);
            state.status = "installed";
            state.installedAt = new Date().toISOString();
            return {
                name: definition.name,
                installed: true,
                capabilities: [...capabilities],
            };
        } catch (error: any) {
            const message = error?.message ?? String(error);
            state.status = "failed";
            state.error = message;
            throw new ModuleError(
                "MODULE_INSTALL_FAILED",
                `Module "${definition.name}" failed to install: ${message}`,
                definition.name,
                {cause: error},
            );
        }
    }

    public async stop(name: string): Promise<boolean> {
        const state = this.states.get(name);
        if (!state || state.status !== "installed") {
            throw new ModuleError(
                "MODULE_NOT_INSTALLED",
                `Module "${name}" is not installed`,
                name,
            );
        }
        const context = {
            name,
            config: state.config,
            capabilities: new Set(state.capabilities),
            services: this.services,
        };
        await state.definition.teardown?.(context);
        await state.adapter?.close?.();
        state.status = "stopped";
        state.stoppedAt = new Date().toISOString();
        this.services.delete?.(name);
        this.services.delete?.(`${name}:adapter`);
        return true;
    }

    public async stopAll(): Promise<void> {
        for (const state of [...this.states.values()].reverse()) {
            if (state.status !== "installed") continue;
            await this.stop(state.name);
        }
    }

    public async health(): Promise<Record<string, ModuleHealth>> {
        const output: Record<string, ModuleHealth> = {};
        for (const state of this.states.values()) {
            if (state.status !== "installed") {
                output[state.name] = {
                    status: state.status === "failed" ? "down" : "degraded",
                    message: state.error ?? `Module is ${state.status}`,
                };
                continue;
            }
            try {
                const definitionHealth = await state.definition.health?.({
                    name: state.name,
                    config: state.config,
                    capabilities: new Set(state.capabilities),
                    services: this.services,
                });
                const adapterHealth = await state.adapter?.health?.();
                output[state.name] = definitionHealth ?? adapterHealth ?? {status: "ok"};
            } catch (error: any) {
                output[state.name] = {
                    status: "down",
                    message: error?.message ?? String(error),
                };
            }
        }
        return output;
    }

    public async snapshot(): Promise<Array<Omit<ModuleState, "definition"> & {definition: Pick<ModuleDefinition, "name" | "version" | "description" | "requires" | "optionalRequires" | "provides" | "capabilities">}>> {
        return this.list().map(state => ({
            ...state,
            definition: {
                name: state.definition.name,
                version: state.definition.version,
                description: state.definition.description,
                requires: state.definition.requires,
                optionalRequires: state.definition.optionalRequires,
                provides: state.definition.provides,
                capabilities: state.definition.capabilities,
            },
        }));
    }

    protected configFor(name: string, override?: ModuleConfig): ModuleConfig {
        if (override) return override;
        const configured = this.configs[name];
        if (configured === true) return {};
        if (configured === false) return {enabled: false};
        if (configured && typeof configured === "object") return configured;
        return {};
    }
}

export type {ModuleAdapter};

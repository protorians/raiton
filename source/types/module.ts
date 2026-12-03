/**
 * Module kernel contracts.
 *
 * A Raiton module is a capability-based, adapter-driven unit that can be
 * installed at application startup. It is deliberately ORM-agnostic and
 * runtime-agnostic: the module owns its business logic and exposes a stable
 * adapter contract, while the framework provides configuration, lifecycle,
 * health checks and service discovery.
 */

export type ModuleStatus =
    | "registered"
    | "installing"
    | "installed"
    | "failed"
    | "stopped";

export interface ModuleCapabilityDefinition {
    /** Canonical capability name, for example `identity` or `organizations`. */
    name: string;
    description?: string;
    /** Capabilities that must be enabled before this one. */
    requires?: string[];
    /** Enabled when the module does not specify an explicit selection. */
    default?: boolean;
    /** A missing capability is tolerated when `optional` is true. */
    optional?: boolean;
}

export interface ModuleHealth {
    status: "ok" | "degraded" | "down";
    message?: string;
    details?: Record<string, unknown>;
    checkedAt?: string;
}

export interface ModuleAdapter {
    readonly name: string;
    health?(): ModuleHealth | Promise<ModuleHealth>;
    close?(): void | Promise<void>;
}

export interface ModuleConfig {
    enabled?: boolean;
    /**
     * `["identity", "organizations"]` selects capabilities explicitly.
     * `{identity: true, organizations: false}` disables individual capabilities.
     */
    capabilities?: string[] | Record<string, boolean>;
    /** Named adapter to create when the module exposes several adapters. */
    adapter?: string;
    /** Module-specific options. */
    options?: Record<string, unknown>;
}

export interface ModuleServiceLocator {
    get<T = unknown>(token: string): T | undefined;
    set<T = unknown>(token: string, value: T): void;
    has(token: string): boolean;
    delete?(token: string): boolean;
}

export interface ModuleContext<TConfig extends ModuleConfig = ModuleConfig> {
    readonly name: string;
    readonly config: TConfig;
    readonly capabilities: ReadonlySet<string>;
    readonly services: ModuleServiceLocator;
    readonly signal?: AbortSignal;
}

export interface ModuleAdapterFactory<TConfig extends ModuleConfig = ModuleConfig> {
    readonly name: string;
    create(context: ModuleContext<TConfig>): ModuleAdapter | Promise<ModuleAdapter>;
}

export interface ModuleDefinition<TConfig extends ModuleConfig = ModuleConfig> {
    readonly name: string;
    readonly version?: string;
    readonly description?: string;
    /** Service tokens the module registers in the locator. */
    readonly provides?: string[];
    /** Hard module dependencies. Installation fails when one is missing. */
    readonly requires?: string[];
    /** Soft module dependencies. Installation continues when one is missing. */
    readonly optionalRequires?: string[];
    readonly capabilities?: ModuleCapabilityDefinition[];
    readonly adapter?: ModuleAdapterFactory<TConfig>;
    readonly defaultConfig?: TConfig;
    setup?(context: ModuleContext<TConfig>): void | Promise<void>;
    teardown?(context: ModuleContext<TConfig>): void | Promise<void>;
    health?(context: ModuleContext<TConfig>): ModuleHealth | Promise<ModuleHealth>;
}

export interface ModuleState {
    name: string;
    status: ModuleStatus;
    definition: ModuleDefinition;
    config: ModuleConfig;
    capabilities: string[];
    adapter?: ModuleAdapter;
    error?: string;
    installedAt?: string;
    stoppedAt?: string;
}

export interface ModuleInstallResult {
    name: string;
    installed: boolean;
    skipped?: "disabled" | "already-installed" | "not-allowed";
    capabilities: string[];
    error?: string;
}

export interface ModuleManagerOptions {
    /** Explicit module configurations, keyed by module name. */
    configs?: Record<string, ModuleConfig | boolean>;
    /** Restrict installation to this allowlist. */
    install?: string[];
    /** Service locator shared with the application. */
    services?: ModuleServiceLocator;
}

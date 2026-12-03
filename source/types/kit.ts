/**
 * Domain kit contracts.
 *
 * A kit is a vertical assembly of generic Raiton modules: it adds domain
 * resources, compliance expectations, seed data and admin metadata without
 * forking the modules it depends on.
 */

export type KitResourceKind =
    | "entity"
    | "repository"
    | "service"
    | "controller"
    | "event"
    | "workflow"
    | "admin"
    | "seed"
    | "migration"
    | "test";

export interface KitResource {
    name: string;
    kind: KitResourceKind;
    description?: string;
    /** Relative source path used by generators and Studio. */
    path?: string;
    /** Module capability required by the resource. */
    requires?: string[];
}

export interface KitCapability {
    name: string;
    description?: string;
    requires?: string[];
    default?: boolean;
}

export interface KitDefinition {
    readonly name: string;
    readonly version?: string;
    readonly description?: string;
    /** Generic modules the kit assembles, for example `@raiton/commerce`. */
    readonly requires?: string[];
    readonly capabilities?: KitCapability[];
    readonly resources?: KitResource[];
    /** Compliance frameworks the kit is designed for. */
    readonly compliance?: string[];
    readonly metadata?: Record<string, unknown>;
    setup?(context: KitContext): void | Promise<void>;
}

export interface KitContext {
    readonly name: string;
    readonly definition: KitDefinition;
    readonly enabledCapabilities: ReadonlySet<string>;
    readonly services: {
        get<T = unknown>(token: string): T | undefined;
        set<T = unknown>(token: string, value: T): void;
        has(token: string): boolean;
    };
}

export interface KitScaffoldFile {
    path: string;
    content: string;
}

export interface KitScaffold {
    kit: string;
    files: KitScaffoldFile[];
}

export interface KitState {
    name: string;
    status: "registered" | "installed" | "failed" | "stopped";
    definition: KitDefinition;
    capabilities: string[];
    error?: string;
}

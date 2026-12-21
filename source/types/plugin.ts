import type { PluginScope } from "../core/plugins/scope.ts";
import type { ConstructorType } from "./contruct.ts";

export type PluginCallable = (scope: PluginScope) => Promise<void> | void;

export interface PluginInterface {
    name?: string;
    setup: PluginCallable;
}

/** Options accepted by the {@link Plugin} class decorator. */
export interface PluginOptionsInterface {
    /** Stable registration name. Defaults to the class name. */
    name?: string;
}

/** Metadata attached to a class decorated with `@Plugin()`. */
export interface PluginMetadataInterface {
    name?: string;
}

/**
 * Contract implemented by class-based plugins. `setup()` receives the isolated
 * scope used to install routes, middleware and hooks.
 */
export interface PluginClassInterface {
    setup(scope: PluginScope): Promise<void> | void;
}

/** Constructor of a class decorated with `@Plugin()`. */
export type PluginConstructType = ConstructorType<PluginClassInterface>;

/** Plugin registered on an application, exposed to debug and inspection tooling. */
export interface RegisteredPluginInterface {
    name: string;
    setup?: PluginCallable;
    /** Class used to create the plugin, when it was declared with `@Plugin()`. */
    construct?: PluginConstructType;
}

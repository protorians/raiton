import "reflect-metadata";
import {METADATA_KEYS} from "../../framework/constants/decorators.constant.ts";
import {Injection} from "../injection/injection.ts";
import type {
    PluginClassInterface,
    PluginConstructType,
    PluginInterface,
    PluginMetadataInterface,
} from "../../types/plugin.ts";

/**
 * Metadata store for `@Plugin()` classes. The metadata is created lazily on
 * the prototype so decorators, the bridge classifier and HMR all read the same
 * object.
 */
export function getPluginMetadata(target: any): PluginMetadataInterface {
    let metadata: PluginMetadataInterface | undefined = Reflect.getMetadata(METADATA_KEYS.PLUGIN, target);
    if (!metadata) {
        metadata = {name: undefined};
        Reflect.defineMetadata(METADATA_KEYS.PLUGIN, metadata, target);
    }
    return metadata;
}

/**
 * True when a value is a class carrying `@Plugin()` metadata. The check also
 * works across framework copies because the metadata key is a `Symbol.for`.
 */
export function isPluginConstruct(value: unknown): value is PluginConstructType {
    if (typeof value !== "function") return false;
    const prototype = (value as any).prototype;
    return Boolean(
        (prototype ? Reflect.getMetadata(METADATA_KEYS.PLUGIN, prototype) : undefined)
        ?? Reflect.getMetadata(METADATA_KEYS.PLUGIN, value),
    );
}

/** Stable name of a plugin class: decorator name first, class name as fallback. */
export function pluginConstructName(construct: PluginConstructType): string {
    return getPluginMetadata(construct.prototype ?? construct).name || construct.name;
}

/**
 * Adapt a class-based plugin to the historical `{name, setup}` plugin shape.
 *
 * Resolution is lazy: dependencies are injected when the application mounts
 * the plugin, not when the adapter is created. This keeps scan ordering and
 * `app.register(MyPlugin)` equally safe.
 */
export function pluginFromConstruct(construct: PluginConstructType): PluginInterface {
    return {
        name: pluginConstructName(construct),
        setup: (scope) => {
            const instance = Injection.resolve<PluginClassInterface>(construct);
            if (!instance || typeof instance.setup !== "function") {
                throw new TypeError(
                    `Plugin class "${construct.name}" must implement a setup(scope) method`,
                );
            }
            return instance.setup.call(instance, scope);
        },
    };
}

/** Normalize a plugin object or a `@Plugin()` class into a plugin object. */
export function resolvePlugin(value: unknown): PluginInterface | undefined {
    if (isPluginConstruct(value)) return pluginFromConstruct(value);
    if (
        value
        && typeof value === "object"
        && "setup" in value
        && typeof (value as PluginInterface).setup === "function"
    ) {
        return value as PluginInterface;
    }
    return undefined;
}

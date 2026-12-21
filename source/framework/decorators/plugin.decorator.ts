import "reflect-metadata";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LifetimeEnum } from "@protorians/core";
import { Injectable } from "./injection.decorator.ts";
import { getPluginMetadata } from "../../core/plugins/metadata.ts";
import { Injection } from "../../core/injection/index.ts";
import { METADATA_KEYS } from "../constants/decorators.constant.ts";
import type { PluginOptionsInterface } from "../../types/index.ts";

const DECORATOR_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));

/**
 * The decorator is executed inside this module, so the first frame outside the
 * decorators directory is the plugin source file. Registering it as the
 * artifact path lets the bridge exclude a directly imported conventional
 * `*.plugin.ts` file from the suffix scan.
 */
function pluginSourceFile(): string | undefined {
    const stack = new Error().stack;
    if (!stack) return undefined;

    const candidates: string[] = [];
    for (const line of stack.split("\n").slice(1)) {
        const match = line.match(/\(([^()]+):\d+:\d+\)$/) ?? line.match(/at (?:async )?(.+):\d+:\d+$/);
        let filename = match?.[1]?.trim();
        if (!filename) continue;

        if (filename.startsWith("file://")) {
            try {
                filename = fileURLToPath(filename);
            } catch {
                continue;
            }
        }
        if (!path.isAbsolute(filename)) continue;
        if (filename.startsWith(`${DECORATOR_DIRECTORY}${path.sep}`)) continue;
        candidates.push(filename);
    }

    // `reflect-metadata` wraps decorator application in its own `__decorate`
    // helper. Keep the first application-owned frame, then fall back to the
    // deepest candidate (for a plugin exported by a package).
    const meaningful = candidates.filter((filename) => !filename.includes(`${path.sep}reflect-metadata${path.sep}`));
    return (
        meaningful.find((filename) => !filename.includes(`${path.sep}node_modules${path.sep}`)) ??
        meaningful[meaningful.length - 1]
    );
}

/**
 * Declare a class-based plugin.
 *
 * The decorated class is registered as a singleton in the container and can
 * inject services like any other artifact. Its `setup(scope)` method is called
 * when the application (or a bridge package) mounts the plugin.
 *
 * A plugin declared in `*.plugin.ts` is discovered by the suffix scan. It can
 * also be passed directly to `app.register(MyPlugin)`, listed in
 * `artifacts.bridge.ts`, or exported by a self-describing package.
 *
 * @example
 * ```ts
 * @Plugin({ name: "audit" })
 * export class AuditPlugin {
 *   constructor(private readonly audit: AuditService) {}
 *
 *   setup(scope: PluginScope) {
 *     scope.addHook("onRequest", (ctx) => this.audit.record(ctx))
 *   }
 * }
 * ```
 */
export function Plugin(options: PluginOptionsInterface | string = {}) {
    return (target: any) => {
        const configuration = typeof options === "string" ? { name: options } : options;
        const name = configuration.name || target.name;

        Injectable(LifetimeEnum.SINGLETON, name)(target);

        const metadata = getPluginMetadata(target.prototype || target);
        metadata.name = name;

        const source = pluginSourceFile();
        if (source) Injection.registerArtifactPath(name, source);

        // Expose the metadata on the constructor as well. The bridge may
        // inspect classes whose prototype chain was transformed by a bundler.
        Reflect.defineMetadata(METADATA_KEYS.PLUGIN, metadata, target);
    };
}

export { Plugin as RaitonPlugin };

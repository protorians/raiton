import fs from "node:fs";
import { BuilderHMRDeclarationInterface } from "../../types/index.ts";
import { LBadge, Logger } from "@protorians/logger";
import { RaitonThread } from "../thread.ts";
import { Injection } from "../injection/index.ts";
import { Artifacts, type ArtifactClassification } from "../../framework/artifacts.ts";
import { METADATA_KEYS } from "../../framework/constants/decorators.constant.ts";
import path from "node:path";
import { ControllerRouteTracker } from "./tracker.ts";
import { ArtifactRegistry } from "../bridge/registry.ts";
import { isMountableClassification, kindForClassification, mountArtifact } from "../artifact-mount.ts";
import { compileController } from "./compiler.ts";
import { discoverEventContracts } from "../events/builder.ts";
import { isHookForConstruct } from "../artifact-hooks/metadata.ts";
import { RaitonConfig } from "../config/config.ts";
import { discoverArtifacts, getStaticArtifactModules, type StaticArtifactModule } from "../artifact-discovery.ts";

export class ControllerBuilder {
    static async scan(workdir: string) {
        const staticModules = getStaticArtifactModules();
        if (staticModules) return this.scanStatic(staticModules, workdir);

        const output: any[] = [];
        const timestamp = Date.now();
        const artifactsConfig = RaitonConfig.get("artifacts");
        const discovered = discoverArtifacts(workdir, {
            mode: artifactsConfig?.mode ?? "scan",
            types: artifactsConfig?.types,
        });
        for (const diagnostic of discovered.diagnostics) {
            if (diagnostic.severity === "error") Logger.warn(`[artifacts] ${diagnostic.code}: ${diagnostic.message}`);
        }

        // One classification per file, reused by both passes. Discovery is
        // deterministic and excludes node_modules/tests/build outputs. The
        // bridge file and the local files it declares are excluded so they are
        // mounted only once.
        const entries = discovered.artifacts.filter(
            ({ filename }) => !Artifacts.isBridge(filename) && !ArtifactRegistry.isExcludedFile(filename),
        );

        for (const { filename, classification } of entries) {
            if (classification?.channel !== "hmr:di") continue;
            await this.loadDiArtifact(filename, 1, timestamp);
        }

        // Event contracts must be imported before subscribers are compiled so
        // every `@OnEvent(contract)` can be resolved by name and version.
        for (const { filename, classification } of entries) {
            if (classification?.channel !== "hmr:event-contract") continue;
            const imported = await import(`${filename}?v=1&t=${timestamp}`);
            discoverEventContracts(imported, filename, "scan");
        }

        // Artifact hooks must be registered before any controller compiles so
        // the compiled handler can capture its chain once. `*.listener.ts`
        // files also classify as `hmr:hook` but are ignored here unless they
        // explicitly carry @HookFor: they remain lifecycle listeners.
        const application = RaitonThread.current?.application;
        if (application) {
            for (const { filename, classification } of entries) {
                if (classification?.channel !== "hmr:hook") continue;
                if (classification.artifactType !== "hook") continue;
                const imported = await import(`${filename}?v=1&t=${timestamp}`);
                for (const mod of Object.values(imported)) {
                    if (typeof mod !== "function" || !isHookForConstruct(mod)) continue;
                    await mountArtifact(mod as any, "artifact-hook", application, {
                        origin: "scan",
                        file: filename,
                    });
                }
            }
            (application as any).artifactHooks?.apply?.();
        }

        for (const { filename, classification } of entries) {
            if (!classification) continue;
            output.push(await this.build<any>({ filename, version: 1, timestamp }, classification));
        }

        return output.filter((f) => typeof f !== "undefined");
    }

    /** Mount artifacts from statically imported modules (AOT/compiled builds). */
    static async scanStatic(modules: StaticArtifactModule[], workdir = "") {
        const output: any[] = [];
        const entries = modules
            .filter((entry) => entry && entry.module)
            .map((entry) => {
                const filename = path.isAbsolute(entry.file) ? entry.file : path.resolve(workdir || ".", entry.file);
                return {
                    filename,
                    module: entry.module,
                    classification: Artifacts.classify(entry.file),
                };
            })
            .filter((entry) => Boolean(entry.classification))
            .sort((left, right) => left.filename.localeCompare(right.filename));

        for (const { filename, module: imported, classification } of entries) {
            if (classification?.channel !== "hmr:di") continue;
            for (const mod of Object.values(imported as any)) {
                const name =
                    mod && typeof mod === "object" && "name" in mod
                        ? (mod as any).name
                        : typeof mod === "function"
                          ? (mod.name ?? mod.constructor.name)
                          : undefined;
                if (typeof name === "string" && Injection.has(name)) {
                    Injection.registerArtifactPath(name, filename);
                }
            }
        }

        for (const { filename, module: imported, classification } of entries) {
            if (classification?.channel !== "hmr:event-contract") continue;
            discoverEventContracts(imported, filename, "scan");
        }

        const application = RaitonThread.current?.application;
        if (application) {
            for (const { filename, module: imported, classification } of entries) {
                if (classification?.channel !== "hmr:hook" || classification.artifactType !== "hook") continue;
                for (const mod of Object.values(imported as any)) {
                    if (typeof mod !== "function" || !isHookForConstruct(mod)) continue;
                    await mountArtifact(mod as any, "artifact-hook", application, {
                        origin: "scan",
                        file: filename,
                    });
                }
            }
            (application as any).artifactHooks?.apply?.();
        }

        for (const { filename, module: imported, classification } of entries) {
            if (!classification || !isMountableClassification(classification)) continue;
            const artifact = resolveArtifact(imported, {
                isController: classification.channel === "hmr:controller",
                isSocket: classification.channel === "hmr:socket",
                isMcp: classification.channel === "hmr:mcp",
                isScheduler: classification.channel === "hmr:scheduler",
                isEvent: classification.channel === "hmr:event",
                isPlugin: classification.channel === "hmr:plugin",
                isModule: classification.channel === "hmr:module",
                isAgent: classification.channel === "hmr:agent",
                isKit: classification.channel === "hmr:kit",
            });
            if (!artifact) continue;
            output.push(await this.buildArtifact<any>(artifact, classification, "scan", { file: filename }));
        }

        return output.filter((item) => typeof item !== "undefined");
    }

    static async loadDiArtifact(filename: string, version = 1, timestamp = Date.now()): Promise<void> {
        const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);

        for (const mod of Object.values(imported)) {
            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && Injection.has(name)) {
                Injection.registerArtifactPath(name, filename);
            }
        }
    }

    static async build<T>(
        { filename, version, timestamp }: BuilderHMRDeclarationInterface,
        classification?: ArtifactClassification | null,
    ): Promise<T | undefined> {
        const resolvedClassification = classification === undefined ? Artifacts.classify(filename) : classification;

        if (!resolvedClassification) return undefined;

        if (!isMountableClassification(resolvedClassification)) return undefined;

        const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
        const artifact = resolveArtifact(imported, {
            isController: resolvedClassification.channel === "hmr:controller",
            isSocket: resolvedClassification.channel === "hmr:socket",
            isMcp: resolvedClassification.channel === "hmr:mcp",
            isScheduler: resolvedClassification.channel === "hmr:scheduler",
            isEvent: resolvedClassification.channel === "hmr:event",
            isPlugin: resolvedClassification.channel === "hmr:plugin",
            isModule: resolvedClassification.channel === "hmr:module",
            isAgent: resolvedClassification.channel === "hmr:agent",
            isKit: resolvedClassification.channel === "hmr:kit",
        });

        if (!artifact) return undefined;
        return await this.buildArtifact<T>(artifact, resolvedClassification, "scan", { file: filename });
    }

    /**
     * Compile an artifact that is already imported. The bridge uses this method
     * so it does not re-import classes by path and does not duplicate any
     * compiler logic.
     */
    static async buildArtifact<T>(
        artifact: any,
        classification: ArtifactClassification,
        origin: "scan" | "bridge" = "scan",
        options: { file?: string; package?: string } = {},
    ): Promise<T | undefined> {
        if (!artifact || !isMountableClassification(classification)) return undefined;
        if (!RaitonThread.current?.application) return undefined;

        const existing = ArtifactRegistry.getByConstruct(artifact);
        if (existing) {
            if (origin === "bridge" && existing.origin !== "bridge" && existing.origin !== "package") {
                Logger.debug(`[bridge] ${artifact.name ?? "artifact"} already mounted by the scan; skipping duplicate`);
            }
            return existing as unknown as T;
        }

        const record = await mountArtifact(
            artifact,
            kindForClassification(classification),
            RaitonThread.current.application,
            {
                origin,
                file: options.file,
                package: options.package,
            },
        );
        return record as unknown as T;
    }

    static async recompile(modulo: any, filename: string): Promise<void> {
        const app = RaitonThread.current?.application;
        if (!app) return;

        const rootScope = (app as any).root;

        // A controller edit may rename the class. Remove routes tracked under
        // the previous name(s) for this file before compiling the new class.
        if (rootScope?.router && filename) {
            for (const previousName of Injection.getArtifactNames(filename)) {
                ControllerRouteTracker.removeRoutes(previousName, rootScope.router);
                Injection.invalidateCascade(previousName);
            }
        }

        for (const mod of Object.values(modulo)) {
            const name =
                mod && typeof mod === "object" && "name" in mod
                    ? mod.name
                    : typeof mod === "function"
                      ? (mod.name ?? mod.constructor.name)
                      : undefined;

            if (typeof name === "string" && typeof mod === "function") {
                Injection.invalidateCascade(name);
                if (rootScope?.router) {
                    ControllerRouteTracker.removeRoutes(name, rootScope.router);
                }
                Injection.updateConstruct(name, mod as any);
                if (filename) Injection.registerArtifactPath(name, filename);
                // Reapply hooks declared for the previous class object to the
                // freshly compiled target without manual re-registration.
                (app as any).artifactHooks?.rebindTargetName?.(name, mod);
                compileController(mod, app);
            }
        }
    }
}

interface ArtifactKinds {
    isController: boolean;
    isSocket: boolean;
    isMcp: boolean;
    isScheduler: boolean;
    isEvent: boolean;
    isPlugin: boolean;
    isModule?: boolean;
    isAgent?: boolean;
    isKit?: boolean;
}
/**
 * Sélectionne la classe réellement décorée parmi les exports d'un fichier
 * d'artefact.
 *
 * Les fichiers peuvent exporter leur artefact en `default` **ou** en export
 * nommé (les exemples de la documentation Raiton utilisent `export class
 * MathServer`). L'ancien `imported.default || imported` retombait sur l'objet
 * namespace du module pour un export nommé : `compileMcp` enregistrait alors un
 * serveur fantôme (nom et métadonnées vides) sur le même chemin HTTP.
 */
export function resolveArtifact(imported: any, kinds: ArtifactKinds): any {
    if (!imported || typeof imported !== "object") return imported;

    const keys: symbol[] = [];
    if (kinds.isController) keys.push(METADATA_KEYS.CONTROLLERS);
    if (kinds.isSocket) keys.push(METADATA_KEYS.SOCKETS);
    if (kinds.isMcp) keys.push(METADATA_KEYS.MCP);
    if (kinds.isScheduler) keys.push(METADATA_KEYS.SCHEDULER);
    if (kinds.isEvent) keys.push(METADATA_KEYS.EVENT_SUBSCRIBER);
    if (kinds.isPlugin) keys.push(METADATA_KEYS.PLUGIN);
    if (kinds.isModule) keys.push(METADATA_KEYS.MODULE);
    if (kinds.isAgent) keys.push(METADATA_KEYS.AGENT);
    if (kinds.isKit) keys.push(METADATA_KEYS.KIT);

    const decorated = Object.values(imported).find((candidate) => isDecoratedArtifact(candidate, keys));
    if (decorated) return decorated;

    // Declarative artifacts (`defineModule`, `defineAgent`) are plain objects.
    if (kinds.isModule) {
        const definition = findDefinition(
            imported,
            (importedValue) =>
                typeof importedValue?.setup === "function" ||
                Array.isArray(importedValue?.capabilities) ||
                Array.isArray(importedValue?.requires),
        );
        if (definition) return definition;
    }
    if (kinds.isAgent) {
        const definition = findDefinition(
            imported,
            (importedValue) =>
                Boolean(importedValue?.instructions) ||
                Array.isArray(importedValue?.tools) ||
                Array.isArray(importedValue?.guardrails) ||
                typeof importedValue?.provider === "string" ||
                typeof importedValue?.model === "string",
        );
        if (definition) return definition;
    }
    if (kinds.isKit) {
        const definition = findDefinition(
            imported,
            (importedValue) =>
                Array.isArray(importedValue?.capabilities) ||
                Array.isArray(importedValue?.resources) ||
                Array.isArray(importedValue?.compliance),
        );
        if (definition) return definition;
    }

    return imported.default ?? imported;
}

function findDefinition(imported: any, predicate: (value: any) => boolean): any | undefined {
    const candidates = [...Object.values(imported), imported.default];
    return candidates.find(
        (candidate) =>
            candidate && typeof candidate === "object" && typeof candidate.name === "string" && predicate(candidate),
    );
}

function isDecoratedArtifact(candidate: any, keys: symbol[]): boolean {
    if (typeof candidate !== "function") return false;
    const prototype = candidate.prototype;
    return keys.some(
        (key) =>
            (prototype ? Boolean(Reflect.getMetadata(key, prototype)) : false) ||
            Boolean(Reflect.getMetadata(key, candidate)),
    );
}

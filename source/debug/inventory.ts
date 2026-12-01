import path from "node:path";
import type {ApplicationInterface} from "../types/application.ts";
import type {ProjectManifest} from "../manifest/schema.ts";
import type {BridgeDiagnostic} from "../types/bridge.ts";
import {ArtifactRegistry} from "../core/bridge/registry.ts";
import {BridgeLoader} from "../core/bridge/loader.ts";
import {readJsonFile, resolvePackageJson} from "../core/bridge/resolver.ts";
import {getDebugRuntime} from "./runtime.ts";
import type {
    DebugEcosystemArtifact,
    DebugEcosystemModule,
    DebugEcosystemPackage,
    DebugEcosystemPlugin,
    DebugEcosystemReport,
} from "./types.ts";
import {DEBUG_SCHEMA_VERSION} from "./types.ts";

export interface DebugEcosystemOptions {
    workdir?: string;
    application?: ApplicationInterface;
    /** Live manifest; loaded from the debug runtime when omitted. */
    manifest?: ProjectManifest;
}

function relative(workdir: string, filename: string | undefined): string | undefined {
    if (!filename) return undefined;
    if (!path.isAbsolute(filename)) return filename;
    return path.relative(workdir, filename).split(path.sep).join("/");
}

function artifactOrigin(artifact: {origin?: string; package?: string}): DebugEcosystemArtifact["origin"] {
    if (artifact.package) return "package";
    if (artifact.origin === "package") return "package";
    if (artifact.origin === "bridge") return "bridge";
    return "scan";
}

function artifactIdentity(artifact: DebugEcosystemArtifact): string {
    return [artifact.kind, artifact.name, artifact.package ?? "", artifact.file ?? ""].join("|");
}

function diagnosticIdentity(diagnostic: BridgeDiagnostic): string {
    return [
        diagnostic.code,
        diagnostic.message,
        diagnostic.location ?? "",
        diagnostic.package ?? "",
        diagnostic.module ?? "",
    ].join("|");
}

function moduleIdOf(artifact: DebugEcosystemArtifact): string {
    if (artifact.module) {
        // Relative package entries (`./dist/x.controller.js`) are only unique
        // once prefixed by the package that declared them.
        if (artifact.package && !artifact.module.includes(artifact.package)) {
            return `${artifact.package}:${artifact.module}`;
        }
        return artifact.module;
    }
    return artifact.package
        ?? artifact.file
        ?? "application";
}

function moduleKindOf(artifact: DebugEcosystemArtifact): DebugEcosystemModule["kind"] {
    if (artifact.package) return "package";
    if (artifact.file) return "file";
    return "bridge";
}

/**
 * Build a package/plugin/module level inventory for debug surfaces.
 *
 * The report deliberately uses the same identities as the bridge and the
 * manifest so an agent can pivot from a failing route to the package, module
 * or plugin that mounted it without parsing logs.
 */
export function buildDebugEcosystem(options: DebugEcosystemOptions = {}): DebugEcosystemReport {
    const workdir = options.workdir ?? getDebugRuntime()?.workdir ?? process.cwd();
    const application = options.application ?? getDebugRuntime()?.application;
    const manifest = options.manifest;

    const artifacts = new Map<string, DebugEcosystemArtifact>();
    const addArtifact = (artifact: DebugEcosystemArtifact) => {
        const identity = artifactIdentity(artifact);
        const existing = artifacts.get(identity);
        if (existing) {
            if (existing.origin === "scan" && artifact.origin !== "scan") {
                artifacts.set(identity, artifact);
            }
            return;
        }
        artifacts.set(identity, artifact);
    };

    // Manifest content works even when the live registries were reset; the
    // registry then fills in artifacts discovered by the local suffix scan.
    for (const artifact of manifest?.bridge?.artifacts ?? []) {
        addArtifact({
            name: artifact.name,
            kind: artifact.kind,
            origin: artifactOrigin(artifact),
            ...(artifact.package ? {package: artifact.package} : {}),
            ...(artifact.module ? {module: artifact.module} : {}),
            ...(artifact.file ? {file: artifact.file} : {}),
        });
    }

    for (const record of ArtifactRegistry.describeArtifacts(workdir)) {
        addArtifact({
            name: record.name,
            kind: record.kind,
            origin: artifactOrigin(record),
            ...(record.package ? {package: record.package} : {}),
            ...(record.module ? {module: record.module} : {}),
            ...(record.file ? {file: record.file} : {}),
        });
    }

    const artifactsList = [...artifacts.values()]
        .sort((left, right) => artifactIdentity(left).localeCompare(artifactIdentity(right)));

    const unresolved = new Map<string, DebugEcosystemReport["unresolved"][number]>();
    const addUnresolved = (entry: DebugEcosystemReport["unresolved"][number]) => {
        const identity = [entry.code ?? "", entry.entry, entry.reason, entry.package ?? "", entry.file ?? ""].join("|");
        unresolved.set(identity, entry);
    };
    for (const entry of manifest?.bridge?.unresolved ?? []) addUnresolved(entry);
    for (const entry of BridgeLoader.state.unresolved) {
        addUnresolved({
            entry: typeof entry.entry === "string" ? entry.entry : String(entry.entry),
            reason: entry.reason,
            ...(entry.code ? {code: entry.code} : {}),
            ...(entry.package ? {package: entry.package} : {}),
            ...(entry.module ? {module: entry.module} : {}),
            ...(entry.file ? {file: relative(workdir, entry.file)} : {}),
        });
    }

    const diagnostics = new Map<string, BridgeDiagnostic>();
    const addDiagnostic = (diagnostic: BridgeDiagnostic) => {
        diagnostics.set(diagnosticIdentity(diagnostic), {
            ...diagnostic,
            ...(diagnostic.location ? {location: relative(workdir, diagnostic.location)} : {}),
        });
    };
    for (const diagnostic of manifest?.bridge?.diagnostics ?? []) addDiagnostic(diagnostic);
    for (const diagnostic of BridgeLoader.state.diagnostics) addDiagnostic(diagnostic);
    try {
        for (const diagnostic of BridgeLoader.diagnose(workdir)) addDiagnostic(diagnostic);
    } catch {
        // Diagnostics must never make a debug surface fail.
    }

    const diagnosticsList = [...diagnostics.values()];
    const errors = diagnosticsList.filter(diagnostic => diagnostic.severity === "error");

    const modules = new Map<string, {
        artifact: DebugEcosystemArtifact;
        names: string[];
        kinds: Set<string>;
    }>();
    for (const artifact of artifactsList) {
        const id = moduleIdOf(artifact);
        const existing = modules.get(id);
        if (existing) {
            if (!existing.names.includes(artifact.name)) existing.names.push(artifact.name);
            existing.kinds.add(artifact.kind);
            continue;
        }
        modules.set(id, {
            artifact,
            names: [artifact.name],
            kinds: new Set([artifact.kind]),
        });
    }

    const modulesList: DebugEcosystemModule[] = [...modules.entries()]
        .map(([id, value]) => ({
            id,
            kind: moduleKindOf(value.artifact),
            origin: artifactOrigin(value.artifact),
            ...(value.artifact.package ? {package: value.artifact.package} : {}),
            ...(value.artifact.file ? {file: value.artifact.file} : {}),
            artifacts: value.names.length,
            kinds: [...value.kinds].sort(),
        }))
        .sort((left, right) => left.id.localeCompare(right.id));

    const packageNames = new Set<string>([
        ...(manifest?.bridge?.packages ?? []),
        ...artifactsList.map(artifact => artifact.package).filter((name): name is string => Boolean(name)),
    ]);

    const packagesList: DebugEcosystemPackage[] = [...packageNames]
        .sort()
        .map((name) => {
            const packageFile = resolvePackageJson(name, workdir);
            let json: any;
            try {
                json = packageFile ? readJsonFile(packageFile) : undefined;
            } catch {
                json = undefined;
            }
            const packageErrors = errors.filter(diagnostic => diagnostic.package === name);
            const packageArtifacts = artifactsList.filter(artifact => artifact.package === name);
            const packageModules = new Set(packageArtifacts.map(moduleIdOf));
            return {
                name,
                ...(typeof json?.version === "string" ? {version: json.version} : {}),
                ...(typeof json?.peerDependencies?.raiton === "string"
                    ? {peer: json.peerDependencies.raiton}
                    : {}),
                compatible: packageErrors.length === 0,
                artifacts: packageArtifacts.length,
                modules: packageModules.size,
                ...(packageFile ? {file: relative(workdir, packageFile)} : {}),
            };
        });

    const plugins = new Map<string, DebugEcosystemPlugin>();
    const addPlugin = (plugin: DebugEcosystemPlugin) => {
        const existing = plugins.get(plugin.name);
        if (!existing) {
            plugins.set(plugin.name, plugin);
            return;
        }
        plugins.set(plugin.name, {
            ...existing,
            ...plugin,
            // The application registry only knows names; keep the more precise
            // bridge/package ownership when the same plugin is also mounted.
            origin: plugin.origin === "application" ? existing.origin : plugin.origin,
            registered: existing.registered || plugin.registered,
            ...(existing.package ?? plugin.package ? {package: existing.package ?? plugin.package} : {}),
            ...(existing.module ?? plugin.module ? {module: existing.module ?? plugin.module} : {}),
            ...(existing.file ?? plugin.file ? {file: existing.file ?? plugin.file} : {}),
        });
    };

    for (const artifact of artifactsList) {
        if (artifact.kind !== "plugin") continue;
        addPlugin({
            name: artifact.name,
            origin: artifactOrigin(artifact),
            registered: false,
            ...(artifact.package ? {package: artifact.package} : {}),
            ...(artifact.module ? {module: artifact.module} : {}),
            ...(artifact.file ? {file: artifact.file} : {}),
        });
    }

    for (const record of ArtifactRegistry.records()) {
        if (record.kind !== "plugin") continue;
        addPlugin({
            name: record.name,
            origin: artifactOrigin(record),
            registered: true,
            ...(record.package ? {package: record.package} : {}),
            ...(record.module ? {module: record.module} : {}),
            ...(record.file ? {file: relative(workdir, record.file)} : {}),
        });
    }

    for (const plugin of application?.plugins ?? []) {
        addPlugin({
            name: plugin.name,
            origin: "application",
            registered: true,
        });
    }

    const pluginsList = [...plugins.values()]
        .sort((left, right) => left.name.localeCompare(right.name));

    const summary = {
        packages: packagesList.length,
        modules: modulesList.length,
        plugins: pluginsList.length,
        artifacts: artifactsList.length,
        unresolved: unresolved.size,
        diagnostics: diagnosticsList.length,
        compatible: errors.length === 0 && packagesList.every(item => item.compatible),
    };

    return {
        schemaVersion: DEBUG_SCHEMA_VERSION,
        summary,
        packages: packagesList,
        modules: modulesList,
        plugins: pluginsList,
        artifacts: artifactsList,
        unresolved: [...unresolved.values()],
        diagnostics: diagnosticsList,
    };
}

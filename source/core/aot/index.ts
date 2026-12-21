/**
 * AOT compilation profile and entry generation (spec 012 Phase 7, T079-T089).
 *
 * Bun 1.5 `bun build --compile --aot` compiles a fully static module graph to
 * machine code. Raiton generates an entry point that statically imports the
 * bootstrapper, every convention artifact and the configuration file, then
 * registers the artifact modules so the runtime never walks the filesystem.
 */
import fs from "node:fs";
import path from "node:path";
import type { BuildConfigInterface } from "../../types/config.ts";
import { detectRuntimeCapabilities, type RuntimeCapabilities } from "../../framework/runtime/capabilities.ts";
import { discoverArtifacts, writeStaticRegistry, type DiscoveredArtifact } from "../artifact-discovery.ts";
import { RaitonDirectories } from "../directories.ts";

export interface AotProfile {
    workdir: string;
    /** Application source directory (absolute). */
    source: string;
    /** Bootstrapper source file (absolute). */
    bootstrapper: string;
    /** Configuration file to embed, or null. */
    configFile: string | null;
    entryDir: string;
    entryFile: string;
    outfile: string;
    artifacts: DiscoveredArtifact[];
    buildOptions: BuildConfigInterface;
}

export interface AotArtifactMetadata {
    outfile: string;
    backend: "bun-aot";
    bytes?: number;
    explain?: string;
    output: string;
    bunVersion: string;
    development: boolean;
    sharedRuntime: boolean;
    assets: string[];
}

export interface AotOptionError {
    code: string;
    message: string;
    hint: string;
    field?: string;
}

export interface AotValidationResult {
    valid: boolean;
    errors: AotOptionError[];
    warnings: string[];
}

export const AOT_SUPPORTED_BUN = "1.5.0";

/** True when the runtime can compile AOT executables. */
export function supportsAot(capabilities: RuntimeCapabilities = detectRuntimeCapabilities()): boolean {
    return capabilities.isBun && capabilities.bun15;
}

/** Find the project configuration file to embed in the AOT entry point. */
export function findAotConfigFile(workdir: string): string | null {
    for (const extension of [".ts", ".mts", ".js", ".mjs", ".json"]) {
        const candidate = path.join(workdir, `raiton.config${extension}`);
        if (fs.existsSync(candidate)) return candidate;
    }
    return null;
}

/** Default output executable path for a project. */
export function defaultAotOutfile(
    workdir: string,
    projectName: string,
    platform: NodeJS.Platform = process.platform,
): string {
    return path.join(workdir, "build", platform === "win32" ? `${projectName}.exe` : projectName);
}

/**
 * Validate Bun 1.5 AOT options before invoking the compiler. Returns stable
 * error codes so the CLI can report actionable diagnostics.
 */
export function validateAotOptions(
    options: BuildConfigInterface,
    capabilities: RuntimeCapabilities = detectRuntimeCapabilities(),
    workdir?: string,
): AotValidationResult {
    const errors: AotOptionError[] = [];
    const warnings: string[] = [];

    if (!capabilities.isBun) {
        errors.push({
            code: "AOT_UNSUPPORTED_RUNTIME",
            message: "AOT compilation is only available on Bun.",
            hint: "Run `raiton build --compile` with Bun >= 1.5, or build a JavaScript bundle with the esbuild backend.",
        });
    } else if (!capabilities.bun15) {
        errors.push({
            code: "AOT_UNSUPPORTED_RUNTIME",
            message: `AOT compilation requires Bun >= 1.5 (detected ${capabilities.version}).`,
            hint: "Upgrade Bun with `bun upgrade` and retry.",
        });
    }

    if (options.trim && options.noCompileRuntime) {
        errors.push({
            code: "AOT_INVALID_OPTIONS",
            message: "--trim cannot be combined with --no-compile-runtime.",
            hint: "Remove one of the two options.",
            field: "trim",
        });
    }

    if (options.obfuscate && options.sourcemap === "inline") {
        errors.push({
            code: "AOT_INVALID_OPTIONS",
            message: "--obfuscate cannot be combined with an inline sourcemap.",
            hint: "Use --sourcemap=external, linked or none with --obfuscate.",
            field: "obfuscate",
        });
    }

    if (options.explain && !["trim", "json", "guards", "allocations"].includes(String(options.explain))) {
        errors.push({
            code: "AOT_INVALID_OPTIONS",
            message: `Unsupported --explain profile: ${String(options.explain)}.`,
            hint: "Use trim, json, guards or allocations.",
            field: "explain",
        });
    }

    for (const asset of options.assets ?? []) {
        if (!asset || !asset.trim()) {
            errors.push({
                code: "AOT_ASSET_INVALID",
                message: "AOT asset path must be a non-empty string.",
                hint: "Pass a file or directory path with --asset.",
                field: "assets",
            });
            continue;
        }
        if (path.isAbsolute(asset)) {
            warnings.push(`Asset "${asset}" is absolute and may not be portable across build machines.`);
        }
        if (workdir) {
            const target = path.isAbsolute(asset) ? asset : path.resolve(workdir, asset);
            if (!fs.existsSync(target)) {
                errors.push({
                    code: "AOT_ASSET_MISSING",
                    message: `AOT asset not found: ${asset}`,
                    hint: "Pass an existing file or directory with --asset, relative to the project root.",
                    field: "assets",
                });
            }
        }
    }

    if (workdir) {
        for (const order of options.aotOrder ?? []) {
            const target = path.isAbsolute(order) ? order : path.resolve(workdir, order);
            if (!fs.existsSync(target)) {
                errors.push({
                    code: "AOT_ORDER_FILE_MISSING",
                    message: `AOT order file not found: ${order}`,
                    hint: "Generate an order file with --aot-record-order or remove --aot-order.",
                    field: "aotOrder",
                });
            }
        }
    }

    return { valid: errors.length === 0, errors, warnings };
}

/** Build the AOT compilation profile for a prepared project. */
export function createAotProfile(input: {
    workdir: string;
    source: string;
    bootstrapper: string;
    projectName: string;
    buildOptions: BuildConfigInterface;
    artifactsConfig?: { types?: string[]; mode?: string };
}): AotProfile {
    const workdir = path.resolve(input.workdir);
    const entryDir = path.join(RaitonDirectories.root(workdir), "aot");
    const entryFile = path.join(entryDir, "entry.ts");
    const discovered = discoverArtifacts(input.source, {
        mode: "scan",
        types: input.artifactsConfig?.types,
    });
    const outfile = path.resolve(
        workdir,
        input.buildOptions.outfile ?? path.relative(workdir, defaultAotOutfile(workdir, input.projectName)),
    );
    return {
        workdir,
        source: input.source,
        bootstrapper: input.bootstrapper,
        configFile: findAotConfigFile(workdir),
        entryDir,
        entryFile,
        outfile,
        artifacts: discovered.artifacts,
        buildOptions: input.buildOptions,
    };
}

/** Persist the deterministic static registry used by diagnostics and static mode. */
export function persistAotRegistry(
    profile: AotProfile,
    types?: string[],
): { file: string; artifacts: string[] } | null {
    try {
        return writeStaticRegistry(profile.workdir, undefined, { types });
    } catch {
        return null;
    }
}

function relativeFrom(fromDir: string, target: string): string {
    let relative = path.relative(fromDir, target).split(path.sep).join("/");
    if (!relative.startsWith(".")) relative = `./${relative}`;
    return relative;
}

/**
 * Generate the static AOT entry point. Every artifact is imported eagerly at
 * module load so decorators and `emitDecoratorMetadata` side effects run before
 * `ControllerBuilder.scanStatic` mounts them.
 */
export function generateAotEntrySource(profile: AotProfile): string {
    const lines: string[] = [];
    lines.push("// Generated by Raiton for AOT compilation. Do not edit by hand.");
    lines.push('import "reflect-metadata";');
    lines.push(`import bootstrap from ${JSON.stringify(relativeFrom(profile.entryDir, profile.bootstrapper))};`);
    lines.push(
        'import {Raiton, RaitonBuilder, RaitonThread, RaitonConfig, registerStaticArtifactModules} from "raiton/core";',
    );
    if (profile.configFile) {
        lines.push(`import loadedConfig from ${JSON.stringify(relativeFrom(profile.entryDir, profile.configFile))};`);
    }
    profile.artifacts.forEach((artifact, index) => {
        lines.push(
            `import * as artifact${index} from ${JSON.stringify(relativeFrom(profile.entryDir, artifact.filename))};`,
        );
    });
    lines.push("registerStaticArtifactModules([");
    profile.artifacts.forEach((artifact, index) => {
        lines.push(`  {file: ${JSON.stringify(artifact.relative)}, module: artifact${index}},`);
    });
    lines.push("]);");
    if (profile.configFile) {
        lines.push("RaitonConfig.applyLoaded((loadedConfig as any)?.default ?? loadedConfig);");
    }
    lines.push("Raiton.resetThread();");
    lines.push(
        `const builder = new RaitonBuilder(process.cwd(), {serve: true, hmr: false, compile: false, development: ${profile.buildOptions.development === true}});`,
    );
    lines.push("const thread = new RaitonThread(builder, {serve: true});");
    lines.push("Raiton.thread = thread;");
    lines.push("const app = await bootstrap(thread);");
    lines.push("export default app;");
    return lines.join("\n") + "\n";
}

/** Write the generated AOT entry point to `.raiton/aot/entry.ts`. */
export function writeAotEntry(profile: AotProfile): string {
    fs.mkdirSync(profile.entryDir, { recursive: true });
    fs.writeFileSync(profile.entryFile, generateAotEntrySource(profile), "utf-8");
    return profile.entryFile;
}

/** Build the exact `bun build` argument list for an AOT profile. */
export function aotCompilerArgs(profile: AotProfile): string[] {
    const options = profile.buildOptions;
    const args = ["build", profile.entryFile, "--compile", "--aot", "--outfile", profile.outfile];
    if (options.trim) args.push("--trim");
    if (options.noCompileRuntime) args.push("--no-compile-runtime");
    if (options.obfuscate) args.push("--obfuscate");
    if (options.explain) {
        const explain = options.explain === true ? "trim" : String(options.explain);
        args.push(`--explain=${explain}`);
    }
    if (options.sourcemap && options.sourcemap !== "none" && options.sourcemap !== "inline") {
        args.push("--sourcemap=external");
    }
    for (const asset of options.assets ?? []) args.push("--asset", asset);
    for (const order of options.aotOrder ?? []) args.push("--aot-order", order);
    if (options.allowCodeFromDisk) args.push("--aot-allow-code-from-disk");
    args.push(options.development ? "--development" : "--production");
    if (options.autoloadBunfig) args.push("--compile-autoload-bunfig");
    else args.push("--no-compile-autoload-bunfig");
    if (options.autoloadDotenv) args.push("--compile-autoload-dotenv");
    else args.push("--no-compile-autoload-dotenv");
    if (options.disallowCodeGeneration) {
        const mode = options.disallowCodeGeneration === "strict" ? "strict" : "true";
        args.push(`--disallow-code-generation-from-strings=${mode}`);
    }
    return args;
}

/** Metadata attached to a successful AOT build. */
export function createAotMetadata(
    profile: AotProfile,
    output: string,
    capabilities: RuntimeCapabilities = detectRuntimeCapabilities(),
): AotArtifactMetadata {
    return {
        outfile: profile.outfile,
        backend: "bun-aot",
        ...(fs.existsSync(profile.outfile) ? { bytes: fs.statSync(profile.outfile).size } : {}),
        ...(profile.buildOptions.explain ? { explain: output } : {}),
        output,
        bunVersion: capabilities.version,
        development: profile.buildOptions.development === true,
        sharedRuntime: profile.buildOptions.noCompileRuntime !== true,
        assets: [...(profile.buildOptions.assets ?? [])],
    };
}

export type { BuildConfigInterface, DiscoveredArtifact };

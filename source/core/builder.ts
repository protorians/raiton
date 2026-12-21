import { RaitonConfig } from "./config/index.ts";
import { RaitonDirectories } from "./directories.ts";
import path from "node:path";
import fs, { WatchEventType } from "node:fs";
import type {
    BuildConfigInterface,
    BuilderConfigInterface,
    BuilderInterface,
    ThreadInterface,
} from "../types/index.ts";
import { RaitonThread } from "./thread.ts";
import { Raiton } from "./raiton.ts";
import { ControllerBuilder } from "./controller/index.ts";
import { watch } from "node:fs";
import { LBadge, Logger } from "@protorians/logger";
import { Throwable } from "../framework/exceptions/index.ts";
import { Artifacts, HMR_CHANNELS, HmrChannel } from "../framework/artifacts.ts";
import { execSync, spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isNodeUsed } from "../bin/constants.ts";
import { invalidateManifest } from "../manifest/manifest.ts";
import { rotateDebugBuild } from "../debug/runtime.ts";
import { invalidateSourceCache } from "../debug/source.ts";
import { BridgeLoader } from "./bridge/loader.ts";
import { isSameFile, isWithin, resolveBridgeSource } from "./bridge/paths.ts";
import { BridgeError } from "./bridge/diagnostics.ts";
import { detectRuntimeCapabilities, versionAtLeast } from "../framework/runtime/capabilities.ts";
import { createArchive } from "./archive/index.ts";
import {
    aotCompilerArgs,
    createAotMetadata,
    createAotProfile,
    persistAotRegistry,
    supportsAot,
    validateAotOptions,
    writeAotEntry,
} from "./aot/index.ts";
import { diagnoseViteImports, scanViteImports } from "./vite-imports.ts";
import { disposeHttpSessions } from "../framework/http/session.ts";

const SKIPPED_SOURCE_DIRECTORIES = new Set([
    "node_modules",
    "build",
    "dist",
    "coverage",
    "tests",
    "test",
    "benchmarks",
    "docs",
    "specs",
]);

export class RaitonBuilder implements BuilderInterface {
    protected _source: string | null = null;
    protected _out: string | null = null;
    protected _bootstrapper: string | null = null;
    protected _bootstrapperFile: string | null = null;
    protected _compiledVersionNumber: number = 1;
    protected _watcher?: fs.FSWatcher;
    protected _bridgeWatcher?: fs.FSWatcher;
    public aotResult?: {
        outfile: string;
        backend: string;
        bytes?: number;
        explain?: string;
        output: string;
    };
    public buildResult?: {
        backend: string;
        output: string;
        warnings: string[];
    };

    constructor(
        public readonly workdir: string,
        public readonly options: BuilderConfigInterface = {},
    ) {}

    public get source(): string | null {
        return this._source;
    }

    public get out(): string | null {
        return this._out;
    }

    public get bootstrapper(): string | null {
        return this._bootstrapper;
    }

    public get bootstrapperFile(): string | null {
        return this._bootstrapperFile;
    }

    public get watcher(): fs.FSWatcher | undefined {
        return this._watcher;
    }

    /**
     * Close the file watchers opened by development mode. Without this, a boot
     * failure (for example a port already in use) leaves the process alive
     * forever even though the server never started.
     */
    public close(): void {
        this._watcher?.close();
        this._bridgeWatcher?.close();
        this._watcher = undefined;
        this._bridgeWatcher = undefined;
    }

    protected async parse(filename: string, type?: WatchEventType) {
        const configuredBridge = resolveBridgeSource(this.workdir);
        const bridgePath = configuredBridge.file ?? configuredBridge.expected;
        if (bridgePath && isSameFile(filename, bridgePath) && !fs.existsSync(filename)) {
            invalidateManifest();
            invalidateSourceCache();
            rotateDebugBuild();
            if (isNodeUsed) {
                Raiton.thread?.restart();
                return;
            }
            return await BridgeLoader.reload({ workdir: this.workdir, development: true });
        }

        if (!fs.existsSync(filename)) {
            const missingClassification = Artifacts.classify(filename);
            if (missingClassification?.channel === "hmr:hook") {
                invalidateManifest();
                if (isNodeUsed) {
                    Raiton.thread?.restart();
                    return;
                }
                Artifacts.unloadHookFile(filename);
            }
            return;
        }

        const bridge = resolveBridgeSource(this.workdir);
        if (bridge.file && isSameFile(filename, bridge.file)) {
            invalidateManifest();
            invalidateSourceCache();
            rotateDebugBuild();

            if (isNodeUsed) {
                Raiton.thread?.restart();
                return;
            }

            const state = await BridgeLoader.reload({ workdir: this.workdir, development: true });
            Logger.log(
                LBadge.debug("HMR"),
                `[bridge] ${path.relative(this.workdir, filename)} (${state.artifacts.length} artifact(s))`,
            );
            return state;
        }

        const classification = Artifacts.classify(filename);
        if (!classification) return;

        // Any source change makes the cached inventory stale. Close idle HTTP
        // session pools before reloading so a new module graph never reuses
        // connections from the previous HMR cycle.
        invalidateManifest();
        invalidateSourceCache();
        rotateDebugBuild();
        await disposeHttpSessions().catch(() => undefined);

        // Sur Node, le rechargement d'artefacts TypeScript en mémoire n'est pas
        // possible (import() natif des fichiers .ts). On bascule alors sur le
        // redémarrage de processus via IPC RESTART géré par la commande `develop`.
        if (isNodeUsed) {
            Raiton.thread?.restart();
            return;
        }

        const payload = {
            filename,
            timestamp: Date.now(),
            version: this._compiledVersionNumber,
            type,
            channel: classification.channel,
            artifactType: classification.artifactType,
        };

        Raiton.signals.dispatch(classification.channel as any, payload);
        return payload;
    }

    protected async parsing(): Promise<this> {
        if (typeof this._source != "string") throw new Throwable("Application source not found");

        for (const filename of [...fs.readdirSync(this._source, { recursive: true })])
            await this.parse(path.join(this._source, String(filename)));

        return this;
    }

    protected watching(): this {
        if (typeof this._source != "string") throw new Throwable("Application source not found");

        this._watcher = watch(this._source, { recursive: true }, (event, relativePath) => {
            if (this._source && relativePath) {
                this.parse(path.join(this._source, relativePath));
            }
        });

        // A configured bridge may live outside the source directory. Watch the
        // single file explicitly instead of widening the recursive scan.
        const bridge = resolveBridgeSource(this.workdir);
        if (bridge.file && !isWithin(this._source, bridge.file)) {
            try {
                this._bridgeWatcher = watch(bridge.file, (event) => {
                    this.parse(bridge.file!, event as WatchEventType).catch((error) => {
                        Logger.error("[bridge] reload failed", error?.message ?? error);
                    });
                });
            } catch (error: any) {
                Logger.debug("[bridge] cannot watch bridge file", error?.message ?? error);
            }
        }

        return this;
    }

    protected async initialize(): Promise<this> {
        const rootDir = RaitonConfig.get("rootDir") || "./";
        this._source = path.resolve(this.workdir, rootDir);
        this._out = path.resolve(this.workdir, RaitonDirectories.server(this.workdir));

        if (!fs.existsSync(this._source)) throw new Error(`Source directory "${this._source}" does not exists`);

        if (!fs.existsSync(this._out)) fs.mkdirSync(this._out, { recursive: true });

        this._bootstrapper = path.join(this._source, RaitonDirectories.bootstrapFile);
        this._bootstrapperFile = path.join(
            RaitonDirectories.server(this.workdir),
            RaitonDirectories.compiledBootstrapFile,
        );

        return this;
    }

    public async prepare(): Promise<this> {
        await this.initialize();

        if (this.options.hmr && this.options.serve) {
            this.listenHmrDi();
            this.listenHmrController();
            this.listenHmrSocket();
            this.listenHmrMiddleware();
            this.listenHmrHook();
            this.listenHmrPlugin();
            this.listenHmrMcp();
            this.listenHmrScheduler();
            this.listenHmrEvent();
            this.listenHmrEventContract();
            this.listenHmrModule();
            this.listenHmrAgent();
            this.listenHmrKit();
            this.watching();
        }

        return this;
    }

    protected listenHmrDi(): void {
        Raiton.signals.listen("hmr:di", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            Artifacts.reloadDi(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[di] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrController(): void {
        Raiton.signals.listen("hmr:controller", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await ControllerBuilder.recompile(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[controller] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrSocket(): void {
        Raiton.signals.listen("hmr:socket", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await ControllerBuilder.build({ filename, version, timestamp });
            Logger.log(LBadge.debug("HMR"), `[socket] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrMiddleware(): void {
        Raiton.signals.listen("hmr:middleware", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            Artifacts.reloadMiddleware(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[middleware] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrHook(): void {
        Raiton.signals.listen("hmr:hook", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await Artifacts.reloadHook(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[hook] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrPlugin(): void {
        Raiton.signals.listen("hmr:plugin", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            Artifacts.reloadPlugin(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[plugin] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrMcp(): void {
        Raiton.signals.listen("hmr:mcp", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            Artifacts.reloadMcp(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[mcp] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrScheduler(): void {
        Raiton.signals.listen("hmr:scheduler", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            Artifacts.reloadScheduler(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[scheduler] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrEvent(): void {
        Raiton.signals.listen("hmr:event", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await Artifacts.reloadEvent(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[event] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrEventContract(): void {
        Raiton.signals.listen("hmr:event-contract", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await Artifacts.reloadEventContract(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[event-contract] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrModule(): void {
        Raiton.signals.listen("hmr:module", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await Artifacts.reloadModule(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[module] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrAgent(): void {
        Raiton.signals.listen("hmr:agent", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await Artifacts.reloadAgent(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[agent] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected listenHmrKit(): void {
        Raiton.signals.listen("hmr:kit", async ({ filename, version, timestamp }) => {
            const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`);
            await Artifacts.reloadKit(imported, filename);
            Logger.log(LBadge.debug("HMR"), `[kit] ${path.relative(this.workdir, filename)}`);
        });
    }

    protected async build(thread: ThreadInterface): Promise<this> {
        if (!this._source) throw new Error("Application source not found");
        if (!this._out) throw new Error("Application output not found");
        if (!this.bootstrapper) throw new Error("Bootstrapper not found");
        if (!this.bootstrapperFile) throw new Error("Bootstrapper file not found");

        const source = path.relative(this.workdir, this._source);
        const output = path.relative(this.workdir, this._out);

        Logger.log(LBadge.notice("Building"), "application");
        Logger.log(LBadge.info("Source"), source);
        Logger.log(LBadge.info("Output"), output);

        const buildOptions = this.resolveBuildOptions();
        const shouldCheck = this.options.check ?? buildOptions.check ?? true;
        if (shouldCheck) await this.typecheck({ aot: buildOptions.aot === true });
        if (buildOptions.aot === true) {
            await this.compileAot();
        } else {
            await this.compile();
        }
        if (buildOptions.archive) {
            await this.archiveOutput(buildOptions.archive, buildOptions.archiveOutfile);
        }
        await this.validateBridgeOutput();

        return this;
    }

    /** Merge `raiton.config.ts#build` with CLI/builder overrides. */
    public resolveBuildOptions(): BuildConfigInterface {
        const configured = RaitonConfig.get("build") ?? {};
        return {
            ...configured,
            ...(this.options.build ?? {}),
            ...(this.options.development !== undefined && this.options.build?.development === undefined
                ? { development: this.options.development }
                : {}),
        };
    }

    protected buildError(code: string, message: string, hint: string, details?: unknown, location?: string): Error {
        const error = new Error(message) as any;
        error.code = code;
        error.hint = hint;
        error.exitCode = 4;
        error.location = location;
        error.details = details;
        return error;
    }

    /** Create a ZIP/tar/tar.gz archive of the compiled output directory. */
    protected async archiveOutput(format: string, outfile?: string): Promise<this> {
        if (!this._out) throw new Error("Application output not found");
        const normalized = format === "zip" ? "zip" : format === "tar" ? "tar" : "tar.gz";
        const entries: Record<string, string | Uint8Array> = {};
        for (const filename of this.sourceFiles(this._out)) {
            const relative = path.relative(this._out, filename).split(path.sep).join("/");
            entries[relative] = new Uint8Array(fs.readFileSync(filename));
        }
        if (!Object.keys(entries).length) {
            throw this.buildError(
                "ARCHIVE_EMPTY_OUTPUT",
                "No compiled output file is available to archive.",
                "Run the build before creating an archive.",
            );
        }
        const packageName = this.projectName();
        const extension = normalized === "zip" ? "zip" : normalized === "tar" ? "tar" : "tar.gz";
        const destination = path.resolve(this.workdir, outfile ?? path.join("build", `${packageName}.${extension}`));
        const bytes = await createArchive(entries, {
            format: normalized,
            ...(normalized === "tar.gz" ? { level: 6 } : {}),
        });
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.writeFileSync(destination, bytes);
        Logger.log(LBadge.info("Archive"), path.relative(this.workdir, destination));
        return this;
    }

    protected projectName(): string {
        try {
            const pkg = JSON.parse(fs.readFileSync(path.join(this.workdir, "package.json"), "utf-8"));
            if (typeof pkg.name === "string" && pkg.name.trim()) return pkg.name.replace(/^@[^/]+\//, "");
        } catch {
            // Fall back to directory name.
        }
        return path.basename(path.resolve(this.workdir));
    }

    /**
     * Generate the static AOT entry point and compile a standalone executable
     * with `bun build --compile --aot` (Bun >= 1.5).
     */
    public async compileAot(): Promise<this> {
        const capabilities = detectRuntimeCapabilities();
        const buildOptions = this.resolveBuildOptions();
        const validation = validateAotOptions(buildOptions, capabilities, this.workdir);
        if (!validation.valid) {
            const first = validation.errors[0];
            throw this.buildError(first.code, validation.errors.map((error) => error.message).join(" "), first.hint, {
                errors: validation.errors,
            });
        }
        if (!supportsAot(capabilities)) {
            throw this.buildError(
                "AOT_UNSUPPORTED_RUNTIME",
                "AOT compilation is only available on Bun >= 1.5.",
                "Run `raiton build --compile` with Bun >= 1.5, or build a JavaScript bundle with the esbuild backend.",
            );
        }
        if (!this._source || !this.bootstrapper) throw new Error("Application source not found");

        const artifactsConfig = RaitonConfig.get("artifacts");
        if (artifactsConfig?.mode === "scan" && !buildOptions.allowCodeFromDisk) {
            // Static imports are generated for AOT regardless of the runtime mode,
            // but a diagnostic is recorded for visibility.
            Logger.debug("[aot] artifacts.mode=scan; using generated static registry for the executable");
        }

        if (!buildOptions.allowCodeFromDisk) {
            const dynamic = this.findDynamicDiscovery();
            if (dynamic.length) {
                throw this.buildError(
                    "AOT_DYNAMIC_DISCOVERY",
                    `AOT compilation found ${dynamic.length} dynamic discovery site(s) that cannot be resolved statically.`,
                    "Replace dynamic import()/filesystem discovery with static imports, or pass --aot-allow-code-from-disk to embed disk loading support.",
                    { files: dynamic },
                    dynamic[0],
                );
            }
        }

        const profile = createAotProfile({
            workdir: this.workdir,
            source: this._source,
            bootstrapper: this.bootstrapper,
            projectName: this.projectName(),
            buildOptions,
            artifactsConfig,
        });

        // Persist the deterministic static registry for source-root scans and
        // diagnostics (relative to the project root, as the runtime scans it).
        if (artifactsConfig?.mode !== "static") {
            try {
                persistAotRegistry(profile, artifactsConfig?.types);
            } catch (error: any) {
                Logger.debug(`[aot] static registry could not be written: ${error?.message ?? error}`);
            }
        }

        const entryFile = writeAotEntry(profile);
        fs.mkdirSync(path.dirname(profile.outfile), { recursive: true });

        for (const warning of validation.warnings) {
            Logger.warn(`[aot] ${warning}`);
        }

        const args = aotCompilerArgs(profile);

        const result = spawnSync(process.execPath, args, {
            cwd: this.workdir,
            encoding: "utf-8",
            stdio: ["ignore", "pipe", "pipe"],
            env: { ...process.env, NODE_ENV: buildOptions.development ? "development" : "production" },
        });
        const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
        if (result.error) {
            throw this.buildError(
                "AOT_COMPILE_FAILED",
                `Failed to start Bun AOT compiler: ${result.error.message}`,
                "Ensure Bun >= 1.5 is installed and available in PATH.",
            );
        }
        if (result.status !== 0) {
            const hint = /ERR_FEATURE_REMOVED|not found|Cannot find/i.test(output)
                ? "A dependency or reflection feature was removed by --trim or cannot be resolved statically. Remove --trim or add the required asset/option."
                : "Review the Bun compiler output and fix the reported errors.";
            throw this.buildError(
                "AOT_COMPILE_FAILED",
                `Bun AOT compilation failed${result.status !== null ? ` (exit ${result.status})` : ""}: ${output || "no output"}`,
                hint,
                { output },
                entryFile ?? undefined,
            );
        }
        const metadata = createAotMetadata(profile, output, capabilities);
        this.aotResult = {
            outfile: metadata.outfile,
            backend: metadata.backend,
            output: metadata.output,
            ...(metadata.explain ? { explain: metadata.explain } : {}),
            ...(metadata.bytes !== undefined ? { bytes: metadata.bytes } : {}),
        };
        Logger.log(LBadge.info("AOT"), path.relative(this.workdir, metadata.outfile));
        return this;
    }

    protected findDynamicDiscovery(): string[] {
        const findings: string[] = [];
        if (!this._source) return findings;
        for (const filename of this.sourceFiles()) {
            if (!/\.(ts|tsx|mts|js|jsx|mjs)$/i.test(filename)) continue;
            let text = "";
            try {
                text = fs.readFileSync(filename, "utf-8");
            } catch {
                continue;
            }
            if (
                /\bimport\s*\(\s*(?!["'`])/.test(text) ||
                /\bimport\s*\(\s*`[^`]*\$\{/.test(text) ||
                /\breaddir(Sync)?\s*\(/.test(text)
            ) {
                findings.push(path.relative(this.workdir, filename).split(path.sep).join("/"));
            }
        }
        return findings;
    }

    /** Build declarations for one or more entry points with `bun build --dts`. */
    public async buildDeclarations(
        options: { library?: boolean; entry?: string[]; outdir?: string } = {},
    ): Promise<{ outdir: string; output: string }> {
        const capabilities = detectRuntimeCapabilities();
        if (!capabilities.isBun || !versionAtLeast(capabilities.version, "1.5.0")) {
            throw this.buildError(
                "BUN_BUILD_UNSUPPORTED_RUNTIME",
                "Declaration generation with `bun build --dts` requires Bun >= 1.5.",
                "Upgrade Bun or run `tsc -p tsconfig.build.json` instead.",
            );
        }
        const sourceRoot = this._source ?? path.join(this.workdir, "source");
        const entries = options.entry?.length
            ? options.entry.map((entry) => path.resolve(this.workdir, entry))
            : [
                  path.join(sourceRoot, "index.ts"),
                  path.join(sourceRoot, "core", "index.ts"),
                  path.join(this.workdir, "source", "index.ts"),
                  path.join(this.workdir, "source", "core", "index.ts"),
                  path.join(this.workdir, "index.ts"),
              ].filter((file, index, all) => all.indexOf(file) === index && fs.existsSync(file));
        if (!entries.length || entries.some((entry) => !fs.existsSync(entry))) {
            throw this.buildError(
                "LIBRARY_ENTRY_MISSING",
                "No entry point found for declaration generation.",
                "Pass --entry <file> (or build.entrypoints) or add source/index.ts.",
            );
        }
        const outdir = path.resolve(this.workdir, options.outdir ?? (options.library ? "dist" : "build/types"));
        const args = ["build", ...entries];
        if (options.library) args.push("--library");
        else args.push("--dts");
        args.push("--outdir", outdir);
        const result = spawnSync(process.execPath, args, {
            cwd: this.workdir,
            encoding: "utf-8",
            stdio: ["ignore", "pipe", "pipe"],
        });
        const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
        if (result.status !== 0) {
            throw this.buildError(
                "DECLARATION_BUILD_FAILED",
                `Declaration generation failed: ${output || "unknown error"}`,
                "Verify entry points and TypeScript configuration.",
                { output },
            );
        }
        Logger.log(LBadge.info("Types"), path.relative(this.workdir, outdir));
        return { outdir, output };
    }

    /**
     * Node production cannot dynamically import TypeScript files. Validate the
     * compiled manifest after the build so a local `.ts` entry fails at build
     * time with an actionable diagnostic instead of at startup.
     */
    protected async validateBridgeOutput(): Promise<this> {
        if (!isNodeUsed || !this._out) return this;
        const bridge = resolveBridgeSource(this.workdir);
        if (!bridge.file) return this;

        const compiled = path.join(this._out, "artifacts.bridge.mjs");
        if (!fs.existsSync(compiled)) return this;

        let imported: any;
        try {
            imported = await import(pathToFileURL(compiled).href);
        } catch (error: any) {
            throw new BridgeError("BRIDGE_IMPORT_FAILED", {
                message: `Compiled bridge failed to load: ${error?.message ?? error}`,
                location: compiled,
            });
        }

        const definition = imported?.default ?? imported;
        if (!definition || !Array.isArray(definition.artifacts)) {
            throw new BridgeError("BRIDGE_FILE_INVALID_EXPORT", {
                message: "The compiled bridge does not export a valid definition",
                location: compiled,
            });
        }

        for (const entry of definition.artifacts) {
            if (typeof entry !== "string") continue;
            if (!/^(\.\.?\/|\/)/.test(entry)) continue;
            if (/\.(ts|mts|cts|tsx)$/i.test(entry)) {
                throw new BridgeError("BRIDGE_RUNTIME_UNSUPPORTED", {
                    message: `Local bridge entry is TypeScript and cannot be imported on Node.js: ${entry}`,
                    action: "Import the class directly in artifacts.bridge.ts (recommended) or compile the file to JavaScript.",
                    location: compiled,
                    entry,
                });
            }
        }

        return this;
    }

    /**
     * Recursively list source files while ignoring generated and dependency
     * directories. The default `rootDir` is the project root, so walking
     * blindly would include `node_modules` and `.raiton`.
     */
    protected *sourceFiles(directory = this._source): Generator<string> {
        if (!directory) return;
        let entries: fs.Dirent[];
        try {
            entries = fs.readdirSync(directory, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const filename = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                if (entry.name.startsWith(".") || SKIPPED_SOURCE_DIRECTORIES.has(entry.name)) continue;
                yield* this.sourceFiles(filename);
            } else if (entry.isFile()) {
                yield filename;
            }
        }
    }

    /**
     * Convention-based artifacts must be compiled as their own entry points on
     * Node: the runtime scan only sees `.raiton/server`, so they cannot remain
     * hidden inside `main.mjs`.
     */
    protected artifactEntries(): Array<{ in: string; out: string }> {
        if (!this._source || !this._out) return [];

        Artifacts.registerMany(...Artifacts.defaultTypes, ...(RaitonConfig.get("artifacts")?.types ?? []));

        const entries: Array<{ in: string; out: string }> = [];
        const outputs = new Map<string, string>();

        for (const filename of this.sourceFiles()) {
            const classification = Artifacts.classify(filename);
            if (!classification) continue;

            const relative = path.relative(this._source, filename);
            const out = relative.slice(0, relative.length - path.extname(relative).length);
            const key = out.toLowerCase();

            const existing = outputs.get(key);
            if (existing) {
                throw new Error(
                    `Duplicate compiled artifact output "${out}" for "${relative}" and ` +
                        `"${path.relative(this._source, existing)}"`,
                );
            }

            outputs.set(key, filename);
            entries.push({ in: filename, out });
        }

        return entries;
    }

    /** True when a convention artifact has no compiled counterpart yet. */
    protected missingArtifactOutputs(): boolean {
        if (!this._out) return false;
        return this.artifactEntries().some((entry) => !fs.existsSync(path.join(this._out!, `${entry.out}.mjs`)));
    }

    /** True when `.raiton/server` still contains a removed artifact entry. */
    protected hasStaleArtifacts(): boolean {
        if (!this._out || !fs.existsSync(this._out)) return false;

        const expected = new Set(this.artifactEntries().map((entry) => path.resolve(this._out!, `${entry.out}.mjs`)));

        for (const filename of this.sourceFiles(this._out)) {
            if (!Artifacts.classify(filename)) continue;
            if (!expected.has(path.resolve(filename))) return true;
        }

        return false;
    }

    /** Most recent modification time across source files and the bridge file. */
    protected latestSourceTimestamp(): number {
        let latest = 0;
        for (const filename of this.sourceFiles()) {
            try {
                latest = Math.max(latest, fs.statSync(filename).mtimeMs);
            } catch {
                // Ignore files removed while walking.
            }
        }

        const bridge = resolveBridgeSource(this.workdir);
        if (bridge.file) {
            try {
                latest = Math.max(latest, fs.statSync(bridge.file).mtimeMs);
            } catch {
                // Ignore unreadable bridge files.
            }
        }

        return latest;
    }

    /** Oldest generated entry point, or 0 when the build is incomplete. */
    protected buildOutputTimestamp(): number {
        if (!this._out || !this._bootstrapperFile) return 0;

        const outputs = [
            this._bootstrapperFile,
            ...this.artifactEntries().map((entry) => path.join(this._out!, `${entry.out}.mjs`)),
        ];
        const bridge = resolveBridgeSource(this.workdir);
        if (bridge.file) outputs.push(path.join(this._out, "artifacts.bridge.mjs"));

        let oldest = Number.POSITIVE_INFINITY;
        for (const output of outputs) {
            try {
                oldest = Math.min(oldest, fs.statSync(output).mtimeMs);
            } catch {
                return 0;
            }
        }
        return Number.isFinite(oldest) ? oldest : 0;
    }

    /**
     * Remove compiled artifacts that no longer exist in the sources. Without
     * this, deleting a controller would leave a stale `.mjs` entry that the
     * runtime scan would still mount.
     */
    protected cleanStaleArtifacts(entries: Array<{ in: string; out: string }>): void {
        if (!this._out || !fs.existsSync(this._out)) return;

        const expected = new Set(entries.map((entry) => path.resolve(this._out!, `${entry.out}.mjs`)));

        for (const filename of this.sourceFiles(this._out)) {
            if (!Artifacts.classify(filename)) continue;
            const absolute = path.resolve(filename);
            if (expected.has(absolute)) continue;

            try {
                fs.rmSync(absolute, { force: true });
                if (fs.existsSync(`${absolute}.map`)) fs.rmSync(`${absolute}.map`, { force: true });
            } catch {
                // A failed cleanup must not hide the compilation result.
            }
        }
    }

    /**
     * Typecheck preflight. Uses `bun check --no-script` (Bun >= 1.5) and
     * falls back to the project's local `tsc` on Node.js/Deno.
     */
    public async typecheck(
        options: {
            aot?: boolean;
            explain?: string | boolean;
            incremental?: boolean;
            noFollowImports?: boolean;
        } = {},
    ): Promise<this> {
        const tsconfigPath = path.join(this.workdir, "tsconfig.json");
        if (!fs.existsSync(tsconfigPath)) return this;
        const capabilities = detectRuntimeCapabilities();
        const buildOptions = this.resolveBuildOptions();
        const incremental =
            options.incremental ?? this.options.incrementalCheck ?? buildOptions.incrementalCheck ?? false;
        const noFollowImports =
            options.noFollowImports ?? this.options.noFollowImports ?? buildOptions.noFollowImports ?? false;

        let command: string;
        let args: string[];
        if (capabilities.isBun && versionAtLeast(capabilities.version, "1.5.0")) {
            command = process.execPath;
            args = ["check", "--no-script"];
            if (options.aot) args.push("--aot");
            if (options.explain) {
                args.push(`--explain=${options.explain === true ? "trim" : String(options.explain)}`);
            }
            if (incremental) args.push("-i");
            if (noFollowImports) args.push("--no-follow-imports");
            if (this.options.json) args.push("--no-pretty");
        } else {
            const local = path.join(
                this.workdir,
                "node_modules",
                ".bin",
                process.platform === "win32" ? "tsc.cmd" : "tsc",
            );
            if (fs.existsSync(local)) {
                command = local;
                args = ["-p", "tsconfig.json", "--noEmit"];
            } else {
                command = process.platform === "win32" ? "npx.cmd" : "npx";
                args = ["--no-install", "tsc", "-p", "tsconfig.json", "--noEmit"];
            }
            if (noFollowImports) {
                // tsc has no direct equivalent; keep the full project check.
                Logger.debug("[check] --no-follow-imports is Bun-specific; checking the whole project with tsc");
            }
        }

        const result = spawnSync(command, args, {
            cwd: this.workdir,
            encoding: "utf-8",
            stdio: ["ignore", "pipe", "pipe"],
        });
        const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
        if (result.error) {
            if ((result.error as any).code === "ENOENT") {
                throw this.buildError(
                    "TYPECHECK_UNAVAILABLE",
                    "No TypeScript checker is available in this project.",
                    "Install `typescript` or run on Bun >= 1.5 (`bun check --no-script`).",
                    undefined,
                    tsconfigPath,
                );
            }
            throw this.buildError(
                "TYPECHECK_FAILED",
                `Typecheck could not start: ${result.error.message}`,
                "Verify the TypeScript installation and tsconfig.json.",
                { error: result.error.message },
                tsconfigPath,
            );
        }
        if (result.status !== 0) {
            if (this.options.json && output) {
                for (const line of output.split(/\r?\n/)) {
                    if (line.trim()) process.stderr.write(`[check] ${line}\n`);
                }
            } else if (output) {
                process.stderr.write(output.endsWith("\n") ? output : `${output}\n`);
            }
            throw this.buildError(
                "TYPECHECK_FAILED",
                output ? `Typecheck failed:\n${output}` : `Typecheck failed (exit ${result.status ?? "unknown"}).`,
                "Fix the TypeScript errors and retry. Use --no-check or security/build check options to skip the preflight in development.",
                { exitStatus: result.status, output },
                tsconfigPath,
            );
        }
        return this;
    }

    protected prepareEntryPoints() {
        if (!this._source) throw new Error("Application source not found");
        if (!this._out) throw new Error("Application output not found");
        if (!this.bootstrapper) throw new Error("Bootstrapper not found");
        if (!this._bootstrapperFile) throw new Error("Bootstrapper file not found");

        const bridge = resolveBridgeSource(this.workdir);
        if (bridge.explicit && !bridge.file) {
            throw new BridgeError("BRIDGE_FILE_NOT_FOUND", {
                location: bridge.expected ?? this.workdir,
                entry: bridge.expected ?? undefined,
            });
        }

        const artifacts = this.artifactEntries();
        const entryPoints = [{ in: this.bootstrapper, out: "main" }, ...artifacts];
        if (bridge.file) entryPoints.push({ in: bridge.file, out: "artifacts.bridge" });
        return { bridge, artifacts, entryPoints };
    }

    protected async compile(): Promise<this> {
        const buildOptions = this.resolveBuildOptions();
        const backend = buildOptions.backend ?? (this.options.build as any)?.backend ?? "esbuild";
        if (backend === "bun") {
            await this.compileWithBun();
        } else {
            await this.compileWithEsbuild();
        }
        return this;
    }

    protected async compileWithEsbuild(): Promise<this> {
        const { bridge, artifacts, entryPoints } = this.prepareEntryPoints();
        this.assertViteImportSupport("esbuild");
        const { build } = await import("esbuild");
        const buildOptions = this.resolveBuildOptions();
        const sourcemap = buildOptions.sourcemap === "none" ? false : true;
        const shared = {
            bundle: true,
            platform: "node" as const,
            format: "esm" as const,
            target: "node20",
            sourcemap,
            // `raiton` must be bundled: its package exports point to TypeScript
            // sources, which Node cannot execute. Runtime dependencies that
            // already ship JavaScript stay external.
            external: [
                "@protorians/*",
                "@sinclair/typebox",
                "amqplib",
                "argon2",
                "bcrypt",
                "class-validator",
                "commander",
                "dotenv",
                "esbuild",
                "redis",
                "reflect-metadata",
                ...(buildOptions.external ?? []),
            ],
            ...(buildOptions.define ? { define: buildOptions.define } : {}),
            ...(buildOptions.minify
                ? { minify: buildOptions.minify === true || Boolean((buildOptions.minify as any).syntax) }
                : {}),
            ...(buildOptions.drop ? { pure: buildOptions.drop } : {}),
        };

        const outdir = buildOptions.outdir ? path.resolve(this.workdir, buildOptions.outdir) : this._out!;
        await build({
            ...shared,
            splitting: true,
            entryPoints,
            outdir,
            outExtension: { ".js": ".mjs" },
        });

        if (!buildOptions.outdir) this.cleanStaleArtifacts(artifacts);
        this.buildResult = { backend: "esbuild", output: path.relative(this.workdir, outdir), warnings: [] };
        if (bridge.file) Logger.log(LBadge.info("Bridge"), path.relative(this.workdir, bridge.file));

        return this;
    }

    protected async compileWithBun(): Promise<this> {
        const capabilities = detectRuntimeCapabilities();
        const BunObject = (globalThis as any).Bun;
        if (!capabilities.isBun || typeof BunObject?.build !== "function") {
            throw this.buildError(
                "BUN_BUILD_UNSUPPORTED_RUNTIME",
                "The Bun bundler backend requires the Bun runtime (`Bun.build`).",
                "Use the default esbuild backend or run the build with Bun >= 1.5.",
            );
        }
        if (!capabilities.bun15) {
            throw this.buildError(
                "BUN_BUILD_UNSUPPORTED_RUNTIME",
                `The Bun bundler backend requires Bun >= 1.5 (detected ${capabilities.version}).`,
                "Upgrade Bun with `bun upgrade` or use the default esbuild backend.",
            );
        }
        this.assertViteImportSupport("bun");
        const { bridge, artifacts, entryPoints } = this.prepareEntryPoints();
        const buildOptions = this.resolveBuildOptions();
        const allowedLoaders = new Set([
            "js",
            "jsx",
            "ts",
            "tsx",
            "json",
            "jsonc",
            "json5",
            "toml",
            "yaml",
            "xml",
            "file",
            "napi",
            "wasm",
            "text",
            "base64",
            "dataurl",
            "binary",
            "empty",
            "copy",
            "local-css",
            "global-css",
            "md",
            "css",
            "html",
        ]);
        const loaderMap: Record<string, string> = {
            ".txt": "text",
        };
        for (const [extension, loader] of Object.entries(buildOptions.loaders ?? {})) {
            if (!extension.startsWith(".")) {
                throw this.buildError(
                    "BUN_BUILD_INVALID_LOADER",
                    `Invalid Bun loader extension "${extension}": extensions must start with a dot.`,
                    'Use a dot-prefixed extension such as {".txt": "text"}.',
                );
            }
            if (!allowedLoaders.has(String(loader))) {
                throw this.buildError(
                    "BUN_BUILD_INVALID_LOADER",
                    `Unknown Bun loader "${loader}" for "${extension}".`,
                    "Use a supported loader: binary, base64, dataurl, copy, empty, local-css, global-css, file, text, json, wasm, etc.",
                );
            }
            loaderMap[extension] = String(loader);
        }
        const external = [
            "@protorians/*",
            "@sinclair/typebox",
            "amqplib",
            "argon2",
            "bcrypt",
            "class-validator",
            "commander",
            "dotenv",
            "esbuild",
            "redis",
            "reflect-metadata",
            ...(buildOptions.external ?? []),
        ];
        const sourcemap =
            buildOptions.sourcemap === "none"
                ? "none"
                : buildOptions.sourcemap === "inline"
                  ? "inline"
                  : buildOptions.sourcemap === "linked"
                    ? "linked"
                    : "external";

        const extraEntrypoints = [...(buildOptions.entrypoints ?? []), ...(buildOptions.entries ?? [])];
        for (const entrypoint of extraEntrypoints) {
            for (const matched of this.expandEntrypointGlob(entrypoint)) {
                const relative = path.relative(this.workdir, matched).split(path.sep).join("/");
                entryPoints.push({ in: matched, out: relative.replace(/\.[^.]+$/, "") });
            }
        }
        const outdir = buildOptions.outdir ? path.resolve(this.workdir, buildOptions.outdir) : this._out;
        if (!outdir) throw new Error("Application output not found");
        if (buildOptions.outdir) fs.mkdirSync(outdir, { recursive: true });

        const config: Record<string, any> = {
            entrypoints: entryPoints.map((entry) => entry.in),
            outdir,
            target: buildOptions.target ?? "bun",
            format: "esm",
            splitting: buildOptions.splitting !== false,
            sourcemap,
            minify: buildOptions.minify ?? false,
            external,
            naming: {
                entry: "[dir]/[name].mjs",
                chunk: "./chunk-[hash].mjs",
                asset: "./[name]-[hash].[ext]",
            },
            loader: loaderMap,
            ...(buildOptions.define ? { define: buildOptions.define } : {}),
            ...(buildOptions.drop ? { drop: buildOptions.drop } : {}),
            ...(buildOptions.cssTarget ? { cssTarget: buildOptions.cssTarget } : {}),
            ...(buildOptions.legalComments ? { legalComments: buildOptions.legalComments } : {}),
            ...(buildOptions.lineLimit ? { lineLimit: buildOptions.lineLimit } : {}),
            ...(buildOptions.tsconfigRaw ? { tsconfigRaw: buildOptions.tsconfigRaw } : {}),
            ...(buildOptions.preserveSymlinks !== undefined ? { preserveSymlinks: buildOptions.preserveSymlinks } : {}),
            ...(buildOptions.absPaths !== undefined ? { absPaths: buildOptions.absPaths ? ["code", "log"] : [] } : {}),
            ...(buildOptions.inputSourcemaps ? { inputSourcemaps: true } : {}),
            ...(buildOptions.allowOverwrite ? { allowOverwrite: true } : {}),
            ...((buildOptions as any).plugins ? { plugins: (buildOptions as any).plugins } : {}),
            throw: false,
        };
        if (buildOptions.keepNames) {
            config.minify =
                config.minify === true
                    ? { identifiers: true, syntax: true, whitespace: true, keepNames: true }
                    : { ...(typeof config.minify === "object" ? config.minify : {}), keepNames: true };
        }
        const jsx: Record<string, any> = {};
        if (buildOptions.jsxRuntime) {
            jsx.runtime =
                buildOptions.jsxRuntime === "classic"
                    ? "classic"
                    : buildOptions.jsxRuntime === "preserve"
                      ? "preserve"
                      : "automatic";
        }
        if (buildOptions.jsxFactory) jsx.factory = buildOptions.jsxFactory;
        if (buildOptions.jsxFragment) jsx.fragment = buildOptions.jsxFragment;
        if (buildOptions.jsxImportSource) jsx.importSource = buildOptions.jsxImportSource;
        if (Object.keys(jsx).length) config.jsx = jsx;
        if (buildOptions.development)
            config.define = { ...(config.define ?? {}), "process.env.NODE_ENV": JSON.stringify("development") };

        let result: any;
        try {
            result = await BunObject.build(config);
        } catch (error: any) {
            const logs = Array.isArray(error?.errors) ? error.errors : [];
            const formatted = this.formatBuildLogs(logs, buildOptions.absPaths === true);
            throw this.buildError(
                "BUILD_FAILED",
                `Bun build failed${formatted ? `:\n${formatted}` : `: ${error?.message ?? error}`}`,
                "Review the bundler diagnostics and adjust build options or imports.",
                { logs: logs.map((log: any) => ({ level: "error", message: log?.message ?? String(log) })) },
            );
        }

        const logs = Array.isArray(result?.logs) ? result.logs : [];
        const warnings = logs
            .filter((log: any) => log?.level === "warning" || log?.level !== "error")
            .map((log: any) => `${log?.level ?? "info"}: ${log?.message ?? String(log)}`);
        if (result?.success === false) {
            const formatted = this.formatBuildLogs(logs, buildOptions.absPaths === true);
            throw this.buildError(
                "BUILD_FAILED",
                `Bun build failed${formatted ? `:\n${formatted}` : ""}`,
                "Review the bundler diagnostics and adjust build options or imports.",
                {
                    logs: logs.map((log: any) => ({
                        level: log?.level ?? "error",
                        message: log?.message ?? String(log),
                    })),
                },
            );
        }
        if (warnings.length) {
            for (const warning of warnings) Logger.warn(`[build] ${warning}`);
        }

        if (!buildOptions.outdir) this.cleanStaleArtifacts(artifacts);
        this.buildResult = { backend: "bun", output: path.relative(this.workdir, outdir), warnings };
        if (bridge.file) Logger.log(LBadge.info("Bridge"), path.relative(this.workdir, bridge.file));
        return this;
    }

    /** Expand an entry point path or glob using Bun.Glob when available. */
    protected expandEntrypointGlob(pattern: string): string[] {
        const absolutePattern = path.isAbsolute(pattern) ? pattern : path.join(this.workdir, pattern);
        if (!/[*?[\]{}]/.test(pattern)) {
            return fs.existsSync(absolutePattern) ? [absolutePattern] : [absolutePattern];
        }
        const BunObject = (globalThis as any).Bun;
        if (typeof BunObject?.Glob !== "function") {
            throw this.buildError(
                "BUN_BUILD_GLOB_UNSUPPORTED",
                `Glob entry points require Bun.Glob (Bun >= 1.5): ${pattern}`,
                "Pass explicit entry point files or run the Bun backend with Bun >= 1.5.",
            );
        }
        const normalized = absolutePattern.split(path.sep).join("/");
        const glob = new BunObject.Glob(normalized);
        const matches = glob.scanSync({ cwd: "/", absolute: true }) as any;
        const files = typeof matches === "string" ? [] : ([...(matches ?? [])] as string[]);
        return files.filter((file) => fs.existsSync(file)).sort();
    }

    /** Report Vite-specific imports or reject them on unsupported backends. */
    protected assertViteImportSupport(backend: string): void {
        if (!this._source) return;
        const findings = scanViteImports(this.sourceFiles());
        if (!findings.length) return;
        const capabilities = detectRuntimeCapabilities();
        const diagnostics = diagnoseViteImports(findings, {
            backend,
            bun15: capabilities.isBun && capabilities.bun15,
            runtime: `${capabilities.name} ${capabilities.version}`.trim(),
        });
        const error = diagnostics.find((diagnostic) => diagnostic.severity === "error");
        if (error) {
            throw this.buildError(
                error.code,
                error.message,
                error.action ?? "Use a supported Bun 1.5 backend or pre-transform these imports.",
                { findings },
                error.file,
            );
        }
        for (const diagnostic of diagnostics) {
            Logger.debug(`[build] ${diagnostic.code}: ${diagnostic.message}`);
        }
    }

    protected formatBuildLogs(logs: any[], absolute = false): string {
        return logs
            .map((log: any) => {
                const level = String(log?.level ?? "error").toUpperCase();
                const position = log?.position;
                let location = "";
                if (position?.file) {
                    const file = absolute
                        ? position.file
                        : path.relative(this.workdir, position.file).split(path.sep).join("/");
                    location = `${file}${position.line ? `:${position.line}${position.column ? `:${position.column}` : ""}` : ""}: `;
                }
                return `${level}: ${location}${log?.message ?? String(log)}`;
            })
            .join("\n");
    }

    public async boot(): Promise<any> {
        if (!this.bootstrapper) throw new Error("Bootstrapper not found");

        let entry = this.bootstrapper;

        if (isNodeUsed) {
            const compiled = this.bootstrapperFile;
            if (!compiled) throw new Error("Bootstrapper file not found");
            const bridge = resolveBridgeSource(this.workdir);
            const bridgeCompiled = bridge.file ? path.join(this._out!, "artifacts.bridge.mjs") : null;
            // Development on Node uses the controlled restart, so the source
            // must be recompiled on every boot. Production reuses an existing
            // build; a missing file (or bridge/artifact output) triggers a
            // compile.
            const needsCompile =
                this.options.hmr ||
                !fs.existsSync(compiled) ||
                Boolean(bridgeCompiled && !fs.existsSync(bridgeCompiled)) ||
                this.missingArtifactOutputs() ||
                this.hasStaleArtifacts();
            if (needsCompile) await this.compile();
            else if (this.options.serve && !this.options.hmr) {
                const sourceTimestamp = this.latestSourceTimestamp();
                const outputTimestamp = this.buildOutputTimestamp();
                if (outputTimestamp && sourceTimestamp > outputTimestamp) {
                    Logger.warn(
                        `[build] Compiled output is older than the source tree. ` +
                            `Run \`raiton build\` before \`raiton start\` to avoid serving a stale application.`,
                    );
                }
            }
            entry = compiled;
        }

        if (!fs.existsSync(entry)) throw new Error(`Bootstrapper file "${entry}" does not exists`);

        // Direct source execution (Bun dev) relies on Bun's native support for
        // Vite import suffixes; older runtimes get an explicit diagnostic.
        if (!isNodeUsed && this._source) {
            const findings = scanViteImports(this.sourceFiles());
            if (findings.length) {
                const capabilities = detectRuntimeCapabilities();
                const support = capabilities.isBun && capabilities.bun15 ? { backend: "bun", bun15: true } : {};
                const diagnostics = diagnoseViteImports(findings, {
                    ...support,
                    bun15: capabilities.isBun && capabilities.bun15,
                    runtime: `${capabilities.name} ${capabilities.version}`.trim(),
                });
                const error = diagnostics.find((diagnostic) => diagnostic.severity === "error");
                if (error) {
                    throw this.buildError(
                        error.code,
                        error.message,
                        error.action ?? "Use Bun >= 1.5 or run a compiled build.",
                        { findings },
                        error.file,
                    );
                }
            }
        }

        if (this.options.check === true) {
            const buildOptions = this.resolveBuildOptions();
            await this.typecheck({ aot: buildOptions.aot === true, incremental: this.options.incrementalCheck });
        }

        const bootstrapper = await import(entry);
        if (!("default" in bootstrapper)) throw new Error('Bootstrapper not supported! Please export to "default"');

        const thread = new RaitonThread(this, { serve: this.options.serve, events: this.options.events });
        Raiton.thread = thread;
        const app = await bootstrapper.default(thread);

        if (!this.options.serve && this.options.compile !== false) await this.build(thread);

        return app;
    }
}

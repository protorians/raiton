import {RaitonConfig} from "./config/index.ts";
import path from "node:path";
import {RaitonDirectories} from "./directories.ts";
import fs, {WatchEventType} from "node:fs";
import type {BuilderConfigInterface, BuilderInterface, ThreadInterface,} from "../types/index.ts";
import {RaitonThread} from "./thread.ts";
import {Raiton} from "./raiton.ts";
import {ControllerBuilder} from "./controller/index.ts";
import {watch} from "node:fs";
import {LBadge, Logger} from "@protorians/logger";
import {Throwable} from "../framework/exceptions/index.ts";
import {Artifacts, HMR_CHANNELS, HmrChannel} from "../framework/artifacts.ts";
import {execSync, spawn, spawnSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {isNodeUsed} from "../bin/constants.ts";
import {invalidateManifest} from "../manifest/manifest.ts";
import {rotateDebugBuild} from "../debug/runtime.ts";
import {invalidateSourceCache} from "../debug/source.ts";
import {BridgeLoader} from "./bridge/loader.ts";
import {isSameFile, isWithin, resolveBridgeSource} from "./bridge/paths.ts";
import {BridgeError} from "./bridge/diagnostics.ts";

const SKIPPED_SOURCE_DIRECTORIES = new Set([
    'node_modules',
    'build',
    'dist',
    'coverage',
    'tests',
    'test',
    'benchmarks',
    'docs',
    'specs',
])

export class RaitonBuilder implements BuilderInterface {
    protected _source: string | null = null;
    protected _out: string | null = null;
    protected _bootstrapper: string | null = null;
    protected _bootstrapperFile: string | null = null;
    protected _compiledVersionNumber: number = 1;
    protected _watcher?: fs.FSWatcher;
    protected _bridgeWatcher?: fs.FSWatcher;


    constructor(
        public readonly workdir: string,
        public readonly options: BuilderConfigInterface = {},
    ) {

    }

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
        return this._bootstrapperFile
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
        const configuredBridge = resolveBridgeSource(this.workdir)
        const bridgePath = configuredBridge.file ?? configuredBridge.expected
        if (bridgePath && isSameFile(filename, bridgePath) && !fs.existsSync(filename)) {
            invalidateManifest()
            invalidateSourceCache()
            rotateDebugBuild()
            if (isNodeUsed) {
                Raiton.thread?.restart()
                return
            }
            return await BridgeLoader.reload({workdir: this.workdir, development: true})
        }

        if (!fs.existsSync(filename)) {
            const missingClassification = Artifacts.classify(filename)
            if (missingClassification?.channel === 'hmr:hook') {
                invalidateManifest()
                if (isNodeUsed) {
                    Raiton.thread?.restart()
                    return
                }
                Artifacts.unloadHookFile(filename)
            }
            return;
        }

        const bridge = resolveBridgeSource(this.workdir)
        if (bridge.file && isSameFile(filename, bridge.file)) {
            invalidateManifest()
            invalidateSourceCache()
            rotateDebugBuild()

            if (isNodeUsed) {
                Raiton.thread?.restart()
                return
            }

            const state = await BridgeLoader.reload({workdir: this.workdir, development: true})
            Logger.log(
                LBadge.debug('HMR'),
                `[bridge] ${path.relative(this.workdir, filename)} (${state.artifacts.length} artifact(s))`
            )
            return state
        }

        const classification = Artifacts.classify(filename)
        if (!classification) return

        // Any source change makes the cached inventory stale.
        invalidateManifest()
        invalidateSourceCache()
        rotateDebugBuild()

        // Sur Node, le rechargement d'artefacts TypeScript en mémoire n'est pas
        // possible (import() natif des fichiers .ts). On bascule alors sur le
        // redémarrage de processus via IPC RESTART géré par la commande `develop`.
        if (isNodeUsed) {
            Raiton.thread?.restart()
            return
        }

        const payload = {
            filename,
            timestamp: Date.now(),
            version: this._compiledVersionNumber,
            type,
            channel: classification.channel,
            artifactType: classification.artifactType,
        }

        Raiton.signals.dispatch(classification.channel as any, payload)
        return payload;
    }

    protected async parsing(): Promise<this> {
        if (typeof this._source != 'string') throw new Throwable('Application source not found');

        for (const filename of [...fs.readdirSync(this._source, {recursive: true})])
            await this.parse(path.join(this._source, String(filename)));

        return this;
    }

    protected watching(): this {
        if (typeof this._source != 'string') throw new Throwable('Application source not found');

        this._watcher = watch(this._source, {recursive: true}, (event, relativePath) => {
            if (this._source && relativePath) {
                this.parse(path.join(this._source, relativePath));
            }
        });

        // A configured bridge may live outside the source directory. Watch the
        // single file explicitly instead of widening the recursive scan.
        const bridge = resolveBridgeSource(this.workdir)
        if (bridge.file && !isWithin(this._source, bridge.file)) {
            try {
                this._bridgeWatcher = watch(bridge.file, (event) => {
                    this.parse(bridge.file!, event as WatchEventType).catch(error => {
                        Logger.error('[bridge] reload failed', error?.message ?? error)
                    })
                });
            } catch (error: any) {
                Logger.debug('[bridge] cannot watch bridge file', error?.message ?? error)
            }
        }

        return this;
    }

    protected async initialize(): Promise<this> {
        const rootDir = RaitonConfig.get('rootDir') || './';
        this._source = path.resolve(this.workdir, rootDir);
        this._out = path.resolve(this.workdir, RaitonDirectories.server(this.workdir));

        if (!fs.existsSync(this._source))
            throw new Error(`Source directory "${this._source}" does not exists`)

        if (!fs.existsSync(this._out))
            fs.mkdirSync(this._out, {recursive: true})


        this._bootstrapper = path.join(this._source, RaitonDirectories.bootstrapFile)
        this._bootstrapperFile = path.join(RaitonDirectories.server(this.workdir), RaitonDirectories.compiledBootstrapFile)

        return this;

    }

    public async prepare(): Promise<this> {
        await this.initialize()

        if (this.options.hmr && this.options.serve) {
            this.listenHmrDi()
            this.listenHmrController()
            this.listenHmrSocket()
            this.listenHmrMiddleware()
            this.listenHmrHook()
            this.listenHmrPlugin()
            this.listenHmrMcp()
            this.listenHmrScheduler()
            this.listenHmrEvent()
            this.listenHmrEventContract()
            this.listenHmrModule()
            this.listenHmrAgent()
            this.listenHmrKit()
            this.watching();
        }

        return this;
    }

    protected listenHmrDi(): void {
        Raiton.signals.listen(
            'hmr:di',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                Artifacts.reloadDi(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[di] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrController(): void {
        Raiton.signals.listen(
            'hmr:controller',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await ControllerBuilder.recompile(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[controller] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrSocket(): void {
        Raiton.signals.listen(
            'hmr:socket',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await ControllerBuilder.build({filename, version, timestamp})
                Logger.log(LBadge.debug('HMR'), `[socket] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrMiddleware(): void {
        Raiton.signals.listen(
            'hmr:middleware',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                Artifacts.reloadMiddleware(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[middleware] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrHook(): void {
        Raiton.signals.listen(
            'hmr:hook',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await Artifacts.reloadHook(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[hook] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrPlugin(): void {
        Raiton.signals.listen(
            'hmr:plugin',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                Artifacts.reloadPlugin(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[plugin] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrMcp(): void {
        Raiton.signals.listen(
            'hmr:mcp',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                Artifacts.reloadMcp(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[mcp] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrScheduler(): void {
        Raiton.signals.listen(
            'hmr:scheduler',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                Artifacts.reloadScheduler(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[scheduler] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrEvent(): void {
        Raiton.signals.listen(
            'hmr:event',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await Artifacts.reloadEvent(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[event] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrEventContract(): void {
        Raiton.signals.listen(
            'hmr:event-contract',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await Artifacts.reloadEventContract(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[event-contract] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrModule(): void {
        Raiton.signals.listen(
            'hmr:module',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await Artifacts.reloadModule(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[module] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrAgent(): void {
        Raiton.signals.listen(
            'hmr:agent',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await Artifacts.reloadAgent(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[agent] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected listenHmrKit(): void {
        Raiton.signals.listen(
            'hmr:kit',
            async ({filename, version, timestamp}) => {
                const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
                await Artifacts.reloadKit(imported, filename)
                Logger.log(LBadge.debug('HMR'), `[kit] ${path.relative(this.workdir, filename)}`)
            }
        )
    }

    protected async build(thread: ThreadInterface): Promise<this> {
        if (!this._source) throw new Error('Application source not found');
        if (!this._out) throw new Error('Application output not found');
        if (!this.bootstrapper) throw new Error('Bootstrapper not found')
        if (!this.bootstrapperFile) throw new Error('Bootstrapper file not found')

        const source = path.relative(this.workdir, this._source)
        const output = path.relative(this.workdir, this._out)

        Logger.log(LBadge.notice('Building'), 'application');
        Logger.log(LBadge.info('Source'), source);
        Logger.log(LBadge.info('Output'), output);

        await this.typecheck()
        await this.compile()
        await this.validateBridgeOutput()

        return this;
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
            entries = fs.readdirSync(directory, {withFileTypes: true});
        } catch {
            return;
        }
        for (const entry of entries) {
            const filename = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                if (entry.name.startsWith('.') || SKIPPED_SOURCE_DIRECTORIES.has(entry.name)) continue;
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
    protected artifactEntries(): Array<{in: string; out: string}> {
        if (!this._source || !this._out) return [];

        Artifacts.registerMany(
            ...Artifacts.defaultTypes,
            ...(RaitonConfig.get('artifacts')?.types ?? []),
        );

        const entries: Array<{in: string; out: string}> = [];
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
                    `"${path.relative(this._source, existing)}"`
                );
            }

            outputs.set(key, filename);
            entries.push({in: filename, out});
        }

        return entries;
    }

    /** True when a convention artifact has no compiled counterpart yet. */
    protected missingArtifactOutputs(): boolean {
        if (!this._out) return false;
        return this.artifactEntries().some(
            entry => !fs.existsSync(path.join(this._out!, `${entry.out}.mjs`))
        );
    }

    /** True when `.raiton/server` still contains a removed artifact entry. */
    protected hasStaleArtifacts(): boolean {
        if (!this._out || !fs.existsSync(this._out)) return false;

        const expected = new Set(
            this.artifactEntries().map(entry => path.resolve(this._out!, `${entry.out}.mjs`))
        );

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
            ...this.artifactEntries().map(entry => path.join(this._out!, `${entry.out}.mjs`)),
        ];
        const bridge = resolveBridgeSource(this.workdir);
        if (bridge.file) outputs.push(path.join(this._out, 'artifacts.bridge.mjs'));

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
    protected cleanStaleArtifacts(entries: Array<{in: string; out: string}>): void {
        if (!this._out || !fs.existsSync(this._out)) return;

        const expected = new Set(
            entries.map(entry => path.resolve(this._out!, `${entry.out}.mjs`))
        );

        for (const filename of this.sourceFiles(this._out)) {
            if (!Artifacts.classify(filename)) continue;
            const absolute = path.resolve(filename);
            if (expected.has(absolute)) continue;

            try {
                fs.rmSync(absolute, {force: true});
                if (fs.existsSync(`${absolute}.map`)) fs.rmSync(`${absolute}.map`, {force: true});
            } catch {
                // A failed cleanup must not hide the compilation result.
            }
        }
    }

    protected async typecheck(): Promise<this> {
        const tsconfigPath = path.join(this.workdir, 'tsconfig.json')
        if (!fs.existsSync(tsconfigPath)) return this

        try {
            execSync(`cd ${this.workdir} && npx tsc -p tsconfig.json --noEmit`, {
                stdio: this.options.json ? ['ignore', 'ignore', 'inherit'] : 'inherit',
            })
        } catch (e: any) {
            Logger.warn('TypeScript check reported errors', e?.message ?? e)
        }

        return this;
    }

    protected async compile(): Promise<this> {
        if (!this._source) throw new Error('Application source not found');
        if (!this._out) throw new Error('Application output not found');
        if (!this.bootstrapper) throw new Error('Bootstrapper not found')

        if (!this._bootstrapperFile) throw new Error('Bootstrapper file not found')

        const bridge = resolveBridgeSource(this.workdir)
        if (bridge.explicit && !bridge.file) {
            throw new BridgeError("BRIDGE_FILE_NOT_FOUND", {
                location: bridge.expected ?? this.workdir,
                entry: bridge.expected ?? undefined,
            })
        }

        const {build} = await import("esbuild")
        const shared = {
            bundle: true,
            platform: 'node' as const,
            format: 'esm' as const,
            target: 'node20',
            sourcemap: true,
            // `raiton` must be bundled: its package exports point to TypeScript
            // sources, which Node cannot execute. Runtime dependencies that
            // already ship JavaScript stay external.
            external: [
                '@protorians/*',
                '@sinclair/typebox',
                'amqplib',
                'argon2',
                'bcrypt',
                'class-validator',
                'commander',
                'dotenv',
                'esbuild',
                'redis',
                'reflect-metadata',
            ],
        }

        // Every convention artifact is its own entry point so the runtime scan
        // of `.raiton/server` can discover it. Code splitting keeps shared
        // modules (services, DTOs, framework state) in a single chunk instead
        // of duplicating classes across bundles.
        const artifacts = this.artifactEntries()
        const entryPoints = [
            {in: this.bootstrapper, out: 'main'},
            ...artifacts,
        ]

        if (bridge.file) entryPoints.push({in: bridge.file, out: 'artifacts.bridge'})

        await build({
            ...shared,
            splitting: true,
            entryPoints,
            outdir: this._out,
            outExtension: {'.js': '.mjs'},
        })

        this.cleanStaleArtifacts(artifacts)

        if (bridge.file) Logger.log(LBadge.info('Bridge'), path.relative(this.workdir, bridge.file));

        return this;
    }

    public async boot(): Promise<any> {
        if (!this.bootstrapper) throw new Error('Bootstrapper not found')

        let entry = this.bootstrapper

        if (isNodeUsed) {
            const compiled = this.bootstrapperFile
            if (!compiled) throw new Error('Bootstrapper file not found')
            const bridge = resolveBridgeSource(this.workdir)
            const bridgeCompiled = bridge.file
                ? path.join(this._out!, "artifacts.bridge.mjs")
                : null
            // Development on Node uses the controlled restart, so the source
            // must be recompiled on every boot. Production reuses an existing
            // build; a missing file (or bridge/artifact output) triggers a
            // compile.
            const needsCompile = this.options.hmr
                || !fs.existsSync(compiled)
                || Boolean(bridgeCompiled && !fs.existsSync(bridgeCompiled))
                || this.missingArtifactOutputs()
                || this.hasStaleArtifacts()
            if (needsCompile) await this.compile()
            else if (this.options.serve && !this.options.hmr) {
                const sourceTimestamp = this.latestSourceTimestamp()
                const outputTimestamp = this.buildOutputTimestamp()
                if (outputTimestamp && sourceTimestamp > outputTimestamp) {
                    Logger.warn(
                        `[build] Compiled output is older than the source tree. ` +
                        `Run \`raiton build\` before \`raiton start\` to avoid serving a stale application.`
                    )
                }
            }
            entry = compiled
        }

        if (!fs.existsSync(entry))
            throw new Error(`Bootstrapper file "${entry}" does not exists`)

        const bootstrapper = await import(entry);
        if (!('default' in bootstrapper))
            throw new Error('Bootstrapper not supported! Please export to "default"')

        const thread = new RaitonThread(this, {serve: this.options.serve, events: this.options.events})
        Raiton.thread = thread;
        const app = await bootstrapper.default(thread);

        if (!this.options.serve && this.options.compile !== false) await this.build(thread)

        return app;
    }

}

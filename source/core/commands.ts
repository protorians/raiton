import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {Command} from "commander";
import {Logger} from "@protorians/logger";
import {RaitonCommand} from "./command.ts";
import {isNodeUsed} from "../bin/constants.ts";

/**
 * Project commands live outside the generated build output so they can be
 * committed with the application. `harvest()` scans this directory after the
 * framework commands, which lets an application extend its own CLI.
 */
export const PROJECT_COMMANDS_DIRECTORY = path.join(".raiton", "cli", "commands");

/** Root manifest listing the `node_modules` packages that extend the CLI. */
const CLI_MANIFEST_STEM = "main.console";
export const PROJECT_CLI_MANIFEST = `${CLI_MANIFEST_STEM}.ts`;

const COMMAND_FILE_PATTERN = /\.command\.(?:[cm]?[jt]s)$/i;
const CLI_MODULE_EXTENSIONS = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"];

export interface ProjectCommandDefinition {
    name?: string;
    description?: string;
    register?: (cli: Command, workdir: string, appdir: string) => void;
    run?: (...args: any[]) => unknown;
}

export type RaitonCommandConstructor =
    new (cli: Command, workdir: string, appdir: string) => RaitonCommand;

export interface CliPackageReference {
    name: string;
    /** Optional explicit CLI entry, relative to the package root. */
    entry?: string;
}

export interface CliExtensionContext {
    cli: Command;
    workdir: string;
    appdir: string;
    package?: string;
}

/**
 * Shape exported by a project `main.console.ts` or by a package CLI entry.
 *
 * A project manifest mainly declares `packages`; a package entry usually
 * exports `commands` and may customize the CLI with `setup` or `register`.
 */
export interface CliExtensionDefinition {
    packages?: Array<string | CliPackageReference> | Record<string, string | { entry?: string } | boolean | null>;
    commands?: unknown[];
    setup?: (context: CliExtensionContext) => void | Promise<void>;
    register?: (cli: Command, context: CliExtensionContext) => void | Promise<void>;
}

/** Identity helper that gives `main.console.ts` files a typed, discoverable shape. */
export function defineCli<T extends CliExtensionDefinition>(definition: T): T {
    return definition;
}

/**
 * Adapts the legacy plain-object command format (`{name, description, run}`)
 * to the class-based `RaitonCommand` lifecycle.
 */
class InlineProjectCommand extends RaitonCommand {
    public constructor(
        cli: Command,
        workdir: string,
        appdir: string,
        private readonly definition: ProjectCommandDefinition,
    ) {
        super(cli, workdir, appdir);
    }

    public register(): void {
        if (typeof this.definition.register === "function") {
            this.definition.register(this.cli, this.workdir, this.appdir);
            return;
        }

        if (!this.definition.name) {
            throw new Error(
                "A project command without register() must declare a name " +
                "(or extend RaitonCommand and implement register()).",
            );
        }

        const command = this.cli
            .command(this.definition.name)
            .description(this.definition.description ?? "");

        if (typeof this.definition.run === "function") {
            command.action(async (...args: any[]) => {
                await this.definition.run!(...args);
            });
        }
    }
}

export class RaitonCommands {

    public readonly stack: Set<RaitonCommand> = new Set();

    constructor(
        public readonly cli: Command,
        public readonly appdir: string,
        public readonly workdir: string
    ) {
    }

    /** Absolute directory scanned for application-owned commands. */
    public get projectCommandsDirectory(): string {
        return path.join(this.workdir, PROJECT_COMMANDS_DIRECTORY);
    }

    /** Absolute path of the project CLI manifest, when present. */
    public get projectCliManifest(): string | null {
        for (const directory of [this.workdir, path.join(this.workdir, "source")]) {
            const manifest = this.findConventionModule(directory, CLI_MANIFEST_STEM);
            if (manifest) return manifest;
        }

        return null;
    }

    public async harvest(): Promise<void> {
        await this.harvestFrameworkCommands();
        await this.harvestProjectCommands();
        await this.harvestCliManifest();
    }

    /** Register the framework's own commands before project extensions. */
    protected async harvestFrameworkCommands(): Promise<void> {
        const dir = path.join(this.appdir, 'commands');

        if (fs.existsSync(dir)) {
            for (const file of this.commandFiles(dir)) {
                const filepath = path.join(dir, file);
                const mod = await import(filepath);
                this.registerCommand(mod.default, filepath);
            }

            return;
        }

        const {RaitonCommandsRegistry} = await import("../bin/commands.registry.ts");

        for (const constructor of RaitonCommandsRegistry) {
            this.registerCommand(constructor, constructor.name);
        }
    }

    /**
     * Load `*.command.ts` files from `<project>/.raiton/cli/commands`.
     * Missing directories are valid: most projects never add a custom command.
     */
    protected async harvestProjectCommands(): Promise<void> {
        const dir = this.projectCommandsDirectory;
        if (!fs.existsSync(dir)) return;

        for (const file of this.commandFiles(dir)) {
            const filepath = path.join(dir, file);

            try {
                const mod = await this.importCliModule(filepath);
                const exported = mod?.default ?? mod?.command ?? mod;
                this.registerCommand(exported, filepath);
            } catch (error: any) {
                Logger.error(
                    `Failed to load project command "${file}": ${error?.message ?? error}`,
                );
                throw error;
            }
        }
    }

    /**
     * Read the project `main.console.ts` manifest, then load the CLI entry of every
     * package it lists from `node_modules`.
     */
    protected async harvestCliManifest(): Promise<void> {
        const manifest = this.projectCliManifest;
        if (!manifest) return;

        let mod: any;
        try {
            mod = await this.importCliModule(manifest);
        } catch (error: any) {
            Logger.error(
                `Failed to load CLI manifest "${path.basename(manifest)}": ${error?.message ?? error}`,
            );
            throw error;
        }

        const exported = mod?.default ?? mod;
        const references = this.packageReferences(exported);
        const loaded = new Set<string>();

        // A manifest may also add its own commands or customize the root CLI.
        await this.applyCliExtension(exported, {source: manifest});

        for (const reference of references) {
            if (loaded.has(reference.name)) continue;
            loaded.add(reference.name);

            try {
                const resolved = this.resolveCliPackage(reference);
                const packageModule = await this.importCliModule(resolved.entry);
                const packageExport = packageModule?.default ?? packageModule;
                await this.applyCliExtension(packageExport, {
                    source: resolved.entry,
                    package: resolved.name,
                });
            } catch (error: any) {
                Logger.error(
                    `Failed to load CLI package "${reference.name}": ${error?.message ?? error}`,
                );
                throw error;
            }
        }
    }

    /** Normalize `packages` arrays and maps from a `main.console.ts` export. */
    protected packageReferences(exported: unknown): CliPackageReference[] {
        let value: unknown = exported;

        if (exported && typeof exported === "object" && !Array.isArray(exported) && "packages" in exported) {
            value = (exported as CliExtensionDefinition).packages;
        }

        if (Array.isArray(value)) {
            return value.flatMap(item => {
                if (typeof item === "string") return [{name: item}];
                if (item && typeof item === "object" && typeof (item as any).name === "string") {
                    return [{
                        name: (item as any).name,
                        entry: typeof (item as any).entry === "string" ? (item as any).entry : undefined,
                    }];
                }
                return [];
            });
        }

        if (value && typeof value === "object") {
            return Object.entries(value).flatMap(([name, config]) => {
                if (config === false || config === null) return [];
                if (typeof config === "string") return [{name, entry: config}];
                if (config === true || config === undefined) return [{name}];
                if (typeof config === "object" && typeof (config as any).entry === "string") {
                    return [{name, entry: (config as any).entry}];
                }
                return [{name}];
            });
        }

        return [];
    }

    /** Resolve an explicitly listed package and its CLI entry point. */
    protected resolveCliPackage(reference: CliPackageReference): {
        name: string;
        root: string;
        entry: string;
        packageJson: any;
    } {
        const packageJsonFile = this.resolvePackageJson(reference.name);
        if (!packageJsonFile) {
            throw new Error(
                `CLI package "${reference.name}" was not found in node_modules. ` +
                `Install it or remove it from main.console.ts.`,
            );
        }

        let packageJson: any = {};
        try {
            packageJson = JSON.parse(fs.readFileSync(packageJsonFile, "utf-8"));
        } catch (error: any) {
            throw new Error(`Cannot read ${reference.name}/package.json: ${error?.message ?? error}`);
        }

        const root = path.dirname(packageJsonFile);
        let entry = reference.entry;

        if (!entry) {
            const field = packageJson?.raiton?.cli;
            entry = typeof field === "string"
                ? field
                : typeof field?.entry === "string"
                    ? field.entry
                    : undefined;
        }

        if (!entry) {
            entry = this.exportTarget(packageJson?.exports?.["./cli"]) ?? undefined;
        }

        if (!entry) {
            entry = this.findConventionModule(root, CLI_MANIFEST_STEM) ?? undefined;
        }

        if (!entry) {
            throw new Error(
                `${reference.name} does not expose a CLI entry. ` +
                `Add main.console.ts at its root, package.json#raiton.cli, ` +
                `or a "./cli" export.`,
            );
        }

        const absolute = path.isAbsolute(entry) ? entry : path.resolve(root, entry);
        const file = this.resolveModuleFile(absolute);
        if (!file) {
            throw new Error(`CLI entry for "${reference.name}" was not found: ${absolute}`);
        }

        return {name: reference.name, root, entry: file, packageJson};
    }

    protected resolvePackageJson(name: string): string | null {
        const direct = path.join(this.workdir, "node_modules", ...name.split("/"), "package.json");
        if (fs.existsSync(direct)) return direct;

        try {
            const requireFromProject = createRequire(path.join(this.workdir, "package.json"));
            return requireFromProject.resolve(`${name}/package.json`);
        } catch {
            return null;
        }
    }

    protected exportTarget(value: unknown): string | null {
        if (typeof value === "string") return value;
        if (!value || typeof value !== "object") return null;

        for (const key of ["import", "default", "node", "require"]) {
            if (key in value) {
                const nested = this.exportTarget((value as any)[key]);
                if (nested) return nested;
            }
        }

        return null;
    }

    protected findConventionModule(directory: string, stem: string): string | null {
        return this.resolveModuleFile(path.join(directory, stem));
    }

    protected resolveModuleFile(base: string): string | null {
        const candidates = [base, ...CLI_MODULE_EXTENSIONS.map(extension => `${base}${extension}`)];

        if (!path.extname(base)) {
            candidates.push(...CLI_MODULE_EXTENSIONS.map(extension => path.join(base, `index${extension}`)));
        }

        for (const candidate of candidates) {
            try {
                if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
            } catch {
                // Ignore unreadable candidates.
            }
        }

        return null;
    }

    /** Apply a command list, a package extension object or a setup function. */
    protected async applyCliExtension(
        candidate: unknown,
        options: {source: string; package?: string},
    ): Promise<void> {
        if (!candidate) return;

        if (Array.isArray(candidate)) {
            for (const item of candidate) {
                await this.applyCliExtension(item, options);
            }
            return;
        }

        if (typeof candidate === "function") {
            const prototype = (candidate as any).prototype;
            const isCommandClass = prototype
                && (typeof prototype.register === "function" || typeof prototype.construct === "function");

            if (isCommandClass) {
                this.registerCommand(candidate, options.source);
                return;
            }

            await (candidate as (cli: Command, context: CliExtensionContext) => unknown)(
                this.cli,
                this.cliContext(options.package),
            );
            return;
        }

        if (typeof candidate !== "object") return;

        const definition = candidate as CliExtensionDefinition & ProjectCommandDefinition;
        const context = this.cliContext(options.package);

        if (Array.isArray(definition.commands)) {
            if (typeof definition.setup === "function") await definition.setup(context);
            if (typeof definition.register === "function") await definition.register(this.cli, context);

            for (const command of definition.commands) {
                await this.applyCliExtension(command, options);
            }
            return;
        }

        if (typeof definition.setup === "function") await definition.setup(context);

        if (
            typeof definition.name === "string"
            || typeof definition.run === "function"
            || typeof definition.register === "function"
        ) {
            this.registerCommand(definition, options.source);
        }
    }

    protected cliContext(packageName?: string): CliExtensionContext {
        return {
            cli: this.cli,
            workdir: this.workdir,
            appdir: this.appdir,
            ...(packageName ? {package: packageName} : {}),
        };
    }

    protected async importCliModule(filepath: string): Promise<any> {
        if (!isNodeUsed) {
            return import(pathToFileURL(filepath).href);
        }

        return import(await this.compileCliModule(filepath));
    }

    /**
     * Node.js cannot import TypeScript directly. Bundle the module (and its
     * local imports) with esbuild while keeping `raiton/*` and third-party
     * packages resolvable at runtime.
     */
    protected async compileCliModule(filepath: string): Promise<string> {
        const {build} = await import("esbuild");
        const cacheDirectory = path.join(this.workdir, "node_modules", ".cache", "raiton", "cli");
        fs.mkdirSync(cacheDirectory, {recursive: true});

        const hash = createHash("sha1").update(filepath).digest("hex").slice(0, 12);
        const basename = path.basename(filepath).replace(/[^a-zA-Z0-9._-]+/g, "-");
        // Rebuild on every CLI run: the module may import local project files
        // that changed since the previous invocation.
        const output = path.join(cacheDirectory, `${basename}.${hash}.mjs`);

        const resolveRaitonModule = this.raitonModuleResolver();

        await build({
            entryPoints: [filepath],
            outfile: output,
            bundle: true,
            platform: "node",
            format: "esm",
            target: "node18",
            allowOverwrite: true,
            logLevel: "silent",
            plugins: [{
                name: "raiton-cli-extension",
                setup: builder => {
                    builder.onResolve({filter: /^[^./\\]/}, args => {
                        if (path.isAbsolute(args.path)) return null;

                        const resolved = resolveRaitonModule(args.path);
                        if (resolved) return {path: resolved};

                        // Keep third-party packages external, but pin the
                        // resolved file so pnpm-style layouts keep working.
                        const external = this.resolveExternalModule(args.path, args.importer);
                        if (external) return {path: external, external: true};

                        return {external: true};
                    });
                },
            }],
        });

        return pathToFileURL(output).href;
    }

    /** Resolve third-party imports from the importing file, project, then framework. */
    protected resolveExternalModule(specifier: string, importer?: string): string | null {
        const roots = [
            ...(importer ? [path.dirname(importer)] : []),
            this.workdir,
            this.appdir,
        ];

        for (const root of roots) {
            try {
                return createRequire(path.join(root, "package.json")).resolve(specifier);
            } catch {
                // Try the next resolution root.
            }
        }

        return null;
    }

    /** Resolve `raiton` subpath imports to the framework sources. */
    protected raitonModuleResolver(): (specifier: string) => string | null {
        let identifier = "raiton";

        try {
            const pkg = JSON.parse(fs.readFileSync(path.join(this.appdir, "package.json"), "utf-8"));
            identifier = pkg.name || identifier;
        } catch {
            // The framework package may not expose a readable package.json.
        }

        const requireFromApp = createRequire(path.join(this.appdir, "package.json"));

        return (specifier: string) => {
            if (specifier !== identifier && !specifier.startsWith(`${identifier}/`)) {
                return null;
            }

            try {
                return requireFromApp.resolve(specifier);
            } catch {
                return null;
            }
        };
    }

    protected commandFiles(directory: string): string[] {
        return fs.readdirSync(directory)
            .filter(file => !file.startsWith('~'))
            .filter(file => !file.endsWith('.d.ts'))
            .filter(file => COMMAND_FILE_PATTERN.test(file))
            .filter(file => {
                try {
                    return fs.statSync(path.join(directory, file)).isFile();
                } catch {
                    return false;
                }
            })
            .sort();
    }

    protected registerCommand(candidate: unknown, source: string): void {
        const capability = this.instantiate(candidate, source);

        if (!capability || typeof capability.register !== "function") {
            throw new Error(
                `Invalid command "${source}": expected a RaitonCommand subclass ` +
                "or an object exposing a register() or run() method.",
            );
        }

        capability.register();
        this.stack.add(capability);
    }

    protected instantiate(candidate: unknown, source: string): RaitonCommand | null {
        if (typeof candidate === "function") {
            return new (candidate as RaitonCommandConstructor)(
                this.cli,
                this.workdir,
                this.appdir,
            );
        }

        if (candidate && typeof candidate === "object") {
            return new InlineProjectCommand(
                this.cli,
                this.workdir,
                this.appdir,
                candidate as ProjectCommandDefinition,
            );
        }

        throw new Error(
            `Invalid command "${source}": the default export must be a class or an object.`,
        );
    }
}

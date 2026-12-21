import { WatchEventType } from "node:fs";
import type { HmrChannel } from "../framework/artifacts.ts";
import type { BuildConfigInterface } from "./config.ts";

export interface StartCommandOptionsInterface {
    develop?: boolean;
    json?: boolean;
    /** Run the typecheck preflight before listening. */
    check?: boolean;
    /** Start without an HTTP server, consuming events only. */
    worker?: boolean;
    /** Block eval/new Function in the runtime. */
    disallowCodeGeneration?: boolean | "strict";
    /** Start in development mode explicitly. */
    development?: boolean;
    /** Explicit production mode (overrides NODE_ENV). */
    production?: boolean;
    /** Allow AOT dynamic discovery when starting a compiled workflow. */
    allowCodeFromDisk?: boolean;
}

export interface DevelopCommandOptionsInterface {
    json?: boolean;
    check?: boolean;
}

export interface BuildCommandOptionsInterface {
    develop?: boolean;
    bootstrap?: boolean;
    json?: boolean;
    /** Typecheck preflight before writing files. */
    check?: boolean;
    /** Check whether a command supports `--check` / `--no-check`. */
    noCheck?: boolean;
    /** Bundler backend override. */
    backend?: "esbuild" | "bun";
    /** Compile a standalone AOT executable. */
    compile?: boolean;
    /** Alias for --compile. */
    aot?: boolean;
    trim?: boolean;
    outfile?: string;
    outdir?: string;
    explain?: string | boolean;
    sourcemap?: string;
    obfuscate?: boolean;
    assets?: string[];
    "aot-allow-code-from-disk"?: boolean;
    allowCodeFromDisk?: boolean;
    "no-compile-runtime"?: boolean;
    noCompileRuntime?: boolean;
    /** Commander negated form of --no-compile-runtime. */
    compileRuntime?: boolean;
    /** Commander negated form of --no-follow-imports. */
    followImports?: boolean;
    "aot-order"?: string | string[];
    "compile-autoload-bunfig"?: boolean;
    "disallow-code-generation-from-strings"?: string | boolean;
    disallowCodeGeneration?: boolean | "strict";
    archive?: string | boolean;
    dts?: boolean;
    library?: boolean;
    /** Library/declaration entry points (repeatable). */
    entry?: string[];
    development?: boolean;
    production?: boolean;
}

export interface BuilderConfigInterface {
    serve?: boolean;
    hmr?: boolean;
    /**
     * Compile/typecheck when booting without serving. CLI introspection sets
     * this to `false` so `inspect` and `doctor` never run a build.
     */
    compile?: boolean;
    /** Start the event runtime in worker mode (no HTTP server). */
    events?: boolean;
    /**
     * Keep stdout reserved for machine-readable lifecycle events: child
     * processes write to stderr instead of the inherited stdout.
     */
    json?: boolean;
    /** Explicit development/production override passed to Bun.serve(). */
    development?: boolean;
    /** Run the typecheck preflight before writing files or listening. */
    check?: boolean;
    /** Incremental typecheck (Bun `bun check -i`). */
    incrementalCheck?: boolean;
    /** Limit typecheck to named entry files (`--no-follow-imports`). */
    noFollowImports?: boolean;
    /** Build options merged over `raiton.config.ts#build`. */
    build?: BuildConfigInterface;
}

export type BuilderBootCallableType = (builder: BuilderInterface) => Promise<void>;

export interface BuilderInterface {
    readonly workdir: string;
    readonly options: BuilderConfigInterface;
    // readonly signal: ISignalStack<BuilderSignalMap>;

    // get context(): BuildContext<BuildOptions> | null;

    get source(): string | null;

    get out(): string | null;

    get bootstrapper(): string | null;

    get bootstrapperFile(): string | null;

    // get baseConfig(): BuildOptions;

    prepare(): Promise<this>;

    boot(): Promise<any>;

    /** Release watchers and other long-lived handles so the process can exit. */
    close?(): void;

    // start(callable?: BuilderBootCallable): Promise<this>;
}

export interface BuilderHMRDeclarationInterface {
    filename: string;
    timestamp?: number;
    version?: number;
    type?: WatchEventType;
    channel?: HmrChannel;
    artifactType?: string;
}

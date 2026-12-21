import { WatchEventType } from "node:fs";
import type { HmrChannel } from "../framework/artifacts.ts";

export interface StartCommandOptionsInterface {
    develop?: boolean;
    json?: boolean;
    /** Start without an HTTP server, consuming events only. */
    worker?: boolean;
}

export interface DevelopCommandOptionsInterface {
    json?: boolean;
}

export interface BuildCommandOptionsInterface {
    develop?: boolean;
    bootstrap?: boolean;
    json?: boolean;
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

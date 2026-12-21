import path from "node:path";
import { Raiton, RaitonBuilder, RaitonCommand } from "../core/index.ts";
import { LBadge, Logger } from "@protorians/logger";
import type { BuildCommandOptionsInterface } from "../types/index.ts";
import { CliError, ExitCode, jsonEventStream, fail } from "../bin/cli-output.ts";
import { asCliError } from "./debug.shared.ts";
import { applicationUrls } from "../bin/project-utils.ts";
import { docsUrl } from "../docs.ts";

/** Turn the runtime's raw bind error into an actionable CLI diagnostic. */
function listenError(error: unknown): CliError | null {
    const message = error instanceof Error ? error.message : String(error);
    if (!/EADDRINUSE|address already in use|Is port \d+ in use/i.test(message)) return null;

    const port = Raiton.thread?.application?.config?.port;
    const target = port ? `port ${port}` : "the configured port";
    return new CliError(`Cannot start the server: ${target} is already in use.`, {
        code: "PORT_IN_USE",
        hint: port
            ? `Stop the process listening on ${target}, or change the port in raiton.config.ts (or your bootstrapper).`
            : "Stop the process using the port or change the configured port.",
        docsUrl: docsUrl("user-guide/config.md"),
        details: port ? { port } : undefined,
        exitCode: ExitCode.PREREQUISITE_MISSING,
    });
}

function parseCodeGenerationOption(value: unknown): boolean | "strict" {
    if (value === undefined) return true;
    if (value === true || value === false) return value;
    const normalized = String(value).toLowerCase();
    if (normalized === "strict") return "strict";
    if (normalized === "false" || normalized === "0") return false;
    return true;
}

export default class BuildCommand extends RaitonCommand {
    public readonly name: string = "build";
    public readonly description: string = "Build the application";

    public register(): void {
        this.cli
            .command(this.name)
            .alias("b")
            .description("Build the application")
            .option("--develop, -d", "Build in development mode")
            .option("--development", "Explicit development build")
            .option("--production", "Explicit production build")
            .option("--bootstrap, -b", "Boot the application without compiling")
            .option("--check", "Run the typecheck preflight before building")
            .option("--no-check", "Skip the typecheck preflight")
            .option("--incremental", "Use incremental typechecking (bun check -i)")
            .option("--no-follow-imports", "Check only the named entry points")
            .option("--backend <backend>", "Bundler backend: esbuild (default) or bun")
            .option("--compile", "Compile a standalone executable")
            .option("--aot", "Compile a standalone AOT executable (alias of --compile)")
            .option("--trim", "Trim unused runtime APIs (with --compile)")
            .option("--outfile <file>", "Executable or build output file")
            .option("--outdir <dir>", "Build output directory")
            .option("--explain [profile]", "Explain AOT slow paths (trim, json, guards, allocations)")
            .option("--sourcemap <mode>", "Sourcemap mode: none, inline, external or linked")
            .option("--obfuscate", "Obfuscate AOT function names")
            .option(
                "--asset <path>",
                "Embed an asset in the executable",
                (value: string, previous: string[]) => [...(previous ?? []), value],
                [],
            )
            .option("--aot-allow-code-from-disk", "Allow AOT imports/requires from disk at runtime")
            .option("--no-compile-runtime", "Write an AOT program without the Bun runtime")
            .option(
                "--aot-order <files>",
                "AOT code layout order file(s), comma-separated",
                (value: string, previous: string[]) => [...(previous ?? []), ...value.split(",").filter(Boolean)],
                [],
            )
            .option("--compile-autoload-bunfig", "Autoload bunfig.toml in the compiled executable")
            .option(
                "--disallow-code-generation-from-strings [mode]",
                "Block eval/new Function in the compiled executable (true or strict)",
            )
            .option("--archive [format]", "Also create a zip, tar or tar.gz archive of the build output")
            .option("--dts", "Generate declaration files (bun build --dts)")
            .option("--library", "Build a publishable library (JS + declarations)")
            .option(
                "--entry <file>",
                "Library/declaration entry point (repeatable)",
                (value: string, previous: string[]) => [...(previous ?? []), value],
                [],
            )
            .option("--json", "Emit newline-delimited JSON lifecycle events")
            .action((options: BuildCommandOptionsInterface) =>
                this.run(options).catch((error) => fail(error, options.json)),
            );
    }

    protected async run(options: BuildCommandOptionsInterface): Promise<void> {
        const stream = options.json ? jsonEventStream() : undefined;
        let keepStream = false;
        let builder: RaitonBuilder | undefined;
        try {
            if (options.develop) Logger.warn(LBadge.log("Dev Mode"));

            const backend = options.backend;
            if (backend && !["esbuild", "bun"].includes(backend)) {
                throw new CliError(`Unknown build backend: ${backend}`, {
                    code: "INVALID_OPTION",
                    hint: "Use --backend esbuild (default) or --backend bun.",
                    docsUrl: docsUrl("user-guide/build.md"),
                    exitCode: ExitCode.USAGE,
                });
            }
            if (options.trim && !options.compile && !options.aot) {
                throw new CliError("--trim requires --compile or --aot", {
                    code: "INVALID_OPTION",
                    hint: "Pass --compile alongside --trim.",
                    exitCode: ExitCode.USAGE,
                });
            }
            if (options.sourcemap && !["none", "inline", "external", "linked"].includes(options.sourcemap)) {
                throw new CliError(`Invalid sourcemap mode: ${options.sourcemap}`, {
                    code: "INVALID_OPTION",
                    hint: "Use none, inline, external or linked.",
                    exitCode: ExitCode.USAGE,
                });
            }
            if (options.archive !== undefined && options.archive !== true) {
                const format = String(options.archive);
                if (!["zip", "tar", "tar.gz"].includes(format)) {
                    throw new CliError(`Unsupported archive format: ${format}`, {
                        code: "INVALID_OPTION",
                        hint: "Use --archive zip, --archive tar or --archive tar.gz.",
                        exitCode: ExitCode.USAGE,
                    });
                }
            }
            const development =
                options.develop === true || options.development === true
                    ? true
                    : options.production === true
                      ? false
                      : undefined;
            const compileExecutable = options.compile === true || options.aot === true;
            const buildOptions: any = {
                ...(backend ? { backend } : {}),
                ...(compileExecutable ? { aot: true } : {}),
                ...(options.trim ? { trim: true } : {}),
                ...(options.outfile ? { outfile: options.outfile } : {}),
                ...(options.outdir ? { outdir: options.outdir } : {}),
                ...(options.explain !== undefined
                    ? { explain: options.explain === true ? true : options.explain }
                    : {}),
                ...(options.sourcemap ? { sourcemap: options.sourcemap } : {}),
                ...(options.obfuscate ? { obfuscate: true } : {}),
                ...(options.assets?.length ? { assets: options.assets } : {}),
                ...(options["aot-allow-code-from-disk"] || options.allowCodeFromDisk
                    ? { allowCodeFromDisk: true }
                    : {}),
                ...(options["no-compile-runtime"] ||
                options.noCompileRuntime ||
                (options as any).compileRuntime === false
                    ? { noCompileRuntime: true }
                    : {}),
                ...(options["aot-order"]?.length ? { aotOrder: options["aot-order"] } : {}),
                ...(options["compile-autoload-bunfig"] ? { autoloadBunfig: true } : {}),
                ...(options["disallow-code-generation-from-strings"] !== undefined
                    ? {
                          disallowCodeGeneration: parseCodeGenerationOption(
                              options["disallow-code-generation-from-strings"],
                          ),
                      }
                    : options.disallowCodeGeneration !== undefined
                      ? { disallowCodeGeneration: options.disallowCodeGeneration }
                      : {}),
                ...(options.archive ? { archive: options.archive === true ? "tar.gz" : options.archive } : {}),
                ...(development !== undefined ? { development } : {}),
                ...(options.library ? { library: true } : {}),
                ...(options.dts ? { dts: true } : {}),
                ...((options as any).entry?.length ? { entrypoints: (options as any).entry } : {}),
            };

            builder = new RaitonBuilder(this.workdir, {
                serve: options.develop === true || options.development === true,
                hmr: options.develop === true,
                // `--bootstrap` boots the application without compiling it.
                compile: !options.bootstrap && !options.library && !options.dts,
                json: options.json === true,
                check: options.check,
                incrementalCheck: (options as any).incremental === true,
                noFollowImports: (options as any).noFollowImports === true || (options as any).followImports === false,
                development,
                build: buildOptions,
            });

            if (options.library || options.dts) {
                await builder.prepare();
                const result = await builder.buildDeclarations({
                    library: options.library === true,
                    outdir: options.outdir ?? buildOptions.outdir,
                    entry: (options as any).entry?.length
                        ? (options as any).entry
                        : buildOptions.entrypoints?.length
                          ? buildOptions.entrypoints
                          : undefined,
                });
                stream?.emit({
                    event: "built",
                    command: "build",
                    mode: options.library ? "library" : "dts",
                    output: path.relative(this.workdir, result.outdir),
                });
                return;
            }

            stream?.emit({
                event: "starting",
                command: "build",
                mode: options.develop ? "develop" : "production",
                bootstrap: options.bootstrap === true,
            });

            await builder.prepare();
            await builder.boot();

            if (options.develop) {
                // Serving process: keep stdout reserved for future events and
                // send framework logs to stderr for the whole lifetime.
                const urls = applicationUrls(Raiton.thread?.application?.config);
                stream?.emit({ event: "ready", command: "build", mode: "develop", ...urls });
                keepStream = true;
            } else {
                stream?.emit({
                    event: "built",
                    command: "build",
                    mode: "production",
                    output: builder.out ? path.relative(this.workdir, builder.out) : null,
                    bootstrapper: builder.bootstrapper ? path.relative(this.workdir, builder.bootstrapper) : null,
                    ...(builder.buildResult
                        ? { backend: builder.buildResult.backend, warnings: builder.buildResult.warnings }
                        : {}),
                    ...(builder.aotResult
                        ? {
                              aot: {
                                  outfile: builder.aotResult.outfile,
                                  bytes: builder.aotResult.bytes,
                                  ...(builder.aotResult.explain ? { explain: builder.aotResult.explain } : {}),
                              },
                          }
                        : {}),
                });
            }
        } catch (error) {
            // Development mode opens watchers before boot. A failed boot must
            // release them or the CLI keeps running with no usable server.
            builder?.close();
            stream?.restore();
            const normalized = listenError(error) ?? error;
            throw asCliError(normalized);
        } finally {
            if (!keepStream) stream?.restore();
        }
    }
}

import { RaitonBuilder, RaitonCommand } from "../core/index.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print, silenceStdout } from "../bin/cli-output.ts";
import { detectRuntimeCapabilities } from "../framework/runtime/capabilities.ts";
import { asCliError } from "./debug.shared.ts";
import { docsUrl } from "../docs.ts";

interface CheckOptions {
    aot?: boolean;
    incremental?: boolean;
    noFollowImports?: boolean;
    followImports?: boolean;
    explain?: string | boolean;
    json?: boolean;
}

/** Typecheck preflight command (`bun check --no-script` on Bun >= 1.5). */
export default class CheckCommand extends RaitonCommand {
    public readonly name = "check";
    public readonly description = "Typecheck the project before build or start";

    public register(): void {
        this.cli
            .command(this.name)
            .description(this.description)
            .option("--aot", "Also report AOT compilation errors (bun check --aot)")
            .option("--incremental, -i", "Save and reuse typecheck results")
            .option("--no-follow-imports", "Only report errors of named files")
            .option("--explain [profile]", "Explain AOT slow paths (trim, guards, json, allocations)")
            .option("--json", "Emit one JSON document on stdout")
            .action((options: CheckOptions) => this.action(options));
    }

    private async action(options: CheckOptions): Promise<void> {
        const json = options.json === true;
        const started = Date.now();
        const noFollowImports = options.noFollowImports === true || options.followImports === false;
        try {
            const run = async () => {
                const builder = new RaitonBuilder(this.workdir, {
                    json,
                    incrementalCheck: options.incremental === true,
                    noFollowImports,
                });
                await builder.typecheck({
                    aot: options.aot === true,
                    incremental: options.incremental === true,
                    noFollowImports,
                    explain: options.explain,
                });
                const capabilities = detectRuntimeCapabilities();
                return {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    ok: true,
                    durationMs: Date.now() - started,
                    runtime: {
                        name: capabilities.name,
                        version: capabilities.version,
                        checker: capabilities.bun15 ? "bun-check" : "tsc",
                    },
                    aot: options.aot === true,
                };
            };
            const result = json ? await silenceStdout(run) : await run();
            if (json) print(result, true);
            else print(`Typecheck passed (${result.runtime.checker}, ${result.durationMs}ms).`);
        } catch (error) {
            fail(asCliError(error), json);
        }
    }
}

export function checkUnsupportedRuntimeError(): CliError {
    return new CliError("Typechecking is unavailable on this runtime.", {
        code: "TYPECHECK_UNAVAILABLE",
        hint: "Install TypeScript or run with Bun >= 1.5.",
        docsUrl: docsUrl("user-guide/bun-1.5.md"),
        exitCode: ExitCode.DIAGNOSTIC_FAILED,
    });
}

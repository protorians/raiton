import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, ExitCode, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";

interface HooksOptions {
    json?: boolean;
}

export default class HooksCommand extends RaitonCommand {
    public readonly name = "hooks";
    public readonly description = "Inspect lifecycle and artifact hooks";

    public register(): void {
        const command = this.cli.command("hooks").description(this.description);

        command
            .command("list")
            .description("List lifecycle hooks and artifact hooks")
            .option("--json", "Emit a machine-readable inventory on stdout")
            .action((options: HooksOptions) => this.list(options).catch((error) => fail(error, options.json)));

        command
            .command("check")
            .description("Validate artifact hook targets, methods and priorities")
            .option("--json", "Emit machine-readable diagnostics on stdout")
            .action((options: HooksOptions) => this.check(options).catch((error) => fail(error, options.json)));
    }

    private async list(options: HooksOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const hooks = manifest.hooks ?? {
            lifecycle: [],
            artifacts: [],
            diagnostics: [],
            capabilities: {
                lifecycle: [],
                artifactPhases: [],
                asyncLocalStorage: false,
            },
        };

        if (options.json) {
            print(
                {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    ...hooks,
                },
                true,
            );
            return;
        }

        print(`Lifecycle hooks (${hooks.lifecycle.length}):`);
        for (const hook of hooks.lifecycle) {
            print(
                `  ${hook.phase} priority=${hook.priority} order=${hook.order}${hook.name ? ` name=${hook.name}` : ""}`,
            );
        }
        print(`Artifact hooks (${hooks.artifacts.length}):`);
        for (const hook of hooks.artifacts) {
            print(
                `  ${hook.hook} → ${hook.target}.${hook.method} ` +
                    `[${hook.phase}] priority=${hook.priority} policy=${hook.exceptionPolicy} origin=${hook.origin}` +
                    (hook.file ? ` file=${hook.file}` : ""),
            );
        }
        if (!hooks.lifecycle.length && !hooks.artifacts.length) {
            print("No hook declared.");
        }
        if (hooks.diagnostics.length) {
            print(`${hooks.diagnostics.length} diagnostic(s). Run \`raiton hooks check\`.`);
        }
    }

    private async check(options: HooksOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const diagnostics = manifest.hooks?.diagnostics ?? [];
        const errors = diagnostics.filter((diagnostic) => diagnostic.severity === "error");
        const warnings = diagnostics.filter((diagnostic) => diagnostic.severity === "warning");

        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: errors.length ? "failed" : "ok",
            summary: {
                errors: errors.length,
                warnings: warnings.length,
                artifacts: manifest.hooks?.artifacts.length ?? 0,
                lifecycle: manifest.hooks?.lifecycle.length ?? 0,
            },
            diagnostics,
        };

        if (options.json) {
            print(payload, true);
        } else {
            for (const diagnostic of diagnostics) {
                print(`[${diagnostic.severity.toUpperCase()}] ${diagnostic.code}: ${diagnostic.message}`);
                print(`  action: ${diagnostic.action}`);
                if (diagnostic.target || diagnostic.method || diagnostic.phase) {
                    print(
                        `  target: ${diagnostic.target ?? "?"}` +
                            `${diagnostic.method ? `.${diagnostic.method}` : ""}` +
                            `${diagnostic.phase ? ` phase=${diagnostic.phase}` : ""}`,
                    );
                }
            }
            if (!diagnostics.length) print("No hook diagnostic.");
            else print(`${errors.length} error(s), ${warnings.length} warning(s).`);
        }

        if (errors.length) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }
}

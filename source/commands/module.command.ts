import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";
import { ModuleManager } from "../core/modules/manager.ts";

interface CommonOptions {
    json?: boolean;
}

export default class ModuleCommand extends RaitonCommand {
    public readonly name = "module";
    public readonly description = "Inspect capability-based Raiton Bolts (modules)";

    public register(): void {
        const root = this.cli.command("module").description(this.description);

        root.command("list")
            .description("List registered Bolts (modules) and their capabilities")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: CommonOptions) => this.list(options).catch((error) => fail(error, options.json)));

        root.command("inspect <name>")
            .description("Describe one Bolt (module)")
            .option("--json", "Emit a machine-readable document on stdout")
            .action((name: string, options: CommonOptions) =>
                this.inspect(name, options).catch((error) => fail(error, options.json)),
            );
    }

    private async list(options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const modules = ModuleManager.current.list().map((state) => ({
            name: state.name,
            status: state.status,
            version: state.definition.version,
            description: state.definition.description,
            capabilities: state.capabilities,
            requires: state.definition.requires ?? [],
            optionalRequires: state.definition.optionalRequires ?? [],
            provides: state.definition.provides ?? [],
            error: state.error,
        }));

        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, modules }, true);
            return;
        }

        if (!modules.length) {
            print("No module registered. Add a `*.module.ts` artifact or call `defineModule()`.");
            return;
        }

        print(
            [
                "NAME".padEnd(24) + "STATUS".padEnd(14) + "CAPABILITIES",
                "-".repeat(24) + "-".repeat(14) + "-".repeat(20),
                ...modules.map(
                    (module) =>
                        `${module.name.padEnd(24)}${module.status.padEnd(14)}${module.capabilities.join(", ") || "-"}`,
                ),
            ].join("\n"),
        );
    }

    private async inspect(name: string, options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const state = ModuleManager.current.get(name);
        if (!state) {
            throw new CliError(`Module "${name}" is not installed`, {
                code: "MODULE_NOT_FOUND",
                hint: "Run `raiton module list` to inspect installed modules.",
            });
        }
        const payload = {
            name: state.name,
            status: state.status,
            config: state.config,
            capabilities: state.capabilities,
            definition: {
                version: state.definition.version,
                description: state.definition.description,
                requires: state.definition.requires ?? [],
                optionalRequires: state.definition.optionalRequires ?? [],
                provides: state.definition.provides ?? [],
                capabilities: state.definition.capabilities ?? [],
            },
            error: state.error,
        };
        print(payload, options.json);
    }
}

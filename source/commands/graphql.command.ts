import fs from "node:fs";
import path from "node:path";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { canPrompt, promptConfirm, promptInput } from "../bin/cli-ui.ts";
import { loadProject } from "../bin/project-utils.ts";
import { readJsonFile } from "../bin/file-utils.ts";

interface CommonOptions {
    json?: boolean;
}

interface SchemaOptions extends CommonOptions {
    out?: string;
    force?: boolean;
}

interface CheckOptions extends CommonOptions {
    baseline?: string;
}

export default class GraphQLCommand extends RaitonCommand {
    public readonly name = "graphql";
    public readonly description = "Inspect the GraphQL schema, operations and compatibility";

    public register(): void {
        const command = this.cli.command("graphql").description(this.description);

        command
            .command("schema")
            .description("Print the generated SDL and schema hash")
            .option("--out <file>", "Write the SDL to a file")
            .option("--force", "Overwrite an existing SDL file")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: SchemaOptions) => this.schema(options).catch((error) => fail(error, options.json)));

        command
            .command("operations")
            .description("List the registered GraphQL operations")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: CommonOptions) => this.operations(options).catch((error) => fail(error, options.json)));

        command
            .command("check")
            .description("Detect breaking GraphQL schema changes")
            .option("--baseline <file>", "Baseline manifest or SDL file")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: CheckOptions) => this.check(options).catch((error) => fail(error, options.json)));
    }

    private async schema(options: SchemaOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const graphql = manifest.graphql;
        if (!graphql) {
            throw new CliError("GraphQL is not configured", {
                code: "GRAPHQL_DISABLED",
                hint: "Set graphql.enabled to true in raiton.config.ts.",
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }
        if (options.out) {
            const filename = path.resolve(this.workdir, options.out);
            if (fs.existsSync(filename) && !options.force && canPrompt(options)) {
                const overwrite = await promptConfirm({
                    message: `Overwrite existing GraphQL SDL ${path.relative(this.workdir, filename)}?`,
                    default: false,
                    json: options.json,
                });
                if (!overwrite) {
                    print("GraphQL schema export cancelled; no file was written.");
                    return;
                }
            }
            fs.mkdirSync(path.dirname(filename), { recursive: true });
            fs.writeFileSync(filename, graphql.sdl + "\n", "utf-8");
            print(
                {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    status: "exported",
                    file: path.relative(this.workdir, filename),
                    hash: graphql.hash,
                },
                true,
            );
            return;
        }
        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, hash: graphql.hash, sdl: graphql.sdl }, true);
            return;
        }
        print(graphql.sdl);
        print(`\n# hash: ${graphql.hash}`);
    }

    private async operations(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const graphql = manifest.graphql;
        const operations = graphql?.operations ?? [];
        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, enabled: graphql?.enabled ?? false, operations }, true);
            return;
        }
        for (const operation of operations) {
            print(`  ${operation.type} ${operation.name} · ${operation.resolver}.${operation.propertyKey}`);
        }
        if (!operations.length) print("No GraphQL operation registered.");
    }

    private async check(options: CheckOptions): Promise<void> {
        let baselineInput = options.baseline;
        if (!baselineInput) {
            if (!canPrompt(options)) {
                throw new CliError("Missing --baseline", {
                    code: "MISSING_OPTION",
                    hint: "Provide a previous manifest or SDL export.",
                    exitCode: ExitCode.USAGE,
                });
            }
            baselineInput = await promptInput({
                message: "Baseline manifest or SDL file",
                default: ".raiton/manifest.json",
                json: options.json,
            });
        }
        const { manifest } = await loadProject(this.workdir, options.json);
        const current = manifest.graphql;
        if (!current) {
            throw new CliError("GraphQL is not configured", {
                code: "GRAPHQL_DISABLED",
                hint: "Set graphql.enabled to true in raiton.config.ts.",
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }
        const file = path.resolve(this.workdir, baselineInput);
        const baseline = fs.existsSync(file) ? readJsonFile(file) : undefined;
        const baselineHash = baseline?.graphql?.hash ?? baseline?.hash;
        const compatible = baselineHash === current.hash;
        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: compatible ? "compatible" : "breaking",
            hash: current.hash,
            baselineHash,
        };
        if (options.json) print(payload, true);
        else
            print(
                compatible ? "GraphQL schema is compatible." : "GraphQL schema hash changed; review the exported SDL.",
            );
        if (!compatible) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }
}

import path from "node:path";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { canPrompt, promptConfirm, withSpinner } from "../bin/cli-ui.ts";
import { loadProject } from "../bin/project-utils.ts";
import { generateClient } from "../manifest/client.ts";
import { writeFiles } from "../bin/file-utils.ts";

interface ClientOptions {
    out?: string;
    json?: boolean;
    name?: string;
    force?: boolean;
    dryRun?: boolean;
    baseUrl?: string;
}

export default class ClientCommand extends RaitonCommand {
    public readonly name = "client";
    public readonly description = "Generate a typed TypeScript client from the route contracts";

    public register(): void {
        this.cli
            .command("client")
            .description(this.description)
            .option("--out <directory>", "Output directory", "./sdk")
            .option("--name <name>", "Generated error/class prefix", "RaitonClient")
            .option("--base-url <url>", "Default base URL written in the client", "")
            .option("--force", "Overwrite an existing client")
            .option("--dry-run", "Print the file plan without writing")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: ClientOptions) => this.run(options).catch((error) => fail(error, options.json)));
    }

    private async run(options: ClientOptions): Promise<void> {
        const name = options.name ?? "RaitonClient";
        if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
            throw new CliError(`Invalid client name: ${name}`, {
                code: "INVALID_OPTION",
                hint: "Pass a valid TypeScript identifier for --name, for example MyApiClient.",
                exitCode: ExitCode.USAGE,
            });
        }

        const { manifest } = await loadProject(this.workdir, options.json);
        const content = generateClient(manifest, {
            name,
            baseUrl: options.baseUrl || undefined,
        });

        const outDir = options.out ?? "./sdk";
        const outputDirectory = path.resolve(this.workdir, outDir);
        const plan = writeFiles(outputDirectory, [{ path: "index.ts", content }], { dryRun: true, force: true });
        let force = options.force === true;
        if (plan.conflicts.length && !force && !options.dryRun && canPrompt(options)) {
            const overwrite = await promptConfirm({
                message: `Overwrite the existing client at ${plan.conflicts.join(", ")}?`,
                default: false,
                json: options.json,
            });
            if (!overwrite) {
                print("Client generation cancelled; no file was written.");
                return;
            }
            force = true;
        }
        const result = options.dryRun
            ? writeFiles(outputDirectory, [{ path: "index.ts", content }], { force, dryRun: true })
            : await withSpinner(
                  "Writing the typed client...",
                  () => writeFiles(outputDirectory, [{ path: "index.ts", content }], { force }),
                  { json: options.json, successText: "Typed client generated." },
              );

        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: options.dryRun ? "planned" : "generated",
            output: path.resolve(this.workdir, outDir),
            routes: manifest.routes.length,
            files: result.files,
            conflicts: result.conflicts,
        };

        if (options.json) {
            print(payload, true);
            return;
        }

        print(
            `${options.dryRun ? "Would generate" : "Generated"} typed client (${manifest.routes.length} route(s)) in ${payload.output}`,
        );
        if (options.dryRun && payload.conflicts.length) {
            print(`Would overwrite ${payload.conflicts.length} existing file(s): ${payload.conflicts.join(", ")}`);
            print("Pass --force to overwrite them explicitly.");
        }
    }
}

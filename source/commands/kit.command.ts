import fs from "node:fs";
import path from "node:path";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, ExitCode, CliError, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";
import { KitRegistry } from "../core/kits/registry.ts";
import { scaffoldKit } from "../framework/kits/scaffold.ts";

interface NewOptions {
    json?: boolean;
    dryRun?: boolean;
    force?: boolean;
}

export default class KitCommand extends RaitonCommand {
    public readonly name = "kit";
    public readonly description = "Scaffold and inspect domain kits";

    public register(): void {
        const root = this.cli.command("kit").description(this.description);

        root.command("list")
            .description("List registered domain kits")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: { json?: boolean }) => this.list(options).catch((error) => fail(error, options.json)));

        root.command("new <name>")
            .description("Generate a domain kit scaffold")
            .option("--json", "Emit a machine-readable document on stdout")
            .option("--dry-run", "Print the files without writing them")
            .option("--force", "Overwrite an existing file")
            .action((name: string, options: NewOptions) =>
                this.create(name, options).catch((error) => fail(error, options.json)),
            );
    }

    private async list(options: { json?: boolean }): Promise<void> {
        await loadProject(this.workdir, options.json);
        const kits = KitRegistry.list().map((kit) => ({
            name: kit.name,
            version: kit.version,
            description: kit.description,
            requires: kit.requires ?? [],
            resources: kit.resources?.length ?? 0,
            compliance: kit.compliance ?? [],
        }));
        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, kits }, true);
            return;
        }
        if (!kits.length) {
            print("No kit registered. Add a `*.kit.ts` artifact decorated with @Kit() or exporting defineKit().");
            return;
        }
        print(
            kits
                .map(
                    (kit) =>
                        `- ${kit.name}${kit.version ? `@${kit.version}` : ""}${kit.description ? ` — ${kit.description}` : ""}`,
                )
                .join("\n"),
        );
    }

    private async create(name: string, options: NewOptions): Promise<void> {
        const scaffold = scaffoldKit(name);
        const files = scaffold.files.map((file) => ({
            path: path.join(this.workdir, file.path),
            content: file.content,
            relative: file.path,
        }));

        if (!options.force) {
            const conflict = files.find((file) => fs.existsSync(file.path));
            if (conflict) {
                throw new CliError(`File already exists: ${conflict.relative}`, {
                    code: "FILE_CONFLICT",
                    hint: "Use --force to overwrite the generated scaffold.",
                    exitCode: ExitCode.FILE_CONFLICT,
                });
            }
        }

        if (options.json) {
            print(
                {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    kit: scaffold.kit,
                    dryRun: Boolean(options.dryRun),
                    files: files.map((file) => file.relative),
                },
                true,
            );
        } else {
            print(`Kit ${scaffold.kit}`);
            for (const file of files) print(`  ${options.dryRun ? "would create" : "create"} ${file.relative}`);
        }

        if (options.dryRun) return;
        for (const file of files) {
            fs.mkdirSync(path.dirname(file.path), { recursive: true });
            fs.writeFileSync(file.path, file.content, "utf8");
        }
    }
}

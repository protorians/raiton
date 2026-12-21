import fs from "node:fs";
import path from "node:path";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { assertRelativeDirectory, writeFiles } from "../bin/file-utils.ts";
import {
    ARTIFACT_TYPES,
    artifactFiles,
    assertArtifactType,
    type ArtifactFile,
    type ArtifactType,
} from "../generators/artifact.templates.ts";
import {
    ORM_GENERATOR_PREFIX,
    ORM_TYPES,
    assertOrmType,
    isOrmGenerator,
    ormArtifactFiles,
} from "../generators/orm.templates.ts";
import { RaitonConfig } from "../core/config/config.ts";
import { canPrompt, promptConfirm, promptInput, promptSelect, withSpinner } from "../bin/cli-ui.ts";

interface GenerateOptions {
    dryRun?: boolean;
    force?: boolean;
    json?: boolean;
}

const ARTIFACT_DESCRIPTIONS: Record<ArtifactType, string> = {
    controller: "HTTP controller with decorated routes",
    service: "Dependency-injected service",
    repository: "Data-access repository",
    dto: "Validation schema and inferred type",
    "mcp-tool": "MCP server exposing tools",
    event: "Versioned event contract",
    subscriber: "Event subscriber with a memory test",
    plugin: "Framework plugin",
    test: "Test file for an existing artifact",
    resource: "Complete CRUD stack (dto, repository, service, controller, test)",
    command: "Custom CLI command under .raiton/cli",
};

export default class GenerateCommand extends RaitonCommand {
    public readonly name = "generate";
    public readonly description = "Generate a framework artifact";

    public register(): void {
        this.cli
            .command("generate [type] [name]")
            .alias("g")
            .description(
                "Generate an artifact or an ORM integration: controller, service, repository, dto, mcp-tool, event, subscriber, plugin, test, resource, command, orm:prisma, orm:drizzle, orm:typeorm, orm:kysely, orm:sequelize",
            )
            .option("--dry-run", "Print the file plan without writing anything")
            .option("--force", "Overwrite existing files explicitly")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((type: string | undefined, name: string | undefined, options: GenerateOptions) =>
                this.run(type, name, options).catch((error) => fail(error, options.json)),
            );
    }

    private async run(
        typeInput: string | undefined,
        nameInput: string | undefined,
        options: GenerateOptions,
    ): Promise<void> {
        await RaitonConfig.sync(this.workdir);

        const interactive = canPrompt(options);
        let type = typeInput;
        let name = nameInput;

        if (!type) {
            if (!interactive) {
                throw new CliError("Missing generator type", {
                    code: "MISSING_ARGUMENT",
                    hint: "Pass a type, for example `raiton generate controller users`.",
                    exitCode: ExitCode.USAGE,
                });
            }
            type = await promptSelect({
                message: "What do you want to generate?",
                choices: [
                    ...ARTIFACT_TYPES.map((value) => ({
                        name: value,
                        value,
                        description: ARTIFACT_DESCRIPTIONS[value],
                    })),
                    ...ORM_TYPES.map((orm) => ({
                        name: `${ORM_GENERATOR_PREFIX}${orm}`,
                        value: `${ORM_GENERATOR_PREFIX}${orm}`,
                        description: `Persistence kit for ${orm}`,
                    })),
                ],
                json: options.json,
            });
        }

        if (!name) {
            if (!interactive) {
                throw new CliError("Missing generator target", {
                    code: "MISSING_ARGUMENT",
                    hint: "Pass a name, for example `raiton generate controller users`.",
                    exitCode: ExitCode.USAGE,
                });
            }
            name = await promptInput({
                message: isOrmGenerator(type) ? "Target directory" : `Name of the ${type}`,
                default: isOrmGenerator(type) ? "source/database" : undefined,
                placeholder: isOrmGenerator(type) ? "source/database" : "users",
                validate: (value) => value.trim().length > 0 || "A value is required.",
                json: options.json,
            });
        }

        const generator = this.resolveGenerator(type, name);
        const files = this.relocate(generator.files);
        const plan = writeFiles(this.workdir, files, { dryRun: true, force: true });

        let force = options.force === true;
        if (plan.conflicts.length && !force && !options.dryRun) {
            if (!interactive) {
                // Preserve the historical FILE_CONFLICT error and exit code.
                writeFiles(this.workdir, files, {});
            }
            const overwrite = await promptConfirm({
                message: `Overwrite ${plan.conflicts.length} existing file(s)? (${plan.conflicts.join(", ")})`,
                default: false,
                json: options.json,
            });
            if (!overwrite) {
                print("Generation cancelled; no file was written.");
                return;
            }
            force = true;
        }

        const result = options.dryRun
            ? writeFiles(this.workdir, files, { force, dryRun: true })
            : await withSpinner(
                  `Writing ${files.length} file(s)...`,
                  () => writeFiles(this.workdir, files, { force }),
                  { json: options.json, successText: `Generated ${files.length} file(s).` },
              );

        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: options.dryRun ? "planned" : "generated",
            type: generator.type,
            name: generator.target,
            ...(generator.orm ? { orm: generator.orm } : {}),
            files: result.files,
            conflicts: result.conflicts,
        };

        if (options.json) {
            print(payload, true);
            return;
        }

        if (options.dryRun) {
            print(`Would generate ${payload.files.length} file(s):`);
            for (const file of payload.files) print(`  - ${file}`);
            if (payload.conflicts.length) {
                print(`Would overwrite ${payload.conflicts.length} existing file(s): ${payload.conflicts.join(", ")}`);
                print("Pass --force to overwrite them explicitly.");
            }
            return;
        }

        print(
            generator.orm
                ? `Generated ${payload.type} integration in "${payload.name}":`
                : `Generated ${payload.type} "${payload.name}":`,
        );
        for (const file of payload.files) print(`  - ${file}`);
    }

    private resolveGenerator(
        type: string,
        name: string,
    ): {
        type: string;
        target: string;
        orm?: string;
        files: ArtifactFile[];
    } {
        if (isOrmGenerator(type)) {
            try {
                const orm = assertOrmType(type.slice(ORM_GENERATOR_PREFIX.length));
                const directory = assertRelativeDirectory(name);
                return {
                    type: `${ORM_GENERATOR_PREFIX}${orm}`,
                    target: directory,
                    orm,
                    files: ormArtifactFiles(orm, directory),
                };
            } catch (error: any) {
                if (error instanceof CliError) throw error;
                throw new CliError(error?.message ?? String(error), {
                    code: "INVALID_OPTION",
                    hint: `Use ${ORM_TYPES.map((value) => `${ORM_GENERATOR_PREFIX}${value}`).join(", ")} followed by a relative directory.`,
                    exitCode: ExitCode.USAGE,
                });
            }
        }

        let artifactType: ArtifactType;
        try {
            artifactType = assertArtifactType(type);
        } catch (error: any) {
            throw new CliError(error?.message ?? String(error), {
                code: "INVALID_OPTION",
                hint: "Use controller, service, repository, dto, mcp-tool, event, subscriber, plugin, test, resource, command or orm:prisma|drizzle|typeorm|kysely|sequelize.",
                exitCode: ExitCode.USAGE,
            });
        }

        return {
            type: artifactType,
            target: name,
            files: artifactFiles(artifactType, name, this.projectTestRuntime()),
        };
    }

    /** Pick the generated test harness matching the project's runtime. */
    private projectTestRuntime(): "bun" | "node" | "deno" {
        try {
            const pkgFile = path.join(this.workdir, "package.json");
            if (fs.existsSync(pkgFile)) {
                const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf-8"));
                const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
                if (deps["@types/deno"]) return "deno";
                if (deps["@types/bun"]) return "bun";
                if (deps["@types/node"]) return "node";
            }
        } catch {
            // Fall back to the default Bun harness.
        }
        return "bun";
    }

    /**
     * Generated sources follow the configured `rootDir`. Without this, a
     * project using `rootDir: "./app"` would receive files under `source/`,
     * outside the directory the runtime actually scans.
     */
    private relocate(files: ArtifactFile[]): ArtifactFile[] {
        const rootDir = RaitonConfig.get("rootDir");
        if (!rootDir || rootDir === "." || rootDir === "./") return files;

        const sourceRoot = path.resolve(this.workdir, rootDir);
        return files.map((file) => {
            if (!file.path.startsWith("source/")) return file;
            const absolute = path.join(sourceRoot, file.path.slice("source/".length));
            return { ...file, path: path.relative(this.workdir, absolute) };
        });
    }
}

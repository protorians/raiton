import path from "node:path";
import {RaitonCommand} from "../core/command.ts";
import {CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print} from "../bin/cli-output.ts";
import {assertRelativeDirectory, writeFiles} from "../bin/file-utils.ts";
import {artifactFiles, assertArtifactType, type ArtifactFile, type ArtifactType} from "../generators/artifact.templates.ts";
import {
    ORM_GENERATOR_PREFIX,
    ORM_TYPES,
    assertOrmType,
    isOrmGenerator,
    ormArtifactFiles,
} from "../generators/orm.templates.ts";
import {RaitonConfig} from "../core/config/config.ts";

interface GenerateOptions {
    dryRun?: boolean;
    force?: boolean;
    json?: boolean;
}

export default class GenerateCommand extends RaitonCommand {
    public readonly name = "generate";
    public readonly description = "Generate a framework artifact";

    public register(): void {
        this.cli
            .command("generate <type> <name>")
            .alias("g")
            .description("Generate an artifact or an ORM integration: controller, service, repository, dto, mcp-tool, event, subscriber, plugin, test, resource, command, orm:prisma, orm:drizzle, orm:typeorm, orm:kysely, orm:sequelize")
            .option("--dry-run", "Print the file plan without writing anything")
            .option("--force", "Overwrite existing files explicitly")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((type: string, name: string, options: GenerateOptions) =>
                this.run(type, name, options).catch(error => fail(error, options.json)));
    }

    private async run(type: string, name: string, options: GenerateOptions): Promise<void> {
        await RaitonConfig.sync(this.workdir);

        const generator = this.resolveGenerator(type, name);
        const files = this.relocate(generator.files);
        const result = writeFiles(this.workdir, files, {
            force: options.force,
            dryRun: options.dryRun,
        });

        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: options.dryRun ? "planned" : "generated",
            type: generator.type,
            name: generator.target,
            ...(generator.orm ? {orm: generator.orm} : {}),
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

        print(generator.orm
            ? `Generated ${payload.type} integration in "${payload.name}":`
            : `Generated ${payload.type} "${payload.name}":`);
        for (const file of payload.files) print(`  - ${file}`);
    }

    private resolveGenerator(type: string, name: string): {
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
                    hint: `Use ${ORM_TYPES.map(value => `${ORM_GENERATOR_PREFIX}${value}`).join(", ")} followed by a relative directory.`,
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
            files: artifactFiles(artifactType, name),
        };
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
        return files.map(file => {
            if (!file.path.startsWith("source/")) return file;
            const absolute = path.join(sourceRoot, file.path.slice("source/".length));
            return {...file, path: path.relative(this.workdir, absolute)};
        });
    }
}

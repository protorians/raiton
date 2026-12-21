import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { writeFiles } from "../bin/file-utils.ts";
import {
    assertRuntime,
    assertTemplate,
    projectFiles,
    type ProjectRuntime,
    type ProjectTemplate,
} from "../generators/project.templates.ts";
import { isBunUsed, isDenoUsed } from "../bin/constants.ts";
import { kebab } from "../bin/name-utils.ts";
import { canPrompt, promptConfirm, promptInput, promptSelect, withSpinner } from "../bin/cli-ui.ts";

interface NewOptions {
    template?: string;
    runtime?: string;
    dir?: string;
    yes?: boolean;
    offline?: boolean;
    install?: boolean;
    force?: boolean;
    dryRun?: boolean;
    json?: boolean;
}

function detectRuntime(): ProjectRuntime {
    if (isBunUsed) return "bun";
    if (isDenoUsed) return "deno";
    return "node";
}

function install(
    target: string,
    runtime: ProjectRuntime,
    json: boolean,
): { ran: boolean; command: string; status: number } {
    if (runtime === "deno") return { ran: false, command: "deno (imports resolved at runtime)", status: 0 };

    const command = runtime === "bun" ? "bun" : "npm";
    const result = spawnSync(command, ["install"], {
        cwd: target,
        stdio: json ? ["ignore", "ignore", "inherit"] : "inherit",
        env: process.env,
    });

    return { ran: true, command: `${command} install`, status: result.status ?? 1 };
}

export default class NewCommand extends RaitonCommand {
    public readonly name = "new";
    public readonly description = "Create a new Raiton project";

    public register(): void {
        this.cli
            .command("new [name]")
            .description(this.description)
            .option("--template <template>", "Project template: api, minimal, mcp-agent")
            .option("--runtime <runtime>", "Target runtime: bun, node, deno")
            .option("--dir <directory>", "Target directory (defaults to ./<name>)")
            .option("--yes", "Non-interactive mode; never prompt")
            .option("--offline", "Do not access the network; skip dependency installation")
            .option("--no-install", "Do not install dependencies")
            .option("--force", "Overwrite existing files explicitly")
            .option("--dry-run", "Print the file plan without writing anything")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((name: string | undefined, options: NewOptions) =>
                this.run(name, options).catch((error) => fail(error, options.json)),
            );
    }

    private async run(nameInput: string | undefined, options: NewOptions): Promise<void> {
        const interactive = canPrompt(options);
        let name = nameInput;
        let templateInput = options.template;
        let runtimeInput = options.runtime;

        if (!name) {
            if (!interactive) {
                throw new CliError("Missing project name", {
                    code: "MISSING_ARGUMENT",
                    hint: "Pass a project name, for example `raiton new my-api`.",
                    exitCode: ExitCode.USAGE,
                });
            }
            name = await promptInput({
                message: "Project name",
                default: "my-app",
                placeholder: "my-app",
                validate: (value) => kebab(value).length > 0 || "Use at least one letter or digit.",
                json: options.json,
            });
        }

        if (interactive && (!templateInput || !runtimeInput)) {
            templateInput ??= await promptSelect({
                message: "Project template",
                choices: [
                    { name: "api", value: "api", description: "REST API with a controller and tests" },
                    { name: "minimal", value: "minimal", description: "Smallest runnable application" },
                    { name: "mcp-agent", value: "mcp-agent", description: "MCP server with an AI-ready test" },
                ],
                default: "api",
                json: options.json,
            });
            runtimeInput ??= await promptSelect({
                message: "Target runtime",
                choices: [
                    { name: "bun", value: "bun", description: "Native TypeScript execution" },
                    { name: "node", value: "node", description: "Compiled JavaScript bundle" },
                    { name: "deno", value: "deno", description: "Native TypeScript execution with permissions" },
                ],
                default: detectRuntime(),
                json: options.json,
            });
        }

        let template: ProjectTemplate;
        let runtime: ProjectRuntime;
        try {
            template = assertTemplate(templateInput ?? "api");
            runtime = assertRuntime(runtimeInput ?? detectRuntime());
        } catch (error: any) {
            throw new CliError(error?.message ?? String(error), {
                code: "INVALID_OPTION",
                hint: "Use --template api|minimal|mcp-agent and --runtime bun|node|deno.",
                exitCode: ExitCode.USAGE,
            });
        }
        const target = options.dir ? path.resolve(this.workdir, options.dir) : path.resolve(this.workdir, name);

        if (fs.existsSync(target) && !fs.statSync(target).isDirectory()) {
            throw new CliError(`Target exists and is not a directory: ${target}`, {
                code: "INVALID_TARGET",
                hint: "Choose another directory or remove the file.",
                location: target,
                exitCode: ExitCode.FILE_CONFLICT,
            });
        }

        const files = projectFiles({ name: kebab(name), template, runtime });
        const plan = writeFiles(target, files, { dryRun: true, force: true });

        let force = options.force === true;
        if (plan.conflicts.length && !force && !options.dryRun) {
            if (!interactive) {
                // Preserve the historical FILE_CONFLICT error and exit code.
                writeFiles(target, files, {});
            }
            const overwrite = await promptConfirm({
                message: `The target contains ${plan.conflicts.length} existing file(s). Overwrite them?`,
                default: false,
                json: options.json,
            });
            if (!overwrite) {
                print("Project creation cancelled; no file was written.");
                return;
            }
            force = true;
        }

        const result = options.dryRun
            ? writeFiles(target, files, { force, dryRun: true })
            : await withSpinner("Writing project files...", () => writeFiles(target, files, { force }), {
                  json: options.json,
                  successText: "Project files written.",
              });

        let installation: { ran: boolean; command: string; status: number } = {
            ran: false,
            command: "",
            status: 0,
        };

        const installRequested = options.install !== false;
        const shouldInstall =
            !options.dryRun &&
            options.offline !== true &&
            installRequested &&
            (interactive
                ? await promptConfirm({
                      message: `Install dependencies with ${runtime === "bun" ? "bun" : "npm"} now?`,
                      default: true,
                      json: options.json,
                  })
                : true);

        if (shouldInstall) {
            installation = install(target, runtime, Boolean(options.json));
            if (installation.ran && installation.status !== 0) {
                throw new CliError(`Dependency installation failed (${installation.command})`, {
                    code: "INSTALL_FAILED",
                    hint: "Run the install command manually, or use --offline / --no-install.",
                    location: target,
                    exitCode: ExitCode.PREREQUISITE_MISSING,
                });
            }
        }

        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: options.dryRun ? "planned" : "created",
            project: kebab(name),
            template,
            runtime,
            target,
            files: result.files,
            conflicts: result.conflicts,
            installed: installation.ran && installation.status === 0,
            installCommand: installation.command || undefined,
            offline: Boolean(options.offline),
        };

        if (options.json) {
            print(payload, true);
            return;
        }

        if (options.dryRun) {
            print(`Would create ${payload.files.length} file(s) in ${target}:`);
            for (const file of payload.files) print(`  - ${file}`);
            if (payload.conflicts.length) {
                print(`Would overwrite ${payload.conflicts.length} existing file(s): ${payload.conflicts.join(", ")}`);
                print("Pass --force to overwrite them explicitly.");
            }
            return;
        }

        print(`Created ${payload.project} (${template}, ${runtime}) in ${target}`);
        if (runtime === "deno") {
            print("Deno resolves imports at runtime; no install step is required.");
        } else if (!installation.ran) {
            print("Dependencies were not installed (--offline, --no-install or declined).");
        }
        print(
            `Next: cd ${path.relative(process.cwd(), target) || "."} && ${runtime === "node" ? "npx raiton dev" : runtime === "deno" ? "deno task dev" : "bun raiton dev"}`,
        );
    }
}

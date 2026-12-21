import path from "node:path";
import fs from "node:fs";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { canPrompt, promptConfirm, promptInput } from "../bin/cli-ui.ts";
import { loadProject } from "../bin/project-utils.ts";
import { checkContracts } from "../manifest/contract.ts";
import { readJsonFile } from "../bin/file-utils.ts";
import { diffText } from "../core/helpers/diff.ts";

interface CheckOptions {
    baseline?: string;
    json?: boolean;
}

interface SnapshotOptions {
    out?: string;
    json?: boolean;
    force?: boolean;
    dryRun?: boolean;
}

export default class ContractCommand extends RaitonCommand {
    public readonly name = "contract";
    public readonly description = "Check published route contracts for breaking changes";

    public register(): void {
        const command = this.cli.command("contract").description(this.description);

        command
            .command("check")
            .description("Compare current contracts to a baseline")
            .option("--baseline <file>", "Baseline manifest or OpenAPI document")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: CheckOptions) => this.check(options).catch((error) => fail(error, options.json)));

        command
            .command("snapshot")
            .description("Write the current contracts as a baseline manifest")
            .option("--out <file>", "Output manifest file")
            .option("--force", "Overwrite an existing baseline")
            .option("--dry-run", "Print the output plan without writing")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: SnapshotOptions) => this.snapshot(options).catch((error) => fail(error, options.json)));
    }

    private async check(options: CheckOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        let baselineValue = options.baseline;
        if (!baselineValue) {
            if (!canPrompt(options)) {
                throw new CliError("Missing --baseline", {
                    code: "MISSING_OPTION",
                    hint: "Provide a baseline manifest or OpenAPI document with --baseline.",
                    exitCode: ExitCode.USAGE,
                });
            }
            baselineValue = await promptInput({
                message: "Baseline manifest or OpenAPI document",
                default: ".raiton/manifest.json",
                json: options.json,
            });
        }
        const baselineFile = path.resolve(this.workdir, baselineValue);
        const baseline = readJsonFile(baselineFile);

        let result;
        try {
            result = checkContracts(manifest, baseline);
        } catch (error: any) {
            throw new CliError(error?.message ?? String(error), {
                code: "INVALID_BASELINE",
                hint: "Use a Raiton manifest or an OpenAPI document as the baseline.",
                location: baselineFile,
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }

        let contractDiff: string | undefined;
        try {
            contractDiff = diffText(JSON.stringify(baseline, null, 2), JSON.stringify(manifest, null, 2), {
                fromFile: path.relative(this.workdir, baselineFile),
                toFile: "current manifest",
            });
        } catch {
            contractDiff = undefined;
        }

        if (options.json) {
            print(
                {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    compatible: result.compatible,
                    checked: result.checked,
                    breaking: result.breaking,
                    ...(contractDiff ? { diff: contractDiff } : {}),
                },
                true,
            );
        } else {
            if (result.compatible) {
                print(`Contracts compatible (${result.checked} route(s) checked).`);
            } else {
                print(`Breaking contract change(s) detected:`);
                for (const change of result.breaking) {
                    print(
                        `  [${change.kind}] ${change.route}${change.field ? ` · ${change.field}` : ""}: ${change.message}`,
                    );
                }
            }
            if (contractDiff) print(contractDiff.trimEnd());
        }

        if (!result.compatible) {
            process.exitCode = ExitCode.USAGE;
        }
    }

    private async snapshot(options: SnapshotOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        let out = options.out;
        if (!out) {
            if (!canPrompt(options)) {
                throw new CliError("Missing --out", {
                    code: "MISSING_OPTION",
                    hint: "Provide an output manifest file with --out.",
                    exitCode: ExitCode.USAGE,
                });
            }
            out = await promptInput({
                message: "Output manifest file",
                default: ".raiton/manifest.json",
                json: options.json,
            });
        }
        const filename = path.resolve(this.workdir, out);
        const conflicts = fs.existsSync(filename) ? [path.relative(this.workdir, filename)] : [];
        let force = options.force === true;
        if (conflicts.length && !force && !options.dryRun && canPrompt(options)) {
            const overwrite = await promptConfirm({
                message: `Overwrite existing contract baseline ${conflicts[0]}?`,
                default: false,
                json: options.json,
            });
            if (!overwrite) {
                print("Contract snapshot cancelled; no file was written.");
                return;
            }
            force = true;
        }
        if (conflicts.length && !force && !options.dryRun) {
            throw new CliError(`Refusing to overwrite existing baseline: ${path.relative(this.workdir, filename)}`, {
                code: "FILE_CONFLICT",
                hint: "Pass --force to overwrite the contract baseline explicitly.",
                location: filename,
                exitCode: ExitCode.FILE_CONFLICT,
            });
        }
        if (options.dryRun) {
            if (options.json) {
                print(
                    {
                        schemaVersion: CLI_JSON_SCHEMA_VERSION,
                        status: "planned",
                        file: path.relative(this.workdir, filename),
                        conflicts,
                    },
                    true,
                );
            } else {
                print(`Would write contract baseline to ${path.relative(process.cwd(), filename)}`);
                if (conflicts.length) {
                    print(`Would overwrite existing file: ${conflicts.join(", ")}`);
                    print("Pass --force to overwrite it explicitly.");
                }
            }
            return;
        }
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        fs.writeFileSync(filename, JSON.stringify(manifest, null, 2) + "\n", "utf-8");

        if (options.json) {
            print(
                {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    status: "snapshot",
                    file: path.relative(this.workdir, filename),
                    routes: manifest.routes.length,
                    conflicts,
                },
                true,
            );
        } else {
            print(`Contract baseline written to ${path.relative(process.cwd(), filename)}`);
        }
    }
}

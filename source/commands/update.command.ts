import pkg from "../../package.json" with { type: "json" };
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { canPrompt, promptConfirm, withSpinner } from "../bin/cli-ui.ts";
import {
    auditCompatibility,
    cachedReleaseFromGithub,
    channelFromVersion,
    checkForUpdates,
    executeInstall,
    findReleaseByVersion,
    isNewerVersion,
    isPotentiallyBreakingUpdate,
    normalizeChannel,
    planInstall,
    readInstalledVersion,
    releaseChannel,
    rememberRelease,
    stripVersionPrefix,
    type CachedRelease,
    type CompatibilityAudit,
    type GithubRelease,
    type PackageManager,
    type ReleaseChannel,
} from "../core/updater/index.ts";
import { DEFAULT_REPOSITORY } from "../core/updater/releases.ts";
import { asCliError } from "./debug.shared.ts";

interface UpdateOptions {
    channel?: string;
    release?: string;
    json?: boolean;
    yes?: boolean;
    dryRun?: boolean;
    force?: boolean;
    exact?: boolean;
    audit?: boolean;
    quiet?: boolean;
    refresh?: boolean;
    cached?: boolean;
    manager?: string;
    timeout?: string;
}

interface SelectedRelease {
    channel: ReleaseChannel;
    version: string;
    cached: CachedRelease;
    release: GithubRelease | null;
    breaking: boolean;
}

interface CommandResult {
    schemaVersion: string;
    status: string;
    channel: ReleaseChannel;
    currentVersion: string;
    targetVersion: string | null;
    installedVersion: string | null;
    updateAvailable: boolean;
    breaking: boolean;
    fromCache: boolean;
    release: CachedRelease | null;
    install: {
        command: string;
        args: string[];
        exitCode: number | null;
        stdout?: string;
        stderr?: string;
    } | null;
    audit?: CompatibilityAudit;
    message: string;
}

const PACKAGE_MANAGERS: PackageManager[] = ["bun", "npm", "pnpm", "yarn", "deno"];

function repositorySlug(url: string | undefined): string | null {
    if (!url) return null;
    const match =
        url.match(/github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?$/i) ?? url.match(/github\.com[/:]([^/]+)\/([^/.]+)/i);
    return match ? `${match[1]}/${match[2]}` : null;
}

function frameworkRepository(): string {
    return process.env.RAITON_REPO ?? repositorySlug((pkg as any).repository?.url) ?? DEFAULT_REPOSITORY;
}

function frameworkVersion(): string {
    return String((pkg as any).version ?? "0.0.0");
}

function resolveChannel(value: string | undefined): ReleaseChannel {
    if (value) {
        const normalized = normalizeChannel(value);
        if (!normalized) {
            throw new CliError(`Unknown release channel: ${value}`, {
                code: "INVALID_CHANNEL",
                hint: "Use --channel alpha, beta or main (stable).",
                exitCode: ExitCode.USAGE,
            });
        }
        return normalized;
    }

    const fromEnvironment = normalizeChannel(
        process.env.RAITON_CHANNEL ?? process.env.RAITON_UPDATE_CHANNEL ?? process.env.RAITON_RELEASE_CHANNEL,
    );
    return fromEnvironment ?? channelFromVersion(frameworkVersion());
}

function resolvePackageManager(value: string | undefined): PackageManager | undefined {
    if (!value) return undefined;
    const normalized = value.trim().toLowerCase() as PackageManager;
    if (!PACKAGE_MANAGERS.includes(normalized)) {
        throw new CliError(`Unknown package manager: ${value}`, {
            code: "INVALID_PACKAGE_MANAGER",
            hint: `Use one of: ${PACKAGE_MANAGERS.join(", ")}.`,
            exitCode: ExitCode.USAGE,
        });
    }
    return normalized;
}

function parseTimeout(value: string | undefined, fallback: number): number {
    if (!value) return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new CliError(`Invalid timeout: ${value}`, {
            code: "INVALID_OPTION",
            hint: "Provide a positive number of milliseconds.",
            exitCode: ExitCode.USAGE,
        });
    }
    return parsed;
}

function formatRelease(release: CachedRelease | null): string {
    if (!release) return "No release found for this channel.";
    const date = release.publishedAt ? ` (${release.publishedAt.slice(0, 10)})` : "";
    const kind = release.prerelease ? "pre-release" : "release";
    return `${release.tagName} — ${kind}${date}${release.url ? `\n  ${release.url}` : ""}`;
}

function renderAudit(audit: CompatibilityAudit): void {
    print(`Compatibility audit for ${audit.packageName} ${audit.installedVersion ?? "unknown"}`);
    print(`  runtime: ${audit.runtime.name} ${audit.runtime.version}`);
    print(`  package manager: ${audit.packageManager}`);

    if (audit.doctor.executed) {
        const summary = audit.doctor.summary;
        print(`  doctor: ${audit.doctor.ok ? "ok" : "failed"}`);
        if (summary)
            print(
                `  diagnostics: ${summary.errors} error(s), ${summary.warnings} warning(s), ${summary.infos} info(s)`,
            );
        if (audit.doctor.command) print(`  command: ${audit.doctor.command}`);
    } else if (audit.doctor.error) {
        print(`  doctor: skipped — ${audit.doctor.error}`);
    }

    const relevant = audit.issues.filter((issue) => issue.severity !== "info");
    if (!relevant.length) {
        print("  No compatibility issue detected.");
        return;
    }

    for (const issue of relevant) {
        print(`  ${issue.severity.toUpperCase()} [${issue.code}] ${issue.message}`);
        print(`          action: ${issue.action}`);
        if (issue.location) print(`          location: ${issue.location}`);
    }
}

function renderCheck(result: CommandResult): void {
    print(`Channel: ${result.channel}`);
    print(`Current version: ${result.currentVersion}`);
    print(`Latest release: ${formatRelease(result.release)}`);
    print(result.message);
    if (result.breaking) {
        print("⚠ The release notes mention breaking changes. Run `raiton update` and review the audit.");
    }
}

export default class UpdateCommand extends RaitonCommand {
    public readonly name = "update";
    public readonly description = "Check for and install Raiton updates, then audit compatibility";

    public register(): void {
        this.cli
            .command("update")
            .alias("upgrade")
            .description(this.description)
            .argument("[action]", "apply (default), check or audit")
            .option("--channel <channel>", "Release channel: alpha, beta or main/stable")
            .option("--release <version>", "Install or expect a specific release version")
            .option("--manager <manager>", "Package manager: bun, npm, pnpm, yarn or deno")
            .option("--dry-run", "Show the selected release and install command only")
            .option("--force", "Reinstall even when the current version is already up to date")
            .option("--yes", "Allow a potentially breaking update without prompting")
            .option("--no-exact", "Let the package manager keep its usual dependency range")
            .option("--no-audit", "Skip the compatibility audit after the update")
            .option("--cached", "Use the cached update check instead of contacting GitHub")
            .option("--refresh", "Force a GitHub lookup (default for `update check`)")
            .option("--timeout <ms>", "GitHub/doctor timeout in milliseconds")
            .option("--json", "Emit a machine-readable result on stdout")
            .option("--quiet", "Suppress human output (used by the passive notifier)")
            .action((action: string | undefined, options: UpdateOptions) => this.dispatch(action, options));
    }

    private async dispatch(action: string | undefined, options: UpdateOptions): Promise<void> {
        const normalized = (action ?? "apply").toLowerCase();
        if (normalized === "apply" || normalized === "install" || normalized === "upgrade") {
            return this.apply(options);
        }
        if (normalized === "check") {
            return this.check(options);
        }
        if (normalized === "audit") {
            return this.audit(options);
        }

        fail(
            new CliError(`Unknown update action: ${action}`, {
                code: "INVALID_UPDATE_ACTION",
                hint: "Use `raiton update`, `raiton update check` or `raiton update audit`.",
                exitCode: ExitCode.USAGE,
            }),
            options.json === true,
        );
    }

    private async selectRelease(options: UpdateOptions): Promise<{
        currentVersion: string;
        channel: ReleaseChannel;
        selected: SelectedRelease | null;
        updateAvailable: boolean;
        fromCache: boolean;
    }> {
        const currentVersion = frameworkVersion();
        const channel = resolveChannel(options.channel);
        const repo = frameworkRepository();
        const check = await checkForUpdates({
            currentVersion,
            channel,
            repo,
            force: options.cached !== true,
            timeoutMs: parseTimeout(options.timeout, 8_000),
        });

        let release: GithubRelease | null = null;
        if (options.release) {
            release = findReleaseByVersion(check.releases ?? [], options.release);
            if (!release) {
                throw new CliError(`Release ${options.release} was not found on GitHub`, {
                    code: "RELEASE_NOT_FOUND",
                    hint: "Run `raiton update check` to list the latest release for this channel.",
                    exitCode: ExitCode.PREREQUISITE_MISSING,
                });
            }
        } else if (check.latest) {
            release = findReleaseByVersion(check.releases ?? [], check.latest.version);
        }

        const selectedChannel = release ? (releaseChannel(release) ?? channel) : channel;
        const version = release?.version ?? check.latest?.version ?? null;
        if (!version || (!check.latest && !release)) {
            return { currentVersion, channel, selected: null, updateAvailable: false, fromCache: check.fromCache };
        }

        const breaking = release
            ? isPotentiallyBreakingUpdate(currentVersion, version, release.body)
            : Boolean(check.latest?.breaking);
        const cached = release ? cachedReleaseFromGithub(release, breaking) : check.latest!;

        return {
            currentVersion,
            channel: selectedChannel,
            selected: { channel: selectedChannel, version, cached, release, breaking },
            updateAvailable: isNewerVersion(version, currentVersion),
            fromCache: check.fromCache,
        };
    }

    private async check(options: UpdateOptions): Promise<void> {
        const json = options.json === true;
        try {
            const currentVersion = frameworkVersion();
            const channel = resolveChannel(options.channel);
            const result = await withSpinner(
                "Checking GitHub releases...",
                () =>
                    checkForUpdates({
                        currentVersion,
                        channel,
                        repo: frameworkRepository(),
                        force: options.cached !== true,
                        timeoutMs: parseTimeout(options.timeout, 8_000),
                    }),
                { json, successText: "Release checked." },
            );

            const breaking = result.breaking;
            const output: CommandResult = {
                schemaVersion: CLI_JSON_SCHEMA_VERSION,
                status: result.status,
                channel: result.channel,
                currentVersion,
                targetVersion: result.latest?.version ?? null,
                installedVersion: readInstalledVersion(this.workdir),
                updateAvailable: result.status === "update-available",
                breaking,
                fromCache: result.fromCache,
                release: result.latest,
                install: null,
                message:
                    result.status === "update-available"
                        ? `Update available: ${currentVersion} -> ${result.latest!.version}`
                        : result.status === "up-to-date"
                          ? `Raiton is up to date on the ${result.channel} channel.`
                          : `No release is published on the ${result.channel} channel yet.`,
            };

            if (options.quiet) return;
            if (json) print(output, true);
            else {
                renderCheck(output);
                if (result.latest?.breaking) {
                    print("Review the release notes before updating.");
                }
            }
        } catch (error) {
            fail(asCliError(error), json);
        }
    }

    private async apply(options: UpdateOptions): Promise<void> {
        const json = options.json === true;
        try {
            const selected = await withSpinner("Checking GitHub releases...", () => this.selectRelease(options), {
                json,
                successText: "Release checked.",
            });
            if (!selected.selected) {
                const output: CommandResult = {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    status: "no-release",
                    channel: selected.channel,
                    currentVersion: selected.currentVersion,
                    targetVersion: null,
                    installedVersion: readInstalledVersion(this.workdir),
                    updateAvailable: false,
                    breaking: false,
                    fromCache: selected.fromCache,
                    release: null,
                    install: null,
                    message: `No release is published on the ${selected.channel} channel yet.`,
                };
                if (json) print(output, true);
                else print(output.message);
                return;
            }

            const target = selected.selected;
            if (!selected.updateAvailable && options.force !== true) {
                const output: CommandResult = {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    status: "up-to-date",
                    channel: target.channel,
                    currentVersion: selected.currentVersion,
                    targetVersion: target.version,
                    installedVersion: readInstalledVersion(this.workdir),
                    updateAvailable: false,
                    breaking: target.breaking,
                    fromCache: selected.fromCache,
                    release: target.cached,
                    install: null,
                    message: `Raiton ${selected.currentVersion} is up to date on the ${target.channel} channel.`,
                };
                if (json) print(output, true);
                else {
                    print(output.message);
                    print(`Latest release: ${formatRelease(target.cached)}`);
                }
                return;
            }

            if (target.breaking && options.yes !== true && (json || !canPrompt(options))) {
                throw new CliError("The selected update may contain breaking changes", {
                    code: "BREAKING_UPDATE_CONFIRMATION_REQUIRED",
                    hint: "Review the release notes and re-run with --yes.",
                    exitCode: ExitCode.USAGE,
                    details: { release: target.cached },
                });
            }

            const cancelledOutput = (): CommandResult => ({
                schemaVersion: CLI_JSON_SCHEMA_VERSION,
                status: "cancelled",
                channel: target.channel,
                currentVersion: selected.currentVersion,
                targetVersion: target.version,
                installedVersion: readInstalledVersion(this.workdir),
                updateAvailable: true,
                breaking: target.breaking,
                fromCache: selected.fromCache,
                release: target.cached,
                install: null,
                message: "Update cancelled.",
            });

            if (canPrompt(options)) {
                if (target.breaking) {
                    print(`⚠ The selected update ${target.version} may contain breaking changes.`);
                    print(formatRelease(target.cached));
                }
                const proceed = await promptConfirm({
                    message: target.breaking
                        ? `Continue with the breaking update to ${target.version}?`
                        : `Update Raiton ${selected.currentVersion} -> ${target.version} (${target.channel})?`,
                    default: !target.breaking,
                    json,
                });
                if (!proceed) {
                    print(cancelledOutput().message);
                    return;
                }
            }

            const plan = planInstall(this.workdir, target.version, "raiton", {
                exact: options.exact !== false,
                manager: resolvePackageManager(options.manager),
            });

            if (options.dryRun) {
                const output: CommandResult = {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    status: "dry-run",
                    channel: target.channel,
                    currentVersion: selected.currentVersion,
                    targetVersion: target.version,
                    installedVersion: readInstalledVersion(this.workdir),
                    updateAvailable: true,
                    breaking: target.breaking,
                    fromCache: selected.fromCache,
                    release: target.cached,
                    install: { command: plan.command, args: plan.args, exitCode: null },
                    message: `Would run: ${plan.command} ${plan.args.join(" ")}`,
                };
                if (json) print(output, true);
                else {
                    print(output.message);
                    if (target.breaking) print("⚠ The release notes mention breaking changes.");
                }
                return;
            }

            if (!json && !options.quiet) {
                print(`Updating Raiton ${selected.currentVersion} -> ${target.version} (${target.channel})`);
                print(`Running: ${plan.command} ${plan.args.join(" ")}`);
            }

            const install = executeInstall(plan, { workdir: this.workdir });
            if (install.status !== 0) {
                throw new CliError(`${plan.command} exited with code ${install.status}`, {
                    code: "UPDATE_INSTALL_FAILED",
                    hint: "Check the package manager output and retry.",
                    exitCode: ExitCode.PREREQUISITE_MISSING,
                    details: {
                        command: `${plan.command} ${plan.args.join(" ")}`,
                        stdout: install.stdout.trim().slice(0, 4_000),
                        stderr: install.stderr.trim().slice(0, 4_000),
                    },
                });
            }
            const installedVersion = readInstalledVersion(this.workdir);
            const audit =
                options.audit === false
                    ? undefined
                    : auditCompatibility(this.workdir, {
                          expectedVersion: target.version,
                          timeoutMs: parseTimeout(options.timeout, 120_000),
                      });

            rememberRelease({
                currentVersion: installedVersion ?? target.version,
                channel: target.channel,
                repo: frameworkRepository(),
                latest: target.cached,
            });

            const errors = audit?.summary.errors ?? 0;
            const output: CommandResult = {
                schemaVersion: CLI_JSON_SCHEMA_VERSION,
                status: errors > 0 ? "updated-with-errors" : "updated",
                channel: target.channel,
                currentVersion: selected.currentVersion,
                targetVersion: target.version,
                installedVersion,
                updateAvailable: true,
                breaking: target.breaking,
                fromCache: selected.fromCache,
                release: target.cached,
                install: {
                    command: plan.command,
                    args: plan.args,
                    exitCode: install.status,
                    ...(!json && !options.quiet
                        ? {}
                        : {
                              stdout: install.stdout.trim().slice(0, 4_000),
                              stderr: install.stderr.trim().slice(0, 4_000),
                          }),
                },
                ...(audit ? { audit } : {}),
                message: `Raiton updated to ${installedVersion ?? target.version} on the ${target.channel} channel.`,
            };

            if (json) {
                print(output, true);
            } else {
                print(output.message);
                if (audit) {
                    print("");
                    renderAudit(audit);
                }
                if (errors > 0) {
                    print("");
                    print("Compatibility errors were detected. Review them before continuing development.");
                }
            }

            if (errors > 0) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
        } catch (error) {
            fail(asCliError(error), json);
        }
    }

    private async audit(options: UpdateOptions): Promise<void> {
        const json = options.json === true;
        try {
            const installedVersion = readInstalledVersion(this.workdir);
            const expected = options.release ? stripVersionPrefix(options.release) : installedVersion;
            const result = auditCompatibility(this.workdir, {
                expectedVersion: expected,
                timeoutMs: parseTimeout(options.timeout, 120_000),
            });

            const output = {
                schemaVersion: CLI_JSON_SCHEMA_VERSION,
                status: result.summary.errors > 0 ? "incompatible" : "compatible",
                ...result,
            };

            if (json) print(output, true);
            else renderAudit(result);

            if (result.summary.errors > 0) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
        } catch (error) {
            fail(asCliError(error), json);
        }
    }
}

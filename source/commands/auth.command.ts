import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";

interface CommonOptions {
    json?: boolean;
}

export default class AuthCommand extends RaitonCommand {
    public readonly name = "auth";
    public readonly description = "Inspect and diagnose authentication strategies and protected routes";

    public register(): void {
        const command = this.cli.command("auth").description(this.description);

        command
            .command("strategies")
            .description("List the registered authentication strategies")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: CommonOptions) => this.strategies(options).catch((error) => fail(error, options.json)));

        command
            .command("routes")
            .description("List the routes protected by an authentication policy")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: CommonOptions) => this.routes(options).catch((error) => fail(error, options.json)));

        command
            .command("check")
            .description("Validate the authentication configuration")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: CommonOptions) => this.check(options).catch((error) => fail(error, options.json)));
    }

    private async strategies(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const auth = manifest.auth ?? { enabled: false, strategies: [], routes: [], schemes: {}, env: [] };
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, enabled: auth.enabled, strategies: auth.strategies };
        if (options.json) {
            print(payload, true);
            return;
        }
        if (!auth.enabled) {
            print("Authentication is disabled (auth.enabled = false).");
            return;
        }
        for (const strategy of auth.strategies) {
            print(`  ${strategy.name} · ${strategy.type} · ${strategy.enabled ? "enabled" : "disabled"}`);
        }
        if (!auth.strategies.length) print("No strategy registered.");
    }

    private async routes(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const routes = manifest.auth?.routes ?? [];
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, routes };
        if (options.json) {
            print(payload, true);
            return;
        }
        for (const route of routes) {
            const flags = [
                route.public ? "public" : "protected",
                route.strategies.length ? `strategies=${route.strategies.join("|")}` : "",
                route.roles?.length ? `roles=${route.roles.join("|")}` : "",
                route.scopes?.length ? `scopes=${route.scopes.join("|")}` : "",
            ].filter(Boolean);
            print(`  ${route.method} ${route.path} · ${flags.join(" · ")}`);
        }
        if (!routes.length) print("No route declares an authentication policy.");
    }

    private async check(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const auth = manifest.auth;
        const errors: Array<{ code: string; strategy?: string; field: string; message: string; hint: string }> = [];

        if (auth?.enabled) {
            const names = new Set(
                auth.strategies.filter((strategy) => strategy.enabled).map((strategy) => strategy.name),
            );
            if (auth.defaultStrategy && !names.has(auth.defaultStrategy)) {
                errors.push({
                    code: "STRATEGY_INVALID",
                    strategy: auth.defaultStrategy,
                    field: "auth.defaultStrategy",
                    message: `Default strategy "${auth.defaultStrategy}" is not registered.`,
                    hint: "Add the strategy to auth.strategies or remove defaultStrategy.",
                });
            }
            for (const route of auth.routes) {
                for (const strategy of route.strategies) {
                    if (!names.has(strategy)) {
                        errors.push({
                            code: "STRATEGY_INVALID",
                            strategy,
                            field: `${route.method} ${route.path}`,
                            message: `Route references unknown strategy "${strategy}".`,
                            hint: "Register the strategy or fix @Authenticate().",
                        });
                    }
                }
            }
        }

        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: errors.length ? "invalid" : "valid",
            enabled: auth?.enabled ?? false,
            errors,
        };
        if (options.json) print(payload, true);
        else if (!errors.length) print("Authentication configuration is valid.");
        else for (const error of errors) print(`[${error.code}] ${error.field}: ${error.message}\n  → ${error.hint}`);

        if (errors.length) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }
}

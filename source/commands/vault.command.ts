import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";
import { VaultRuntime } from "../framework/vault/runtime.ts";

interface CommonOptions {
    json?: boolean;
}

export default class VaultCommand extends RaitonCommand {
    public readonly name = "vault";
    public readonly description = "Inspect the cryptographic vault and its keys";

    public register(): void {
        const root = this.cli.command("vault").description(this.description);

        root.command("doctor")
            .description("Check the vault provider and key inventory")
            .option("--json", "Emit a machine-readable document on stdout")
            .action((options: CommonOptions) => this.doctor(options).catch((error) => fail(error, options.json)));

        root.command("keys")
            .description("List vault keys and versions")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: CommonOptions) => this.keys(options).catch((error) => fail(error, options.json)));
    }

    private async doctor(options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const vault = VaultRuntime.get();
        const health = await vault.health();
        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, health }, true);
            return;
        }
        print(
            `vault: ${health.status} (provider=${health.provider}, keys=${health.keys})${health.message ? ` — ${health.message}` : ""}`,
        );
    }

    private async keys(options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const vault = VaultRuntime.get();
        const keys = await vault.provider.listKeys();
        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, keys }, true);
            return;
        }
        if (!keys.length) {
            print("No vault key exists yet. The first `encrypt()` call creates the default key lazily.");
            return;
        }
        print(
            [
                "ID".padEnd(32) + "VERSION".padEnd(10) + "STATUS".padEnd(12) + "CREATED",
                "-".repeat(32) + "-".repeat(10) + "-".repeat(12) + "-".repeat(24),
                ...keys.map(
                    (key) =>
                        `${key.id.padEnd(32)}${String(key.version).padEnd(10)}${key.status.padEnd(12)}${key.createdAt}`,
                ),
            ].join("\n"),
        );
    }
}

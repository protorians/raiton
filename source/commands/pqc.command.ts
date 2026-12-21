import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, ExitCode, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";
import { RaitonConfig } from "../core/config/config.ts";
import { PqcRuntime } from "../core/pqc/runtime.ts";
import { PQC_ALGORITHMS, PQC_SCHEME_IDS, algorithmInfo } from "../core/pqc/constants.ts";

interface CommonOptions {
    json?: boolean;
}

export default class PqcCommand extends RaitonCommand {
    public readonly name = "pqc";
    public readonly description = "Inspect post-quantum encryption, signatures and keys";

    public register(): void {
        const root = this.cli.command("pqc").description(this.description);

        root.command("doctor")
            .description("Check the PQC module, provider, schemas and key inventory")
            .option("--json", "Emit a machine-readable document on stdout")
            .action((options: CommonOptions) => this.doctor(options).catch((error) => fail(error, options.json)));

        root.command("keys")
            .description("List PQC keys and versions (no secret material)")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: CommonOptions) => this.keys(options).catch((error) => fail(error, options.json)));

        root.command("algorithms")
            .description("List supported PQC schemes and algorithms")
            .option("--json", "Emit a machine-readable document on stdout")
            .action((options: CommonOptions) => this.algorithms(options).catch((error) => fail(error, options.json)));
    }

    protected async configure(options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        if (RaitonConfig.get("pqc")?.enabled && !PqcRuntime.has()) {
            await PqcRuntime.configureFromProject().catch(() => undefined);
        }
    }

    private async doctor(options: CommonOptions): Promise<void> {
        await this.configure(options);
        const health = await PqcRuntime.health();
        const diagnostics = await PqcRuntime.diagnostics();
        const config = RaitonConfig.get("pqc") ?? {};
        const document = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            enabled: config.enabled === true,
            operational: health.status !== "down",
            config: {
                provider: config.provider ?? "auto",
                defaultScheme: config.defaultScheme ?? "hybrid-x25519-ml-kem-768",
                defaultSignature: config.defaultSignature ?? "ml-dsa-65",
                enforceHybrid: config.enforceHybrid === true,
                allowLegacyDecrypt: config.allowLegacyDecrypt === true,
                maxPayloadBytes: config.maxPayloadBytes ?? 16 * 1024 * 1024,
            },
            health,
            diagnostics,
        };
        if (options.json) {
            print(document, true);
        } else {
            print(
                `pqc: ${config.enabled ? health.status : "disabled"} (provider=${health.provider}, keys=${health.keys})` +
                    `${health.reason ? ` — ${health.reason}` : ""}`,
            );
            for (const diagnostic of diagnostics) {
                print(`[${diagnostic.severity}] ${diagnostic.code}: ${diagnostic.message}`);
            }
        }
        if (config.enabled === true && health.status === "down") {
            process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
        }
    }

    private async keys(options: CommonOptions): Promise<void> {
        await this.configure(options);
        const records = PqcRuntime.has() ? await PqcRuntime.get().records() : [];
        const keys = records.map((record) => ({
            id: record.id,
            version: record.version,
            usage: record.usage,
            algorithm: record.algorithm,
            status: record.status,
            createdAt: record.createdAt,
            hasPublicKey: Boolean(record.publicKey),
        }));
        if (options.json) {
            print(
                { schemaVersion: CLI_JSON_SCHEMA_VERSION, enabled: RaitonConfig.get("pqc")?.enabled === true, keys },
                true,
            );
            return;
        }
        if (!keys.length) {
            print("No PQC key exists yet. Configure pqc.defaultKeyId or call generateKeyPair().");
            return;
        }
        print(
            [
                "ID".padEnd(36) +
                    "VERSION".padEnd(10) +
                    "USAGE".padEnd(12) +
                    "ALGORITHM".padEnd(24) +
                    "STATUS".padEnd(12) +
                    "CREATED",
                "-".repeat(36) + "-".repeat(10) + "-".repeat(12) + "-".repeat(24) + "-".repeat(12) + "-".repeat(24),
                ...keys.map(
                    (key) =>
                        `${key.id.padEnd(36)}${String(key.version).padEnd(10)}${key.usage.padEnd(12)}${key.algorithm.padEnd(24)}${key.status.padEnd(12)}${key.createdAt}`,
                ),
            ].join("\n"),
        );
    }

    private async algorithms(options: CommonOptions): Promise<void> {
        await this.configure(options);
        const enabled = RaitonConfig.get("pqc")?.enabled === true;
        if (!enabled) {
            if (options.json) {
                print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, enabled: false, schemes: [], algorithms: [] }, true);
            } else {
                print("PQC is disabled. Enable pqc.enabled to inspect available algorithms.");
            }
            return;
        }
        const capabilities = PqcRuntime.has() ? PqcRuntime.get().capabilities() : undefined;
        const available = new Set(
            capabilities?.algorithms.filter((item) => item.available).map((item) => item.id) ?? [],
        );
        const algorithms = (capabilities?.algorithms ?? PQC_ALGORITHMS.map((id) => algorithmInfo(id, false))).map(
            (item) => ({
                id: item.id,
                family: item.family,
                standard: item.standard,
                securityLevel: item.securityLevel,
                available: available.has(item.id),
            }),
        );
        const document = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            enabled: true,
            provider: capabilities?.provider ?? String(RaitonConfig.get("pqc")?.provider ?? "auto"),
            schemes: PQC_SCHEME_IDS,
            signatures: capabilities?.signature ?? [],
            algorithms,
        };
        if (options.json) {
            print(document, true);
            return;
        }
        print(
            [
                "ALGORITHM".padEnd(26) + "FAMILY".padEnd(12) + "STANDARD".padEnd(20) + "AVAILABLE",
                "-".repeat(26) + "-".repeat(12) + "-".repeat(20) + "-".repeat(10),
                ...algorithms.map(
                    (item) =>
                        `${item.id.padEnd(26)}${item.family.padEnd(12)}${item.standard.padEnd(20)}${item.available ? "yes" : "no"}`,
                ),
            ].join("\n"),
        );
    }
}

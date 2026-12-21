import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, ExitCode, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";

interface CommonOptions {
    json?: boolean;
}

export default class CqrsCommand extends RaitonCommand {
    public readonly name = "cqrs";
    public readonly description = "Inspect CQRS commands, queries and handlers";

    public register(): void {
        const command = this.cli.command("cqrs").description(this.description);

        command
            .command("list")
            .description("List commands, queries and handlers")
            .option("--json", "JSON output")
            .action((options: CommonOptions) => this.list(options).catch((error) => fail(error, options.json)));

        command
            .command("graph")
            .description("Emit the command/query handler graph")
            .option("--json", "JSON output")
            .action((options: CommonOptions) => this.graph(options).catch((error) => fail(error, options.json)));

        command
            .command("check")
            .description("Validate handler coverage and duplicates")
            .option("--json", "JSON output")
            .action((options: CommonOptions) => this.check(options).catch((error) => fail(error, options.json)));
    }

    private async list(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const cqrs = manifest.cqrs ?? { enabled: false, commands: [], queries: [], versions: {} };
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, ...cqrs };
        if (options.json) {
            print(payload, true);
            return;
        }
        print(`CQRS: ${cqrs.enabled ? "enabled" : "disabled"}`);
        for (const handler of [...cqrs.commands, ...cqrs.queries]) {
            print(`  ${handler.kind} ${handler.name}@${handler.version} → ${handler.handler}.${handler.method}`);
        }
        if (!cqrs.commands.length && !cqrs.queries.length) print("No handler registered.");
    }

    private async graph(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const cqrs = manifest.cqrs;
        const nodes: Array<{ id: string; type: string }> = [];
        const edges: Array<{ from: string; to: string; type: string }> = [];
        for (const handler of [...(cqrs?.commands ?? []), ...(cqrs?.queries ?? [])]) {
            const contract = `${handler.kind}:${handler.name}@${handler.version}`;
            nodes.push({ id: contract, type: handler.kind });
            nodes.push({ id: handler.handler, type: "handler" });
            edges.push({ from: contract, to: handler.handler, type: "handled-by" });
        }
        const dedupe = (items: Array<{ id: string; type: string }>) => [
            ...new Map(items.map((item) => [`${item.type}:${item.id}`, item])).values(),
        ];
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, nodes: dedupe(nodes), edges };
        if (options.json) print(payload, true);
        else for (const edge of edges) print(`${edge.from} --${edge.type}--> ${edge.to}`);
    }

    private async check(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const cqrs = manifest.cqrs;
        const errors: Array<{ code: string; contract: string; message: string; hint: string }> = [];
        if (cqrs?.enabled) {
            for (const handler of [...cqrs.commands, ...cqrs.queries]) {
                if (!handler.handler || handler.handler === "AnonymousArtifact") {
                    errors.push({
                        code: handler.kind === "command" ? "COMMAND_HANDLER_NOT_FOUND" : "QUERY_HANDLER_NOT_FOUND",
                        contract: `${handler.name}@${handler.version}`,
                        message: `No ${handler.kind} handler was resolved.`,
                        hint: "Decorate the handler class with @CommandHandler/@QueryHandler.",
                    });
                }
            }
        }
        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            status: errors.length ? "invalid" : "valid",
            enabled: cqrs?.enabled ?? false,
            errors,
        };
        if (options.json) print(payload, true);
        else if (!errors.length) print("CQRS configuration is valid.");
        else
            for (const error of errors) print(`[${error.code}] ${error.contract}: ${error.message}\n  → ${error.hint}`);
        if (errors.length) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }
}

import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, fail, print } from "../bin/cli-output.ts";
import { loadProject } from "../bin/project-utils.ts";
import { AgentRegistry } from "../core/agents/store.ts";
import type { AgentDefinition } from "../types/agent.ts";

interface CommonOptions {
    json?: boolean;
}

function describe(agent: AgentDefinition) {
    return {
        name: agent.name,
        description: agent.description,
        model: agent.model,
        provider: agent.provider,
        maxSteps: agent.maxSteps,
        instructions: agent.instructions,
        tools: (agent.tools ?? []).map((tool) => (typeof tool === "string" ? tool : tool.name)),
        guardrails: (agent.guardrails ?? []).map((guardrail) => guardrail.name),
    };
}

export default class AgentCommand extends RaitonCommand {
    public readonly name = "agent";
    public readonly description = "Inspect AI agents declared by the project";

    public register(): void {
        const root = this.cli.command("agent").description(this.description);

        root.command("list")
            .description("List registered agents")
            .option("--json", "Emit a machine-readable list on stdout")
            .action((options: CommonOptions) => this.list(options).catch((error) => fail(error, options.json)));

        root.command("inspect <name>")
            .description("Describe one agent")
            .option("--json", "Emit a machine-readable document on stdout")
            .action((name: string, options: CommonOptions) =>
                this.inspect(name, options).catch((error) => fail(error, options.json)),
            );
    }

    private async list(options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const agents = AgentRegistry.list().map(describe);
        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, agents }, true);
            return;
        }
        if (!agents.length) {
            print("No agent registered. Add an `*.agent.ts` artifact or call `defineAgent()`.");
            return;
        }
        print(
            [
                "NAME".padEnd(24) + "MODEL".padEnd(20) + "TOOLS",
                "-".repeat(24) + "-".repeat(20) + "-".repeat(20),
                ...agents.map(
                    (agent) =>
                        `${agent.name.padEnd(24)}${(agent.model ?? "-").padEnd(20)}${agent.tools.join(", ") || "-"}`,
                ),
            ].join("\n"),
        );
    }

    private async inspect(name: string, options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const agent = AgentRegistry.get(name);
        if (!agent) {
            throw new CliError(`Agent "${name}" was not found`, {
                code: "AGENT_NOT_FOUND",
                hint: "Run `raiton agent list` to inspect registered agents.",
            });
        }
        print(describe(agent), options.json);
    }
}

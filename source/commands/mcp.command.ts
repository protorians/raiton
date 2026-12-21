import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print, silenceStdout } from "../bin/cli-output.ts";
import { canPrompt, promptConfirm, promptInput, promptSelect, withSpinner } from "../bin/cli-ui.ts";
import { loadProject } from "../bin/project-utils.ts";
import { getMcpServer, getMcpServerRegistry } from "../core/mcp/metadata.ts";
import { RaitonConfig } from "../core/config/config.ts";
import { handleMcpRequest } from "../framework/mcp/handler.ts";
import { runAllConformance } from "../framework/mcp/conformance.ts";
import { serveMcpStdio } from "../framework/mcp/stdio.ts";
import { serveMcpHttp } from "../framework/mcp/http-server.ts";
import type { McpInvocationContext } from "../types/index.ts";
import { createDebugMcpEntry } from "../debug/mcp.ts";
import { enableCliDebug } from "../debug/cli.ts";
import { serveDebugMcpHttp } from "../debug/mcp-http.ts";

interface ListOptions {
    json?: boolean;
}

interface InspectOptions {
    json?: boolean;
}

interface TestOptions {
    args?: string;
    scopes?: string;
    json?: boolean;
}

interface ServeOptions {
    stdio?: boolean;
    http?: boolean;
    port?: string;
    hostname?: string;
    token?: string;
    json?: boolean;
}

interface ConformanceOptions {
    json?: boolean;
}

interface DebugOptions {
    stdio?: boolean;
    http?: boolean;
    port?: string;
    hostname?: string;
    token?: string;
    json?: boolean;
}

function parseArgs(value?: string): Record<string, any> {
    if (!value) return {};
    try {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("arguments must be a JSON object");
        }
        return parsed;
    } catch (error: any) {
        throw new CliError(`Invalid --args JSON: ${error.message}`, {
            code: "INVALID_ARGUMENTS",
            hint: 'Pass a JSON object, for example --args \'{"a":1,"b":2}\'.',
            exitCode: ExitCode.USAGE,
        });
    }
}

function parsePort(value: string | undefined, fallback: number): number {
    if (value === undefined || value === "") return fallback;
    const port = Number(value);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new CliError(`Invalid port: ${value}`, {
            code: "INVALID_OPTION",
            hint: "Pass an integer between 0 and 65535.",
            exitCode: ExitCode.USAGE,
        });
    }
    return port;
}

function waitForSignal(): Promise<void> {
    return new Promise<void>((resolve) => {
        process.once("SIGINT", () => resolve());
        process.once("SIGTERM", () => resolve());
    });
}

export default class McpCommand extends RaitonCommand {
    public readonly name = "mcp";
    public readonly description = "Inspect, test and serve MCP servers";

    public register(): void {
        const command = this.cli.command("mcp").description(this.description);

        command
            .command("list")
            .description("List MCP servers and their tools")
            .option("--json", "Emit JSON on stdout")
            .action((options: ListOptions) => this.list(options).catch((error) => fail(error, options.json)));

        command
            .command("inspect [server]")
            .description("Show the schemas and safety annotations of an MCP server")
            .option("--json", "Emit JSON on stdout")
            .action((server: string | undefined, options: InspectOptions) =>
                this.inspect(server, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("test [target]")
            .description("Call a tool; target is <server>.<tool> or <tool>")
            .option("--args <json>", "JSON object of tool arguments", "{}")
            .option("--scopes <scopes>", "Comma-separated scopes for the call", "")
            .option("--json", "Emit JSON on stdout")
            .action((target: string | undefined, options: TestOptions) =>
                this.test(target, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("serve [server]")
            .description("Serve an MCP server over stdin/stdout or streamable HTTP")
            .option("--stdio", "Serve over stdin/stdout (default)")
            .option("--http", "Serve over streamable HTTP")
            .option("--port <port>", "HTTP port", "5711")
            .option("--hostname <host>", "HTTP host", "127.0.0.1")
            .option("--token <token>", "Token required by the HTTP transport")
            .option("--json", "Emit JSON (not compatible with a long-running server)")
            .action((server: string | undefined, options: ServeOptions) =>
                this.serve(server, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("conformance [server]")
            .description("Run the shared HTTP and stdio MCP conformance suite")
            .option("--json", "Emit JSON on stdout")
            .action((server: string | undefined, options: ConformanceOptions) =>
                this.conformance(server, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("debug")
            .description("Serve the AI-assisted debug MCP server (stdio or HTTP)")
            .option("--stdio", "Serve newline-delimited JSON-RPC over stdin/stdout (default)")
            .option("--http", "Serve streamable HTTP on a local port")
            .option("--port <port>", "HTTP port", "5711")
            .option("--hostname <host>", "HTTP host", "127.0.0.1")
            .option("--token <token>", "Token required by the HTTP transport")
            .option("--json", "Emit JSON (not compatible with a long-running server)")
            .action((options: DebugOptions) => this.debug(options).catch((error) => fail(error, options.json)));
    }

    /**
     * Keep stdout machine-readable: framework and MCP audit logs are redirected
     * to stderr while a `--json` command runs.
     */
    private async withJson<T>(json: boolean | undefined, callable: () => Promise<T>): Promise<T> {
        return json ? silenceStdout(callable) : callable();
    }

    private serverNames(): string[] {
        return [...getMcpServerRegistry().keys()];
    }

    /** Prompt for an MCP server when the command omitted it. */
    private async resolveServer(
        name: string | undefined,
        options: { json?: boolean },
        action: string,
    ): Promise<string> {
        if (name) return name;
        if (!canPrompt(options)) {
            throw new CliError("Missing MCP server", {
                code: "MISSING_ARGUMENT",
                hint: `Pass a server name, for example \`raiton mcp ${action} math\`.`,
                exitCode: ExitCode.USAGE,
            });
        }
        const names = this.serverNames();
        if (!names.length) {
            throw new CliError("No MCP server registered", {
                code: "MCP_SERVER_NOT_FOUND",
                hint: "Add a `@McpServer` class in a `*.mcp.ts` file.",
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }
        if (names.length === 1) return names[0];
        return promptSelect({
            message: `Which MCP server do you want to ${action}?`,
            choices: names.map((value) => ({
                name: value,
                value,
                description: getMcpServer(value)?.metadata?.description ?? getMcpServer(value)?.path,
            })),
            json: options.json,
        });
    }

    private async list(options: ListOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, servers: manifest.mcp }, true);
            return;
        }
        if (!manifest.mcp.length) {
            print("No MCP server registered.");
            return;
        }
        for (const server of manifest.mcp) {
            print(`${server.server}  ${server.path}  (${server.tools.length} tool(s))`);
            for (const tool of server.tools) {
                print(`  - ${tool.name}${tool.exposed ? "" : " [hidden: destructive]"}`);
            }
        }
    }

    private async inspect(name: string | undefined, options: InspectOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const resolved = await this.resolveServer(name, options, "inspect");
        const entry = getMcpServer(resolved);
        if (!entry) {
            throw new CliError(`MCP server not found: ${resolved}`, {
                code: "MCP_SERVER_NOT_FOUND",
                hint: `Available servers: ${[...getMcpServerRegistry().keys()].join(", ") || "none"}.`,
                exitCode: ExitCode.USAGE,
            });
        }

        const payload = {
            server: entry.name,
            path: entry.path,
            version: entry.version,
            description: entry.description,
            exposeDestructive: entry.metadata.exposeDestructive,
            tools: entry.metadata.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                inputSchema: tool.inputSchema,
                outputSchema: tool.outputSchema,
                annotations: tool.annotations,
                scopes: tool.scopes,
                exposed:
                    !(tool.annotations?.destructiveHint === true || tool.destructive === true) ||
                    entry.metadata.exposeDestructive === true ||
                    RaitonConfig.get("mcp")?.exposeDestructive === true,
            })),
            prompts: entry.metadata.prompts,
            resources: entry.metadata.resources,
            resourceTemplates: entry.metadata.resourceTemplates,
        };

        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, ...payload }, true);
            return;
        }

        print(`${payload.server} ${payload.path} (${payload.version})`);
        for (const tool of payload.tools) {
            print(`  - ${tool.name}${tool.exposed ? "" : " [hidden]"}: ${tool.description ?? ""}`);
            if (tool.inputSchema) print(`      input: ${JSON.stringify(tool.inputSchema)}`);
            if (tool.outputSchema) print(`      output: ${JSON.stringify(tool.outputSchema)}`);
            if (tool.annotations) print(`      annotations: ${JSON.stringify(tool.annotations)}`);
        }
    }

    private async test(target: string | undefined, options: TestOptions): Promise<void> {
        const payload = await this.withJson(options.json, async () => {
            await loadProject(this.workdir, options.json);

            let serverName: string | undefined;
            let toolName: string | undefined;
            if (target?.includes(".")) {
                [serverName, toolName] = target.split(".", 2);
            } else if (target) {
                serverName = [...getMcpServerRegistry().keys()][0];
                toolName = target;
            }

            serverName = await this.resolveServer(serverName, options, "test");
            const entry = getMcpServer(serverName);
            if (!entry) {
                throw new CliError(`MCP server not found: ${serverName}`, {
                    code: "MCP_SERVER_NOT_FOUND",
                    hint: `Available servers: ${[...getMcpServerRegistry().keys()].join(", ") || "none"}.`,
                    exitCode: ExitCode.USAGE,
                });
            }

            if (!toolName) {
                if (!canPrompt(options)) {
                    throw new CliError("Missing MCP tool", {
                        code: "MISSING_ARGUMENT",
                        hint: `Pass a tool name, for example \`raiton mcp test ${entry.name}.<tool>\`.`,
                        exitCode: ExitCode.USAGE,
                    });
                }
                toolName = await promptSelect({
                    message: `Which tool do you want to call on ${entry.name}?`,
                    choices: entry.metadata.tools.map((tool) => ({
                        name: tool.name,
                        value: tool.name,
                        description:
                            tool.description ?? (tool.annotations?.destructiveHint ? "destructive" : undefined),
                    })),
                    json: options.json,
                });
            }

            const tool = entry.metadata.tools.find((item) => item.name === toolName);
            let argsValue = options.args ?? "{}";
            const requiredArguments = Array.isArray((tool?.inputSchema as any)?.required)
                ? ((tool?.inputSchema as any).required as string[])
                : [];

            if (canPrompt(options) && Object.keys(parseArgs(argsValue)).length === 0 && requiredArguments.length > 0) {
                argsValue = await promptInput({
                    message: `JSON arguments for ${toolName} (required: ${requiredArguments.join(", ")})`,
                    default: "{}",
                    validate: (value) => {
                        try {
                            parseArgs(value);
                            return true;
                        } catch (error: any) {
                            return error?.message ?? "Invalid JSON object.";
                        }
                    },
                    json: options.json,
                });
            }

            const destructive = tool?.annotations?.destructiveHint === true || (tool as any)?.destructive === true;
            if (destructive && canPrompt(options)) {
                const proceed = await promptConfirm({
                    message: `${entry.name}.${toolName} is marked destructive. Call it anyway?`,
                    default: false,
                    json: options.json,
                });
                if (!proceed) {
                    throw new CliError("MCP tool call cancelled", {
                        code: "CANCELLED",
                        hint: "No tool was called.",
                        exitCode: ExitCode.SUCCESS,
                    });
                }
            }

            const context: McpInvocationContext = {
                actor: "raiton-cli",
                transport: "streamable-http",
                scopes: (options.scopes ?? "")
                    .split(",")
                    .map((scope) => scope.trim())
                    .filter(Boolean),
            };

            const handled = await withSpinner(
                `Calling ${entry.name}.${toolName}...`,
                () =>
                    handleMcpRequest(
                        entry,
                        {
                            jsonrpc: "2.0",
                            id: 1,
                            method: "tools/call",
                            params: { name: toolName!, arguments: parseArgs(argsValue) },
                        },
                        context,
                    ),
                { json: options.json, successText: `${entry.name}.${toolName} completed.` },
            );

            const message: any = Array.isArray(handled.message) ? handled.message[0] : handled.message;
            if (message?.error) {
                throw new CliError(message.error.message, {
                    code: "MCP_CALL_FAILED",
                    hint: `Run \`raiton mcp inspect ${entry.name}\` to check the tool name and input schema.`,
                    exitCode: ExitCode.USAGE,
                });
            }

            return { entry, toolName: toolName!, result: message?.result };
        });

        if (options.json) {
            print(
                {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    server: payload.entry.name,
                    tool: payload.toolName,
                    ok: !payload.result?.isError,
                    result: payload.result,
                },
                true,
            );
        } else {
            print(JSON.stringify(payload.result, null, 2));
        }

        if (payload.result?.isError) process.exitCode = ExitCode.USAGE;
    }

    private async serve(name: string | undefined, options: ServeOptions): Promise<void> {
        if (options.json) {
            throw new CliError("`mcp serve` is a long-running server and cannot emit a single JSON document", {
                code: "INVALID_OPTION",
                hint: "Omit --json when serving an MCP transport.",
                exitCode: ExitCode.USAGE,
            });
        }
        if (options.stdio && options.http) {
            throw new CliError("Choose one MCP transport: --stdio or --http", {
                code: "INVALID_OPTION",
                hint: "Run `raiton mcp serve --stdio` or `raiton mcp serve --http`.",
                exitCode: ExitCode.USAGE,
            });
        }
        if (!options.stdio && !options.http && canPrompt(options)) {
            const transport = await promptSelect({
                message: "Which MCP transport do you want to serve?",
                choices: [
                    { name: "stdio", value: "stdio", description: "Newline-delimited JSON-RPC on stdin/stdout" },
                    { name: "http", value: "http", description: "Streamable HTTP on a local port" },
                ],
                default: "stdio",
                json: options.json,
            });
            if (transport === "http") options.http = true;
            else options.stdio = true;
        }

        // stdout is the stdio protocol channel: silence every incidental log
        // while booting the project.
        await loadProject(this.workdir, true);
        const resolvedName = await this.resolveServer(name, options, "serve");
        const entry = getMcpServer(resolvedName);
        if (!entry) {
            throw new CliError(`MCP server not found: ${resolvedName}`, {
                code: "MCP_SERVER_NOT_FOUND",
                hint: "Add a `@McpServer` class in a `*.mcp.ts` file.",
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }

        if (options.http) {
            const server = await serveMcpHttp(entry, {
                hostname: options.hostname,
                port: parsePort(options.port, 5711),
                paths: [entry.path || "/mcp"],
                token: options.token,
                context: {
                    transport: "streamable-http",
                    actor: "raiton-cli",
                    scopes: [],
                },
            });
            process.stderr.write(`[raiton:mcp] ${entry.name} HTTP listening on ${server.url}\n`);
            await waitForSignal();
            await server.close();
            return;
        }

        process.stderr.write(`[raiton:mcp] serving ${entry.name} over stdio\n`);
        await serveMcpStdio(entry);
    }

    private async conformance(name: string | undefined, options: ConformanceOptions): Promise<void> {
        const payload = await this.withJson(options.json, async () => {
            await loadProject(this.workdir, options.json);
            const resolvedName = await this.resolveServer(name, options, "run the conformance suite against");
            const entry = getMcpServer(resolvedName);
            if (!entry) {
                throw new CliError(`MCP server not found: ${resolvedName}`, {
                    code: "MCP_SERVER_NOT_FOUND",
                    hint: "Add a `@McpServer` class in a `*.mcp.ts` file.",
                    exitCode: ExitCode.PREREQUISITE_MISSING,
                });
            }

            const results = await withSpinner("Running the MCP conformance suite...", () => runAllConformance(entry), {
                json: options.json,
                successText: "MCP conformance suite complete.",
            });
            return { results, passed: results.every((result) => result.passed) };
        });

        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, ...payload }, true);
        } else {
            for (const result of payload.results) {
                print(`${result.passed ? "PASS" : "FAIL"} ${result.transport}`);
                for (const check of result.checks) {
                    print(`  ${check.passed ? "ok" : "fail"} ${check.name}${check.detail ? ` (${check.detail})` : ""}`);
                }
            }
        }

        if (!payload.passed) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }

    private async debug(options: DebugOptions): Promise<void> {
        if (options.json) {
            throw new CliError("`mcp debug` is a long-running server and cannot emit a single JSON document", {
                code: "INVALID_OPTION",
                hint: "Omit --json when serving the debug MCP server.",
                exitCode: ExitCode.USAGE,
            });
        }
        if (options.stdio && options.http) {
            throw new CliError("Choose one MCP transport: --stdio or --http", {
                code: "INVALID_OPTION",
                hint: "Run `raiton mcp debug --stdio` or `raiton mcp debug --http`.",
                exitCode: ExitCode.USAGE,
            });
        }

        const { application } = await loadProject(this.workdir, true);
        const runtime = enableCliDebug(application, this.workdir);
        const entry = createDebugMcpEntry(runtime.config.mcp.path);
        const scopes = ["debug:read", "debug:call", "debug:replay", "debug:admin"];
        const context: McpInvocationContext = {
            actor: "raiton-debug-cli",
            transport: "stdio",
            scopes,
        };

        if (options.http) {
            const port = parsePort(options.port, 5711);
            const server = await serveDebugMcpHttp(entry, {
                hostname: options.hostname,
                port,
                token: options.token,
                scopes,
            });
            process.stderr.write(`[raiton:debug] MCP HTTP listening on ${server.url}\n`);
            await waitForSignal();
            await server.close();
            return;
        }

        process.stderr.write("[raiton:debug] serving debug MCP over stdio\n");
        await serveMcpStdio(entry, { context });
    }
}

import type { McpServerRegistrationInterface } from "../types/mcp.ts";
import { serveMcpHttp, type McpHttpServer } from "../framework/mcp/http-server.ts";

export interface DebugMcpHttpOptions {
    hostname?: string;
    port?: number;
    token?: string;
    scopes?: string[];
}

export type DebugMcpHttpServer = McpHttpServer;

/**
 * Standalone debug MCP HTTP server used by `raiton mcp debug --http`.
 * The shared `serveMcpHttp` transport keeps annotations, scopes, audit and
 * error shapes identical to a normal `raiton mcp serve --http`.
 */
export async function serveDebugMcpHttp(
    entry: McpServerRegistrationInterface,
    options: DebugMcpHttpOptions = {},
): Promise<DebugMcpHttpServer> {
    return serveMcpHttp(entry, {
        hostname: options.hostname,
        port: options.port ?? 5711,
        // Accept both the historical path and the generic /mcp endpoint.
        paths: ["/__raiton/mcp", "/mcp"],
        token: options.token,
        context: {
            transport: "streamable-http",
            actor: "raiton-debug-cli",
            scopes: options.scopes ?? ["debug:read", "debug:call", "debug:replay"],
        },
    });
}

import type { McpInvocationContext, McpServerRegistrationInterface } from "../../types/index.ts";
import { SESSION_HEADER, mcpHandleGet, mcpHandlePost } from "./streamable-http.ts";
import { isBunUsed, isDenoUsed } from "../../bin/constants.ts";

export interface McpHttpServerOptions {
    hostname?: string;
    port?: number;
    /** Endpoint paths accepted by the server. The first one is advertised. */
    paths?: string[];
    /** Optional bearer/debug token required by every request. */
    token?: string;
    context?: McpInvocationContext;
}

export interface McpHttpServer {
    url: string;
    close(): Promise<void>;
}

function normalizePath(path: string): string {
    const value = path.startsWith("/") ? path : `/${path}`;
    return value.replace(/\/+/g, "/").replace(/\/+$/, "") || "/";
}

function safeCompare(left: string, right: string): boolean {
    if (left.length !== right.length) return false;
    let difference = 0;
    for (let index = 0; index < left.length; index++) {
        difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
    }
    return difference === 0;
}

function readToken(headers: any): string | undefined {
    if (!headers) return undefined;
    const read = (name: string): string | undefined => {
        if (typeof headers.get === "function") {
            const value = headers.get(name);
            if (value) return String(value);
        }
        const lower = name.toLowerCase();
        for (const [key, value] of Object.entries(headers)) {
            if (key.toLowerCase() === lower && value !== undefined) return String(value);
        }
        return undefined;
    };
    const direct = read("x-raiton-mcp-token") ?? read("x-raiton-debug-token");
    if (direct) return direct;
    const authorization = read("authorization");
    if (authorization?.toLowerCase().startsWith("bearer ")) return authorization.slice(7).trim();
    return undefined;
}

function jsonResponse(body: any, status = 200, sessionId?: string): Response {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (sessionId) headers[SESSION_HEADER] = sessionId;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
}

/**
 * Serve a registered MCP server over streamable HTTP on Bun, Deno or Node.
 * The same handler as the application transport is used, so annotations,
 * scopes, audit and error shapes stay identical.
 */
export async function serveMcpHttp(
    entry: McpServerRegistrationInterface,
    options: McpHttpServerOptions = {},
): Promise<McpHttpServer> {
    const hostname = options.hostname || "127.0.0.1";
    const displayHostname = hostname === "0.0.0.0" ? "localhost" : hostname;
    const port = options.port ?? 5711;
    const paths = [...new Set((options.paths?.length ? options.paths : ["/mcp"]).map(normalizePath))];
    const advertised = paths[0];
    const context: McpInvocationContext = {
        transport: "streamable-http",
        actor: "raiton-cli",
        scopes: [],
        ...options.context,
    };

    const handler = async (request: Request): Promise<Response> => {
        const url = new URL(request.url);
        if (!paths.includes(url.pathname)) {
            return new Response(JSON.stringify({ error: "Not Found" }), {
                status: 404,
                headers: { "content-type": "application/json" },
            });
        }
        if (options.token) {
            const supplied = readToken(request.headers);
            if (!supplied || !safeCompare(supplied, options.token)) {
                return jsonResponse(
                    {
                        jsonrpc: "2.0",
                        id: null,
                        error: { code: -32001, message: "A valid MCP token is required" },
                    },
                    401,
                );
            }
        }

        if (request.method === "GET") {
            const session = request.headers.get(SESSION_HEADER) ?? undefined;
            const result = mcpHandleGet(entry, session);
            return jsonResponse(result.body, result.status, result.headers[SESSION_HEADER]);
        }

        if (request.method !== "POST") {
            return new Response("Method Not Allowed", { status: 405 });
        }

        let body: any;
        try {
            body = await request.json();
        } catch {
            return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
        }

        const session = request.headers.get(SESSION_HEADER) ?? undefined;
        const result = await mcpHandlePost(entry, body, session, context);
        return jsonResponse(result.body, result.status, result.headers[SESSION_HEADER]);
    };

    if (isBunUsed && typeof (globalThis as any).Bun?.serve === "function") {
        const server = (globalThis as any).Bun.serve({ hostname, port, fetch: handler });
        return {
            url: `http://${displayHostname}:${server.port ?? port}${advertised}`,
            async close() {
                server.stop?.(true);
            },
        };
    }

    if (isDenoUsed && typeof (globalThis as any).Deno?.serve === "function") {
        const controller = new AbortController();
        const server = (globalThis as any).Deno.serve(
            {
                hostname,
                port,
                signal: controller.signal,
                onListen: () => undefined,
            },
            handler,
        );
        return {
            url: `http://${displayHostname}:${(server as any).addr?.port ?? port}${advertised}`,
            async close() {
                controller.abort();
                await server.finished;
            },
        };
    }

    const http = await import("node:http");
    const server = http.createServer(async (request, response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks).toString("utf-8");
        const headers = new Headers();
        for (const [key, value] of Object.entries(request.headers)) {
            if (value === undefined) continue;
            headers.set(key, Array.isArray(value) ? value.join(",") : value);
        }
        const webRequest = new Request(`http://${hostname}:${port}${request.url}`, {
            method: request.method,
            headers,
            ...(body ? { body } : {}),
        });
        const webResponse = await handler(webRequest);
        response.statusCode = webResponse.status;
        webResponse.headers.forEach((value, key) => response.setHeader(key, value));
        response.end(await webResponse.text());
    });

    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, hostname, () => resolve());
    });

    const address = server.address();
    const actualPort = typeof address === "object" && address ? address.port : port;
    return {
        url: `http://${displayHostname}:${actualPort}${advertised}`,
        async close() {
            await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
        },
    };
}

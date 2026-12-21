import { RuntimeAdapterInterface, RuntimeServerOptionsInterface } from "../../../types/index.ts";
import { Logger } from "@protorians/logger";
import { getRealIp } from "../../utilities/index.ts";
import { findSocketForPath, getSocketRegistry } from "../../../core/socket/index.ts";
import { SocketBackpressureManager, resolveBackpressurePolicy } from "../../../core/socket/backpressure.ts";
import { Injection } from "../../../core/injection/index.ts";
import { RaitonResponses } from "../../responses/helpers.ts";
import { HttpStatus } from "../../enums/http-status.enum.ts";

export interface BunServeOptionsSnapshot {
    development: boolean;
    http2: boolean;
    reusePort: boolean;
    idleTimeout?: number;
    tls?: boolean;
}

function makeError(message: string, code: string): Error {
    const error = new Error(message) as any;
    error.code = code;
    return error;
}

function isBytes(value: any): value is Uint8Array {
    return value instanceof Uint8Array || ArrayBuffer.isView(value) || value instanceof ArrayBuffer;
}

export const bunRuntime: RuntimeAdapterInterface = {
    createServer(handler, options?: RuntimeServerOptionsInterface) {
        if (typeof Bun === "undefined") throw new Error("bun is not installed, please run `npm install bun`");

        let server: any;
        let servedOptions: BunServeOptionsSnapshot | undefined;
        const backpressure = new SocketBackpressureManager(resolveBackpressurePolicy(options?.websocket));

        const socketHandlers = {
            async open(ws: any) {
                try {
                    const entry = ws.data?.socketEntry;
                    if (!entry) return;

                    const instance: any = Injection.resolve(entry.construct);
                    if (!instance) return;

                    ws.data.instance = instance;

                    const connect = entry.metadata.events.find((event: any) => event.type === "connect");
                    if (connect) await instance[connect.propertyKey]?.();
                } catch (e: any) {
                    Logger.error("Socket connect failed", e.message ?? e);
                    backpressure.cleanup(ws, e);
                    try {
                        ws.close(1011, "Internal error");
                    } catch {
                        /* noop */
                    }
                }
            },
            message(ws: any, message: any) {
                const instance = ws.data?.instance;
                if (!instance) return;

                // Sequential per-socket processing with bounded queues. The
                // message is queued before any await so a slow handler cannot
                // cause out-of-order delivery or silent loss.
                void backpressure
                    .enqueue(ws, message, async (raw) => {
                        let payload: any = raw;
                        if (typeof raw === "string") {
                            try {
                                payload = JSON.parse(raw);
                            } catch {
                                /* keep raw string */
                            }
                        }

                        const entry = ws.data.socketEntry;
                        const eventName = payload && typeof payload === "object" ? payload.event : undefined;
                        const event = eventName
                            ? entry.metadata.events.find(
                                  (item: any) =>
                                      item.name === eventName && (item.type === "event" || item.type === "message"),
                              )
                            : entry.metadata.events.find((item: any) => item.type === "message");

                        if (!event) {
                            ws.send(
                                JSON.stringify(
                                    RaitonResponses(
                                        `Socket event "${eventName ?? "message"}" not found`,
                                        null,
                                        HttpStatus.NOT_FOUND,
                                    ),
                                ),
                            );
                            return;
                        }

                        const response = await instance[event.propertyKey]?.(payload?.data ?? payload);
                        if (response !== undefined) {
                            ws.send(JSON.stringify(response));
                        }
                    })
                    .catch(() => {
                        try {
                            ws.send(
                                JSON.stringify(
                                    RaitonResponses("Internal server error", null, HttpStatus.INTERNAL_SERVER_ERROR),
                                ),
                            );
                        } catch {
                            /* socket already closed */
                        }
                    });
            },
            async close(ws: any) {
                backpressure.cleanup(ws);
                try {
                    const instance = ws.data?.instance;
                    if (!instance) return;

                    const entry = ws.data.socketEntry;
                    const disconnect = entry.metadata.events.find((event: any) => event.type === "disconnect");
                    if (disconnect) await instance[disconnect.propertyKey]?.();
                } catch (e: any) {
                    Logger.error("Socket disconnect failed", e.message ?? e);
                }
            },
            error(error: any, ws: any) {
                Logger.error("Socket error", error?.message ?? error);
                backpressure.reportError(error, ws);
                try {
                    ws.close?.(1011, "Internal error");
                } catch {
                    /* noop */
                }
            },
            ping(ws: any, data: any) {
                try {
                    ws.pong?.(data);
                } catch {
                    /* noop */
                }
            },
            pong(_ws: any, _data: any) {
                // Heartbeat responses are handled by Bun.
            },
        };

        return {
            async listen(port: number, hostname?: string) {
                const http2 = options?.http2 === true;
                const https = options?.https;
                const hasTls = Boolean(
                    https?.enabled &&
                    https.certificate &&
                    typeof https.certificate.cert === "string" &&
                    https.certificate.cert.trim() &&
                    typeof https.certificate.key === "string" &&
                    https.certificate.key.trim(),
                );

                if (http2 && !hasTls) {
                    throw makeError(
                        "HTTP/2 requires TLS with a non-empty certificate and key on Bun. " +
                            "Enable https with a valid certificate or disable http2.",
                        "HTTP2_TLS_REQUIRED",
                    );
                }

                const serveOptions: any = {
                    port,
                    hostname,
                    // Explicit development mode: production is forced even when
                    // NODE_ENV=development, and development mode is never
                    // inferred from NODE_ENV alone by the server adapter.
                    development: options?.development === true,
                    websocket: socketHandlers,
                    fetch: async (request: Request, server: any) => {
                        const upgrade = request.headers.get("upgrade")?.toLowerCase();

                        if (upgrade === "websocket") {
                            if (http2) {
                                // Bun 1.5 HTTP/2 does not support WebSocket
                                // upgrades. Refuse explicitly instead of
                                // looping or throwing an uncontrolled error.
                                return new Response(
                                    JSON.stringify({
                                        error: true,
                                        code: "WEBSOCKET_HTTP2_UNSUPPORTED",
                                        message: "WebSocket upgrades are not supported over HTTP/2 on Bun 1.5",
                                        hint: "Disable http2 or expose WebSockets on a separate HTTP/1.1 server.",
                                    }),
                                    {
                                        status: 426,
                                        headers: { "content-type": "application/json", upgrade: "HTTP/1.1" },
                                    },
                                );
                            }
                            const pathname = new URL(request.url).pathname;
                            const socketEntry = findSocketForPath(pathname, options?.prefix);

                            if (socketEntry) {
                                if (
                                    server.upgrade(request, {
                                        data: {
                                            socketEntry,
                                            url: request.url,
                                            headers: request.headers,
                                        },
                                    })
                                ) {
                                    return undefined;
                                }

                                return new Response("WebSocket upgrade failed", { status: 400 });
                            }
                        }

                        let responseBody: any;
                        let statusCode = 200;
                        const headers = new Headers();

                        const remoteAddress = server.requestIP(request)?.address;

                        await handler(
                            {
                                method: request.method,
                                url: request.url,
                                headers: request.headers as any,
                                body: request.body ? request.body : null,
                                remoteAddress,
                                ip: getRealIp(request.headers, remoteAddress),
                            },
                            {
                                status(code) {
                                    statusCode = code;
                                },
                                header(name, value) {
                                    headers.set(name, value);
                                },
                                send(body: any) {
                                    if (body === undefined) {
                                        responseBody = "";
                                    } else if (
                                        body instanceof Response ||
                                        typeof body === "string" ||
                                        isBytes(body) ||
                                        (body &&
                                            typeof body === "object" &&
                                            typeof body.exists === "function" &&
                                            typeof body.arrayBuffer === "function")
                                    ) {
                                        responseBody = body;
                                    } else {
                                        headers.set("content-type", "application/json");
                                        responseBody = JSON.stringify(body);
                                    }
                                },
                                text(text: string | Buffer) {
                                    responseBody = text;
                                },
                                json(json: any) {
                                    headers.set("content-type", "application/json");
                                    responseBody = JSON.stringify(json);
                                },
                                type(contentType: string) {
                                    headers.set("content-type", contentType);
                                },
                            },
                        );

                        // A Bun.file() returned directly (not wrapped in a
                        // Response) is a Blob-like handle with exists(). A
                        // missing file must produce a 404, never "{}"/200.
                        if (
                            responseBody &&
                            typeof responseBody === "object" &&
                            typeof responseBody.exists === "function" &&
                            !isBytes(responseBody)
                        ) {
                            const exists = await responseBody.exists();
                            if (!exists) {
                                return new Response(
                                    JSON.stringify({
                                        error: true,
                                        code: "NOT_FOUND",
                                        message: "Resource not found",
                                    }),
                                    { status: 404, headers: { "content-type": "application/json" } },
                                );
                            }
                            return new Response(responseBody as any, { status: statusCode, headers });
                        }

                        if (responseBody instanceof Response) {
                            // A missing Bun.file() wrapped in a Response is
                            // reported by Bun.serve() as 404; guard runtimes
                            // returning a status-less Response as well.
                            if (responseBody.status === 0) {
                                return new Response(
                                    JSON.stringify({
                                        error: true,
                                        code: "NOT_FOUND",
                                        message: "Resource not found",
                                    }),
                                    { status: 404, headers: { "content-type": "application/json" } },
                                );
                            }
                            return responseBody;
                        }

                        return new Response(
                            isBytes(responseBody)
                                ? (responseBody as any)
                                : typeof responseBody === "object"
                                  ? JSON.stringify(responseBody)
                                  : responseBody,
                            { status: statusCode, headers },
                        );
                    },
                };

                if (hasTls && https?.certificate) {
                    const certificate = https.certificate as any;
                    const tls: any = {
                        cert: certificate.cert,
                        key: certificate.key,
                        passphrase: certificate.passphrase,
                    };
                    if (certificate.ca !== undefined) {
                        // Preserve an explicit empty array (`ca: []`) in Bun 1.5.
                        tls.ca = certificate.ca;
                    }
                    if (certificate.requestCert !== undefined) tls.requestCert = certificate.requestCert;
                    serveOptions.tls = tls;
                }

                if (http2) {
                    serveOptions.http2 = true;
                    if (getSocketRegistry().size > 0) {
                        Logger.warn(
                            "HTTP/2 is enabled: WebSocket artifacts are mounted but Bun 1.5 " +
                                "does not support WebSocket upgrades over HTTP/2; upgrades will be refused explicitly.",
                        );
                    }
                }

                // Never infer reusePort from development: false. It is only
                // enabled by an explicit option.
                if (options?.reusePort === true) serveOptions.reusePort = true;
                if (options?.idleTimeout !== undefined) serveOptions.idleTimeout = options.idleTimeout;
                if (options?.allowedHosts !== undefined) serveOptions.allowedHosts = options.allowedHosts;

                servedOptions = {
                    development: serveOptions.development,
                    http2,
                    reusePort: serveOptions.reusePort === true,
                    ...(serveOptions.idleTimeout !== undefined ? { idleTimeout: serveOptions.idleTimeout } : {}),
                    ...(serveOptions.tls ? { tls: true } : {}),
                };

                server = Bun.serve(serveOptions);
                (server as any).__raitonOptions = servedOptions;
            },
            async close() {
                server?.stop();
            },
            get options() {
                return servedOptions;
            },
            backpressure,
        } as any;
    },
};

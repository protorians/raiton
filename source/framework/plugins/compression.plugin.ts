import type { PluginInterface } from "../../types/plugin.ts";
import type { PluginScope } from "../../core/plugins/scope.ts";
import type { CompressionConfigInterface, CompressionEncoding } from "../../types/config.ts";

export type NegotiatedEncoding = "br" | "gzip" | "deflate";

export const DEFAULT_COMPRESSION_THRESHOLD = 1024;
export const DEFAULT_COMPRESSION_ENCODINGS: CompressionEncoding[] = ["br", "gzip"];

function normalizeEncoding(value: string): NegotiatedEncoding | undefined {
    const encoding = value.trim().toLowerCase();
    if (encoding === "br" || encoding === "brotli") return "br";
    if (encoding === "gzip" || encoding === "x-gzip") return "gzip";
    if (encoding === "deflate") return "deflate";
    return undefined;
}

/**
 * Parse `Accept-Encoding` and pick the best supported encoding.
 * `q=0` explicitly disables an encoding (including `*`). Server preference
 * order is used as a tie breaker, matching the configured `encodings` list.
 */
export function negotiateEncoding(
    acceptEncoding: string | null | undefined,
    supported: CompressionEncoding[] = DEFAULT_COMPRESSION_ENCODINGS,
): NegotiatedEncoding | undefined {
    if (!acceptEncoding) return undefined;

    const parsed = new Map<string, number>();
    for (const part of acceptEncoding.split(",")) {
        const [rawName, ...params] = part.trim().split(";");
        const name = rawName.trim().toLowerCase();
        if (!name) continue;
        let quality = 1;
        for (const param of params) {
            const match = param.trim().match(/^q\s*=\s*([0-9.]+)$/i);
            if (match) {
                const value = Number(match[1]);
                quality = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
            }
        }
        parsed.set(name, quality);
    }

    const wildcard = parsed.get("*");
    let best: { encoding: NegotiatedEncoding; q: number; order: number } | undefined;

    supported.forEach((candidate, order) => {
        const encoding = normalizeEncoding(candidate);
        if (!encoding) return;
        const explicit = parsed.get(encoding) ?? parsed.get(encoding === "br" ? "brotli" : encoding);
        const q = explicit !== undefined ? explicit : (wildcard ?? 0);
        if (q <= 0) return;
        if (!best || q > best.q || (q === best.q && order < best.order)) {
            best = { encoding, q, order };
        }
    });

    return best?.encoding;
}

export interface CompressionDecisionInput {
    method?: string;
    status?: number;
    headers?: Headers | Record<string, string | undefined>;
    body?: unknown;
    bodyLength?: number;
    acceptEncoding?: string | null;
    ifRange?: string | null;
    policy?: CompressionConfigInterface;
}

export function isCompressibleContentType(contentType: string): boolean {
    if (!contentType) return true;
    const type = contentType.toLowerCase();
    if (type.includes("text/event-stream")) return false;
    if (type.startsWith("image/") && !type.includes("svg")) return false;
    if (type.startsWith("video/") || type.startsWith("audio/")) return false;
    if (
        type.includes("zip") ||
        type.includes("gzip") ||
        type.includes("compress") ||
        type.includes("woff") ||
        type.includes("pdf") ||
        type.includes("image/webp")
    )
        return false;
    return (
        type.startsWith("text/") ||
        type.includes("json") ||
        type.includes("javascript") ||
        type.includes("xml") ||
        type.includes("svg") ||
        type.includes("wasm") ||
        type.includes("graphql") ||
        type.includes("csv") ||
        type.includes("form-urlencoded") ||
        type === "application/octet-stream" ||
        !type.includes("/")
    );
}

export function shouldCompress(input: CompressionDecisionInput): NegotiatedEncoding | undefined {
    const policy = input.policy ?? {};
    if (policy.enabled === false) return undefined;

    const method = String(input.method ?? "GET").toUpperCase();
    if (method === "HEAD") return undefined;

    const status = input.status ?? 200;
    if (status === 204 || status === 304 || status === 206 || (status >= 100 && status < 200)) return undefined;

    if (input.ifRange) return undefined;

    const encoding = negotiateEncoding(input.acceptEncoding, policy.encodings ?? DEFAULT_COMPRESSION_ENCODINGS);
    if (!encoding) return undefined;

    const header = (name: string): string | undefined => {
        const headers = input.headers;
        if (!headers) return undefined;
        if (headers instanceof Headers) return headers.get(name) ?? undefined;
        const lower = name.toLowerCase();
        for (const [key, value] of Object.entries(headers)) {
            if (key.toLowerCase() === lower) return value ?? undefined;
        }
        return undefined;
    };

    if (header("content-encoding")) return undefined;
    if (header("upgrade")?.toLowerCase() === "websocket") return undefined;

    const contentType = header("content-type") ?? "";
    if (!isCompressibleContentType(contentType)) return undefined;

    const threshold = policy.threshold ?? policy.minBytes ?? DEFAULT_COMPRESSION_THRESHOLD;
    let length = input.bodyLength;
    if (length === undefined && header("content-length") !== undefined) {
        const parsed = Number(header("content-length"));
        if (Number.isFinite(parsed)) length = parsed;
    }
    if (length === undefined) length = bodyLengthOf(input.body);
    // Empty responses (204/304 already excluded above, zero-byte bodies,
    // Content-Length: 0) must never be wrapped in a compression stream.
    if (length !== undefined && length === 0) return undefined;
    if (length !== undefined && length < threshold) return undefined;

    return encoding;
}

function bodyLengthOf(body: unknown): number | undefined {
    if (body === undefined || body === null) return 0;
    if (typeof body === "string") return new TextEncoder().encode(body).byteLength;
    if (body instanceof Uint8Array) return body.byteLength;
    if (body instanceof ArrayBuffer) return body.byteLength;
    if (ArrayBuffer.isView(body)) return body.byteLength;
    if (body instanceof Blob) return body.size;
    if (body instanceof Response) {
        const length = body.headers.get("content-length");
        return length !== undefined ? Number(length) : undefined;
    }
    if (typeof body === "object") {
        try {
            return new TextEncoder().encode(JSON.stringify(body)).byteLength;
        } catch {
            return undefined;
        }
    }
    return undefined;
}

function compressionFormat(encoding: NegotiatedEncoding): string {
    return encoding === "br" ? "brotli" : encoding;
}

/** Compress bytes using the platform `CompressionStream`. */
export async function compressBytes(
    bytes: Uint8Array,
    encoding: NegotiatedEncoding,
    level?: number,
): Promise<Uint8Array> {
    if (typeof CompressionStream === "undefined") {
        throw new Error("CompressionStream is not available in this runtime");
    }
    let stream: CompressionStream;
    try {
        stream =
            level !== undefined
                ? new (CompressionStream as any)(compressionFormat(encoding), { level })
                : new CompressionStream(compressionFormat(encoding) as any);
    } catch {
        stream = new CompressionStream(compressionFormat(encoding) as any);
    }
    const writer = stream.writable.getWriter();
    const read = new Response(stream.readable).arrayBuffer();
    await writer.write(bytes as any);
    await writer.close();
    return new Uint8Array(await read);
}

export function compressStream(
    source: ReadableStream<Uint8Array>,
    encoding: NegotiatedEncoding,
    level?: number,
): ReadableStream<Uint8Array> {
    let stream: CompressionStream;
    try {
        stream =
            level !== undefined
                ? new (CompressionStream as any)(compressionFormat(encoding), { level })
                : new CompressionStream(compressionFormat(encoding) as any);
    } catch {
        stream = new CompressionStream(compressionFormat(encoding) as any);
    }
    return source.pipeThrough(stream as any) as ReadableStream<Uint8Array>;
}

function mergeVary(existing: string | undefined): string {
    if (!existing) return "Accept-Encoding";
    const values = existing
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
    if (!values.some((value) => value.toLowerCase() === "accept-encoding")) {
        values.push("Accept-Encoding");
    }
    return values.join(", ");
}

function weakenEtag(etag: string): string {
    if (!etag || etag.startsWith("W/")) return etag;
    return `W/${etag}`;
}

export interface CompressionMiddlewareOptions extends CompressionConfigInterface {
    /** Additional predicate to exclude a response. */
    exclude?: (context: any, body: any) => boolean;
}

/**
 * Compression plugin. Opt-in: when not registered, zero middleware, zero
 * allocation and zero wrapper is installed on the request path.
 */
export function compressionPlugin(options: CompressionMiddlewareOptions = {}): PluginInterface {
    const policy: CompressionConfigInterface = {
        enabled: options.enabled ?? true,
        threshold: options.threshold ?? options.minBytes ?? DEFAULT_COMPRESSION_THRESHOLD,
        encodings: options.encodings ?? DEFAULT_COMPRESSION_ENCODINGS,
        level: options.level,
    };

    return {
        name: "compression-plugin",
        setup: (scope: PluginScope) => {
            if (policy.enabled === false) return;

            scope.use(async ({ context, next }: any) => {
                if (policy.enabled === false) {
                    await next();
                    return;
                }

                const reply = context.reply;
                const requestHeaders = context.req?.headers;
                const getRequestHeader = (name: string): string | null => {
                    if (!requestHeaders) return null;
                    if (typeof requestHeaders.get === "function") return requestHeaders.get(name);
                    const lower = name.toLowerCase();
                    for (const [key, value] of Object.entries(requestHeaders)) {
                        if (key.toLowerCase() === lower)
                            return Array.isArray(value) ? value.join(",") : String(value ?? "");
                    }
                    return null;
                };

                const recordedHeaders = new Headers();
                let recordedStatus: number | undefined;
                const originalHeader = reply.header.bind(reply);
                reply.header = (name: string, value: string) => {
                    recordedHeaders.set(name, value);
                    return originalHeader(name, value);
                };
                const originalType = reply.type?.bind(reply);
                if (originalType) {
                    reply.type = (contentType: string) => {
                        recordedHeaders.set("content-type", contentType);
                        return originalType(contentType);
                    };
                }
                if (typeof reply.status === "function") {
                    const originalStatus = reply.status.bind(reply);
                    reply.status = (code: number) => {
                        recordedStatus = code;
                        try {
                            context.state.responseStatus = code;
                        } catch {
                            // ignore read-only state
                        }
                        return originalStatus(code);
                    };
                }

                const acceptEncoding = getRequestHeader("accept-encoding");
                if (!acceptEncoding) {
                    await next();
                    return;
                }

                const originalSend = reply.send.bind(reply);

                const finalize = async (body: any): Promise<any> => {
                    if (options.exclude?.(context, body)) return body;

                    let status = 200;
                    if (recordedStatus !== undefined) status = recordedStatus;
                    else {
                        try {
                            status = Number(context.state?.responseStatus ?? 200);
                        } catch {
                            status = 200;
                        }
                    }

                    const statusReply = reply as any;
                    if (typeof statusReply.statusCode === "number") status = statusReply.statusCode;

                    let headers = new Headers(recordedHeaders);

                    // Detect Response: its own headers/status are authoritative.
                    if (body instanceof Response) {
                        headers = new Headers(body.headers);
                        status = body.status;
                    }

                    // Copy headers already attached by the transport adapter.
                    if (reply.headers instanceof Headers) {
                        for (const [key, value] of reply.headers.entries()) headers.set(key, value);
                    }
                    if (statusReply.headers instanceof Headers) {
                        for (const [key, value] of (statusReply.headers as Headers).entries()) headers.set(key, value);
                    }

                    const method = String(context.req?.method ?? "GET");
                    const encoding = shouldCompress({
                        method,
                        status,
                        headers,
                        body,
                        acceptEncoding,
                        ifRange: getRequestHeader("if-range"),
                        policy,
                    });
                    if (!encoding) return body;

                    headers.set("content-encoding", encoding);
                    headers.set("vary", mergeVary(headers.get("vary") ?? undefined));
                    headers.delete("content-length");
                    const etag = headers.get("etag");
                    if (etag) headers.set("etag", weakenEtag(etag));

                    if (body instanceof Response) {
                        if (!body.body) return body;
                        return new Response(compressStream(body.body, encoding, policy.level), {
                            status: body.status,
                            statusText: body.statusText,
                            headers,
                        });
                    }

                    if (body instanceof ReadableStream) {
                        return new Response(compressStream(body, encoding, policy.level), { status, headers });
                    }

                    if (
                        typeof body === "string" ||
                        body instanceof Uint8Array ||
                        body instanceof ArrayBuffer ||
                        ArrayBuffer.isView(body) ||
                        body instanceof Blob
                    ) {
                        const bytes =
                            typeof body === "string"
                                ? new TextEncoder().encode(body)
                                : body instanceof Uint8Array
                                  ? body
                                  : body instanceof ArrayBuffer
                                    ? new Uint8Array(body)
                                    : ArrayBuffer.isView(body)
                                      ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
                                      : new Uint8Array(await (body as Blob).arrayBuffer());
                        if (bytes.byteLength === 0) {
                            headers.delete("content-encoding");
                            headers.delete("vary");
                            return body;
                        }
                        const compressed = await compressBytes(bytes, encoding, policy.level);
                        headers.set("content-length", String(compressed.byteLength));
                        for (const [key, value] of headers.entries()) originalHeader(key, value);
                        return compressed;
                    }

                    // JSON/plain objects are serialized by the transport adapter.
                    // When compression is enabled we serialize here so the bytes
                    // can be compressed without changing the response shape.
                    if (body !== null && typeof body === "object") {
                        const json = JSON.stringify(body);
                        if (!headers.has("content-type")) {
                            headers.set("content-type", "application/json");
                            originalHeader("content-type", "application/json");
                        }
                        const bytes = new TextEncoder().encode(json);
                        if (bytes.byteLength === 0) return body;
                        try {
                            context.state.responseBody = json;
                        } catch {
                            // ignore read-only state
                        }
                        const compressed = await compressBytes(bytes, encoding, policy.level);
                        headers.set("content-length", String(compressed.byteLength));
                        for (const [key, value] of headers.entries()) originalHeader(key, value);
                        return compressed;
                    }

                    return body;
                };

                reply.send = (body: any) => {
                    const pending = finalize(body);
                    if (pending && typeof pending.then === "function") {
                        return pending.then((result) => originalSend(result));
                    }
                    return originalSend(pending);
                };

                await next();
            });
        },
    };
}

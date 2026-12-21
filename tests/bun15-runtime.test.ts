import "reflect-metadata";
import http2 from "node:http2";
import https from "node:https";
import net from "node:net";
import { afterEach, describe, expect, it } from "bun:test";
import { bunRuntime } from "../source/framework/runtime/bun/server.ts";
import { nodeRuntime } from "../source/framework/runtime/node/server.ts";
import { denoRuntime } from "../source/framework/runtime/deno/server.ts";
import {
    detectRuntimeCapabilities,
    runtimeCapabilityDiagnostics,
    versionAtLeast,
} from "../source/framework/runtime/capabilities.ts";
import { assertRuntimeRequirement, checkRuntimeRequirements, supportsBun15 } from "../source/core/requirements.ts";
import {
    compressBytes,
    compressStream,
    negotiateEncoding,
    shouldCompress,
    compressionPlugin,
} from "../source/framework/plugins/compression.plugin.ts";
import { SocketBackpressureManager } from "../source/core/socket/backpressure.ts";
import { Application } from "../source/core/application.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { writeStream, supportsStreamingWrite } from "../source/core/helpers/stream.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, brotliDecompressSync } from "node:zlib";

const CERT = `-----BEGIN CERTIFICATE-----
MIIDJTCCAg2gAwIBAgIUT2l3hE+fY/MLk/r+95otRYtu88kwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTI2MTIyMTE2NDI0MloXDTM2MTIx
ODE2NDI0MlowFDESMBAGA1UEAwwJbG9jYWxob3N0MIIBIjANBgkqhkiG9w0BAQEF
AAOCAQ8AMIIBCgKCAQEA3vgfgTRkX29y8KDBcKPIPKDKSmJsgLrApPfCsTw/7DTt
KbYz1i4NjPUaqyKI0zJ81X1GDGSOSIgjVVIA2+U26xE5xZ/lURcXeX9ERgRnPk1q
YP0vFOrLSVmPvRmTlyBHEu3G/D/SR0wssKUjIhSMpL+ibY+glR4cT6hZ3pjGnNQo
SxEA3BAIOyG4v7ajtT7KLbZF9w5RKqJERqmH+mWZ+UnY4eboZ5PT9xujb5cC6bvx
wWxe1u08CLQP6xfjlh5H0kXiGQL4sEAX0Fdp44Lq/QxLZYA3ij/p0Bgc1v0NE+Jk
09/BytsxibWRzRzLIE7Q0TQRn3tppxcVrflGPwSiQwIDAQABo28wbTAdBgNVHQ4E
FgQUX2KHvSCjlJj7twiHdEUaqTbUnvQwHwYDVR0jBBgwFoAUX2KHvSCjlJj7twiH
dEUaqTbUnvQwDwYDVR0TAQH/BAUwAwEB/zAaBgNVHREEEzARgglsb2NhbGhvc3SH
BH8AAAEwDQYJKoZIhvcNAQELBQADggEBAC6UgGR5H9VHT4qHU3qr/u3OZkQwV5rZ
uPZpF5LmX+A6a0uqzf4euLnOvxjAdprFfANBKkDdnoEaYhmiS6Pmlo3JteyX/jaX
dPMKvKvEqyzIwT8/bHCgZKB2+V/axbLC/3q8j2drOGOEKycK9vZ4UcAgt8Bqym16
dk3vMIXm1sPb4nr0qUCT/H0V5+B0iG9OecVBKAGSLe4EpgEkw2pIQpOfmr5AxeJ1
Tpiq5g11XVAkZZDAWKxk8gSlxer9748j9KWyBt40rgFzuQPIjkQKTiURIozJUswP
ZvDG++eHT1L7BlcfLPyE4bI0yn6vpAwsvPOPANB8rLl+S7OgxwhPvfs=
-----END CERTIFICATE-----`;

const KEY = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDe+B+BNGRfb3Lw
oMFwo8g8oMpKYmyAusCk98KxPD/sNO0ptjPWLg2M9RqrIojTMnzVfUYMZI5IiCNV
UgDb5TbrETnFn+VRFxd5f0RGBGc+TWpg/S8U6stJWY+9GZOXIEcS7cb8P9JHTCyw
pSMiFIykv6Jtj6CVHhxPqFnemMac1ChLEQDcEAg7Ibi/tqO1PsottkX3DlEqokRG
qYf6ZZn5Sdjh5uhnk9P3G6NvlwLpu/HBbF7W7TwItA/rF+OWHkfSReIZAviwQBfQ
V2njgur9DEtlgDeKP+nQGBzW/Q0T4mTT38HK2zGJtZHNHMsgTtDRNBGfe2mnFxWt
+UY/BKJDAgMBAAECggEADj9vuptk9ejoFjKc5HxAHYkEHt2245ZLch83lzNrkvCi
M7dQt6p+CNhZab8isXrj7uZ66pbQYBfRnjBHyBrCYsyufY+P9pm8URy4pFAVYtii
ksELAvyqnIIhxRUp0Q8/IMQF95+CaeDsaCXynp5j4Fvd3r9opQQQDhJgGnEhG+tK
Kr3Pn4gnv23GdZAk/C2J+mkGrKP7ZQnxwerLsefcP9xuI2ZFHfQvcOGMGz8sgu5c
6g+GhsmQlILEdSdk3YfulOfGnY5e5QcP/hMjjhfNaeYyya7VAyaKtugEWTncKF3e
mic/uLQwzgQaR/bEZUksgm/WRCvy9/gvU818mPjYAQKBgQDy+WPWH8rSfShr+Vo/
13ryBcwS7iRtAIN/4o7kBdiaJ+cGf8Zv6EmQw/oF/lTa+zEG95srcL/UpTM//8Rq
TT2SdyF5O3RYJxR1DMypE4DrPVKzJX7DUjTas5D7whYQdXAyTN8gqc1+pt2jMYs8
tfT0o8HR3dza453mbHJlASQ4AQKBgQDq7C63/q5BBoh40X2E8rsftgfH5S8g4AAX
tXGZtsas9rmiyLfGeXwUSfv4X/jjAH3n8Lg2wJeqR7LWoL870DsU2aXudsdrXAIy
8IE/8phtk3h4YNXGdaC47qgKw8VPwvLq5HVIQowyCwqxLb8d1QSGkbKi8tNa0ZW7
+gweG9n6QwKBgQCQGM1XyOUNbkKRvoECibWVYVDFDUy3BG34YxGhM8Jgsjd2CENU
TOuMGl3mPg5vDDfoTOJOogByiULausHu1T4l5dcJQfRe71ZXkK6zuyhi2qx4KE2E
YvWLmqDqXhGd0zgl7KcLhQilCys4xIIyECtlBtVEtJJtkj4r0LcLJeEoAQKBgQCL
ZL9H7/enn9/EiNGI3JqJ83Hke6oeQKvtZX1Vry1uHiwCWkUpoJYuV8QKGbBNydHr
mVtFKbwUjtygG9u8+w7DjW229IXZv0uSvECFGEa35iQ6kYLnco5+jSXq1UUz0cJf
/FVXHh2f6AtdHH7ljatUygkMRTeCERBe7LzZ9L6/jwKBgAroS2CCGXz9VOjbRfji
jvspv0sZwRAOi7M/Iqs28yEtDUjuO3vLaK+4dDzWeXiZS0mLoFzDgFJ7XIUimZKA
fi8EUiZUiKwnH1b/4HN1Isa+bTV6k9bjyG54oEPsZSub1auzGXOKq+XK2Fy38mvB
B74jhst+nmsRKavZRzVicb9Q
-----END PRIVATE KEY-----`;

const tempRoots: string[] = [];
const servers: any[] = [];

function freePort(): Promise<number> {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            const port = typeof address === "object" && address ? address.port : 0;
            server.close(() => resolve(port));
        });
    });
}

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-bun15-runtime-"));
    tempRoots.push(directory);
    return directory;
}

afterEach(async () => {
    for (const server of servers.splice(0)) {
        try {
            await server.close();
        } catch {
            /* noop */
        }
    }
    RaitonConfig.reset();
    for (const directory of tempRoots.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

describe("Bun 1.5 capabilities and requirements", () => {
    it("parses versions and detects Bun 1.5 capabilities", () => {
        expect(versionAtLeast("1.5.0", "1.5.0")).toBe(true);
        expect(versionAtLeast("1.5.1", "1.5.0")).toBe(true);
        expect(versionAtLeast("1.4.9", "1.5.0")).toBe(false);
        expect(versionAtLeast("2.0.0", "1.5.0")).toBe(true);

        const modern = detectRuntimeCapabilities();
        expect(modern.isBun).toBe(true);
        expect(modern.bun15).toBe(true);
        expect(modern.tools.check).toBe(true);
        expect(modern.http2).toBe(true);
        expect(modern.fetchSession).toBe(true);
        expect(modern.archive).toBe(true);
        expect(modern.diff).toBe(true);
        expect(modern.allKeyed).toBe(true);
        expect(modern.glob).toBe(true);
        expect(modern.streamingWrite).toBe(true);
        expect(supportsBun15(modern)).toBe(true);
    });

    it("emits non-blocking diagnostics for older Bun versions", () => {
        const old = detectRuntimeCapabilities({ version: "1.4.2" });
        expect(old.isBun).toBe(true);
        expect(old.bun15).toBe(false);
        expect(old.tools.check).toBe(false);
        expect(old.http2).toBe(false);
        expect(old.limitations.join(" ")).toContain("older than 1.5");
        const diagnostics = runtimeCapabilityDiagnostics(old);
        expect(
            diagnostics.some((diagnostic) => diagnostic.code === "BUN_VERSION" && diagnostic.severity === "warning"),
        ).toBe(true);
        expect(supportsBun15(old)).toBe(false);

        const report = checkRuntimeRequirements({ capabilities: old, requires: ["aot", "http2"] });
        expect(report.ok).toBe(false);
        expect(report.issues.map((issue) => issue.code)).toEqual(
            expect.arrayContaining(["BUN_VERSION", "AOT_UNSUPPORTED_RUNTIME", "HTTP2_UNSUPPORTED_RUNTIME"]),
        );
        expect(() => assertRuntimeRequirement("aot", { capabilities: old })).toThrow(/AOT compilation/);
    });
});

describe("Bun.serve options and HTTP/2 (spec 012)", () => {
    const handler = async (_req: any, reply: any) => {
        reply.status(201);
        reply.header("x-raiton-test", "yes");
        reply.json({ ok: true });
    };

    it("defaults to explicit production mode and only uses reusePort when requested", async () => {
        const port = await freePort();
        const previous = process.env.NODE_ENV;
        process.env.NODE_ENV = "development";
        try {
            const server = bunRuntime.createServer(handler, {});
            servers.push(server);
            await server.listen(port, "127.0.0.1");
            expect(server.options?.development).toBe(false);
            expect(server.options?.reusePort).toBe(false);
            expect(server.options?.http2).toBe(false);

            const response = await fetch(`http://127.0.0.1:${port}/`);
            expect(response.status).toBe(201);
            expect(response.headers.get("x-raiton-test")).toBe("yes");
            expect(await response.json()).toEqual({ ok: true });
        } finally {
            if (previous === undefined) delete process.env.NODE_ENV;
            else process.env.NODE_ENV = previous;
        }
    });

    it("supports explicit development and reusePort options", async () => {
        const port = await freePort();
        const server = bunRuntime.createServer(handler, { development: true, reusePort: true, idleTimeout: 30 });
        servers.push(server);
        await server.listen(port, "127.0.0.1");
        expect(server.options?.development).toBe(true);
        expect(server.options?.reusePort).toBe(true);
        expect(server.options?.idleTimeout).toBe(30);
        await server.close();
        servers.pop();
    });

    it("rejects HTTP/2 without TLS and on Node.js/Deno adapters", async () => {
        const server = bunRuntime.createServer(handler, { http2: true });
        await expect(server.listen(0, "127.0.0.1")).rejects.toMatchObject({ code: "HTTP2_TLS_REQUIRED" });
        await expect(
            Promise.resolve().then(() =>
                bunRuntime
                    .createServer(handler, {
                        http2: true,
                        https: { enabled: true, certificate: { cert: "", key: "" } },
                    })
                    .listen(0),
            ),
        ).rejects.toMatchObject({ code: "HTTP2_TLS_REQUIRED" });

        expect(() => nodeRuntime.createServer(handler, { http2: true })).toThrow(/HTTP\/2/);
        try {
            nodeRuntime.createServer(handler, { http2: true });
        } catch (error: any) {
            expect(error.code).toBe("HTTP2_UNSUPPORTED_RUNTIME");
        }
        expect(() => denoRuntime.createServer(handler, { http2: true })).toThrow(/HTTP\/2/);
    });

    it("serves HTTP/2 and negotiated HTTP/1.1 over TLS and refuses WebSocket upgrades over HTTP/2", async () => {
        const port = await freePort();
        const server = bunRuntime.createServer(
            async (req, reply) => {
                if (req.headers.get("upgrade") === "websocket") {
                    // Delegate to the adapter's own refusal by letting the
                    // handler answer only for normal requests; the adapter
                    // intercepts the upgrade before the handler.
                }
                reply.status(200);
                reply.json({ protocol: "ok", url: req.url, method: req.method });
            },
            {
                http2: true,
                https: {
                    enabled: true,
                    certificate: { cert: CERT, key: KEY, ca: [], requestCert: false },
                },
            },
        );
        servers.push(server);
        await server.listen(port, "127.0.0.1");
        expect(server.options?.http2).toBe(true);
        expect(server.options?.tls).toBe(true);

        // HTTP/2 request through a real h2 client.
        const h2 = await new Promise<{ status: number; body: string }>((resolve, reject) => {
            const client = http2.connect(`https://127.0.0.1:${port}`, { rejectUnauthorized: false });
            client.on("error", reject);
            const request = client.request({ ":path": "/ping", ":method": "GET" });
            let status = 0;
            let body = "";
            request.on("response", (headers: any) => {
                status = Number(headers[":status"]);
            });
            request.on("data", (chunk) => {
                body += chunk.toString();
            });
            request.on("end", () => {
                client.close();
                resolve({ status, body });
            });
            request.on("error", reject);
            request.end();
        });
        expect(h2.status).toBe(200);
        expect(JSON.parse(h2.body).url).toContain("/ping");

        // Negotiated HTTP/1.1 through TLS.
        const h1 = await new Promise<{ status: number; body: string }>((resolve, reject) => {
            const request = https.get(
                { host: "127.0.0.1", port, path: "/plain", rejectUnauthorized: false },
                (response) => {
                    let body = "";
                    response.on("data", (chunk) => {
                        body += chunk.toString();
                    });
                    response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
                },
            );
            request.on("error", reject);
        });
        expect(h1.status).toBe(200);
        expect(JSON.parse(h1.body).url).toContain("/plain");

        // WebSocket upgrade on an HTTP/2 server must be refused explicitly.
        // Browser/h2 clients cannot send the HTTP/1.1 Upgrade header, so the
        // negotiation fails at the HTTP/1.1 layer; Raiton answers with 426.
        const refused = await new Promise<{ status: number; body: string }>((resolve, reject) => {
            const request = https.get(
                {
                    host: "127.0.0.1",
                    port,
                    path: "/ws",
                    rejectUnauthorized: false,
                    headers: {
                        Connection: "Upgrade",
                        Upgrade: "websocket",
                        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
                        "Sec-WebSocket-Version": "13",
                    },
                },
                (response) => {
                    let body = "";
                    response.on("data", (chunk) => {
                        body += chunk.toString();
                    });
                    response.on("end", () => resolve({ status: response.statusCode ?? 0, body }));
                },
            );
            request.on("error", reject);
        });
        expect(refused.status).toBe(426);
        expect(JSON.parse(refused.body).code).toBe("WEBSOCKET_HTTP2_UNSUPPORTED");
    });

    it("returns 404 for a missing Bun.file response and supports streaming writes", async () => {
        const port = await freePort();
        const server = bunRuntime.createServer(async (req, reply) => {
            if (req.url.endsWith("/direct")) {
                reply.send(Bun.file("/tmp/raiton-definitely-missing-file"));
            } else if (req.url.endsWith("/response")) {
                reply.send(new Response(Bun.file("/tmp/raiton-definitely-missing-file")));
            } else {
                reply.send("ok");
            }
        }, {});
        servers.push(server);
        await server.listen(port, "127.0.0.1");

        for (const route of ["/direct", "/response"]) {
            const response = await fetch(`http://127.0.0.1:${port}${route}`);
            expect(response.status).toBe(404);
        }
        const ok = await fetch(`http://127.0.0.1:${port}/ok`);
        expect(await ok.text()).toBe("ok");

        expect(supportsStreamingWrite()).toBe(true);
        const directory = tempDir();
        const responseFile = path.join(directory, "response.bin");
        await writeStream(responseFile, new Response("streamed-body"));
        expect(fs.readFileSync(responseFile, "utf-8")).toBe("streamed-body");
        const streamFile = path.join(directory, "stream.bin");
        const stream = new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode("chunk-a"));
                controller.enqueue(new TextEncoder().encode("chunk-b"));
                controller.close();
            },
        });
        await writeStream(streamFile, stream);
        expect(fs.readFileSync(streamFile, "utf-8")).toBe("chunk-achunk-b");
    });

    it("handles Bun 1.5 runtime behaviours (custom methods, errno, Intl, compressed bytes)", async () => {
        const port = await freePort();
        const server = bunRuntime.createServer(async (req, reply) => {
            reply.status(200);
            reply.json({ method: req.method });
        }, {});
        servers.push(server);
        await server.listen(port, "127.0.0.1");

        const custom = await fetch(`http://127.0.0.1:${port}/custom`, { method: "PATCH", body: "x" });
        expect(await custom.json()).toEqual({ method: "PATCH" });

        const bytes = new TextEncoder().encode("hello bun 1.5 ".repeat(50));
        const gzip = await compressBytes(bytes, "gzip");
        expect(new TextDecoder().decode(gunzipSync(gzip))).toBe(new TextDecoder().decode(bytes));
        const brotli = await compressBytes(bytes, "br");
        expect(new TextDecoder().decode(brotliDecompressSync(brotli))).toBe(new TextDecoder().decode(bytes));

        expect(typeof Intl.Segmenter).toBe("function");
        expect(new Intl.DateTimeFormat("en", { timeZone: "UTC" }).format(new Date(0))).toContain("1970");

        // Refused connection exposes a stable errno code.
        const unused = await freePort();
        let errno: any;
        try {
            await fetch(`http://127.0.0.1:${unused}/`);
        } catch (error: any) {
            errno = error;
        }
        expect(errno).toBeDefined();
        expect(String(errno?.code ?? errno?.cause?.code ?? errno?.message)).toMatch(
            /ECONNREFUSED|ConnectionRefused|Unable to connect/i,
        );
    });
});

describe("WebSocket backpressure (spec 012)", () => {
    it("pauses a slow socket, processes messages sequentially and resumes after drain", async () => {
        const manager = new SocketBackpressureManager({ highWaterMark: 4 });
        const ws = {
            paused: 0,
            resumed: 0,
            pause() {
                this.paused += 1;
            },
            resume() {
                this.resumed += 1;
            },
        };
        const seen: number[] = [];
        let active = 0;
        let maxActive = 0;
        const tasks: Promise<void>[] = [];
        for (let index = 0; index < 20; index++) {
            tasks.push(
                manager.enqueue(ws, { index }, async (payload) => {
                    active += 1;
                    maxActive = Math.max(maxActive, active);
                    await new Promise((resolve) => setTimeout(resolve, 1));
                    seen.push(payload.index);
                    active -= 1;
                }),
            );
        }
        expect(manager.isPaused(ws)).toBe(true);
        await Promise.all(tasks);
        expect(seen).toEqual(Array.from({ length: 20 }, (_, index) => index));
        expect(maxActive).toBe(1);
        expect(ws.paused).toBeGreaterThanOrEqual(1);
        expect(ws.resumed).toBeGreaterThanOrEqual(1);
        expect(manager.metrics.processed).toBe(20);
        await manager.drained(ws);
    });

    it("handles binary/large payloads, errors, multiple sockets and cleanup", async () => {
        const manager = new SocketBackpressureManager({ highWaterMark: 2, maxBytes: 64 });
        const fast = { pause() {}, resume() {} };
        const slow = { pause() {}, resume() {} };
        const errors: any[] = [];
        manager.onError((error, ws) => errors.push({ error, ws }));

        const binary = new Uint8Array(128);
        let processed = 0;
        await Promise.all([
            manager.enqueue(fast, binary, async () => {
                processed += 1;
            }),
            manager.enqueue(fast, "large-message", async () => {
                processed += 1;
            }),
            manager
                .enqueue(fast, { a: 1 }, async () => {
                    throw new Error("boom");
                })
                .catch(() => undefined),
            manager.enqueue(slow, { b: 2 }, async () => {
                processed += 1;
            }),
        ]);
        expect(processed).toBe(3);
        expect(errors.some((entry) => String(entry.error?.message ?? entry.error).includes("boom"))).toBe(true);
        expect(manager.errorsFor(fast)).toHaveLength(1);
        expect(manager.errorsFor(slow)).toHaveLength(0);

        let release!: () => void;
        const active = manager.enqueue(
            slow,
            { c: 3 },
            () =>
                new Promise<void>((resolve) => {
                    release = resolve;
                }),
        );
        const pending = manager.enqueue(slow, { c: 4 }, async () => undefined);
        manager.cleanup(slow, new Error("client disconnected"));
        await expect(pending).rejects.toThrow();
        release();
        await active;
        expect(manager.pending(slow)).toBe(0);
        expect(manager.metrics.dropped).toBeGreaterThanOrEqual(1);
    });
});

describe("compression (spec 012)", () => {
    it("negotiates Accept-Encoding with q=0 and server preference", () => {
        expect(negotiateEncoding("gzip, br", ["br", "gzip"])).toBe("br");
        expect(negotiateEncoding("gzip;q=1, br;q=0.5", ["br", "gzip"])).toBe("gzip");
        expect(negotiateEncoding("br;q=0, gzip", ["br", "gzip"])).toBe("gzip");
        expect(negotiateEncoding("br;q=0, gzip;q=0", ["br", "gzip"])).toBeUndefined();
        expect(negotiateEncoding("deflate", ["br", "gzip"])).toBeUndefined();
        expect(negotiateEncoding("*", ["gzip"])).toBe("gzip");
        expect(negotiateEncoding("identity", ["br", "gzip"])).toBeUndefined();
        expect(negotiateEncoding(null)).toBeUndefined();
    });

    it("excludes statuses, HEAD, SSE, WebSocket, pre-encoded and small responses", () => {
        const base = {
            method: "GET",
            status: 200,
            headers: { "content-type": "application/json" },
            bodyLength: 2048,
            acceptEncoding: "br, gzip",
            policy: { enabled: true, threshold: 1024, encodings: ["br", "gzip"] as any },
        };
        expect(shouldCompress(base)).toBe("br");
        expect(shouldCompress({ ...base, method: "HEAD" })).toBeUndefined();
        expect(shouldCompress({ ...base, status: 204 })).toBeUndefined();
        expect(shouldCompress({ ...base, status: 304 })).toBeUndefined();
        expect(shouldCompress({ ...base, headers: { "content-type": "text/event-stream" } })).toBeUndefined();
        expect(
            shouldCompress({ ...base, headers: { "content-type": "application/json", "content-encoding": "gzip" } }),
        ).toBeUndefined();
        expect(
            shouldCompress({ ...base, headers: { "content-type": "application/json", upgrade: "websocket" } }),
        ).toBeUndefined();
        expect(shouldCompress({ ...base, bodyLength: 10 })).toBeUndefined();
        expect(shouldCompress({ ...base, bodyLength: 0 })).toBeUndefined();
        expect(shouldCompress({ ...base, ifRange: '"etag"' })).toBeUndefined();
        expect(shouldCompress({ ...base, acceptEncoding: "gzip;q=0" })).toBeUndefined();
        expect(shouldCompress({ ...base, policy: { enabled: false } })).toBeUndefined();
        expect(
            shouldCompress({
                ...base,
                body: { small: true },
                bodyLength: undefined,
                headers: { "content-type": "application/json" },
            }),
        ).toBeUndefined();
        expect(
            shouldCompress({
                ...base,
                body: { data: "x".repeat(1024) },
                bodyLength: undefined,
                headers: { "content-type": "application/json" },
            }),
        ).toBe("br");
    });

    it("compresses streams and is opt-in on Applications", async () => {
        const source = new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode("a".repeat(400)));
                controller.close();
            },
        });
        const compressed = new Response(compressStream(source, "gzip")).arrayBuffer();
        const decompressed = gunzipSync(Buffer.from(await compressed)).toString();
        expect(decompressed).toBe("a".repeat(400));

        RaitonConfig.reset();
        const disabled = new Application({ port: 0 });
        expect(disabled.plugins.some((plugin) => plugin.name === "compression-plugin")).toBe(false);
        disabled.artifactHooks.clear();

        const enabled = new Application({
            port: 0,
            compression: { enabled: true, threshold: 32, encodings: ["gzip"] },
        });
        expect(enabled.plugins.some((plugin) => plugin.name === "compression-plugin")).toBe(true);
        enabled.artifactHooks.clear();
        expect(compressionPlugin({ enabled: false }).name).toBe("compression-plugin");
    });

    it("compresses real responses with headers, threshold and exclusions", async () => {
        RaitonConfig.reset();
        const app = new Application({
            port: 0,
            compression: { enabled: true, threshold: 64, encodings: ["gzip"] },
        });
        app.get("/big", () => ({ data: "x".repeat(500) }));
        app.get("/small", () => ({ ok: true }));
        app.get(
            "/sse",
            () =>
                new Response(
                    new ReadableStream({
                        start(controller) {
                            controller.enqueue(new TextEncoder().encode("data: hi\n\n"));
                            controller.close();
                        },
                    }),
                    { headers: { "content-type": "text/event-stream" } },
                ),
        );
        app.get(
            "/encoded",
            () => new Response("already", { headers: { "content-type": "text/plain", "content-encoding": "gzip" } }),
        );

        class MockReply {
            statusCode = 200;
            headers = new Headers();
            body: any;
            status(code: number) {
                this.statusCode = code;
            }
            header(name: string, value: string) {
                this.headers.set(name, value);
            }
            send(body: any) {
                this.body = body;
            }
            text(text: string) {
                this.send(text);
            }
            json(json: any) {
                this.send(json);
            }
            type() {}
        }
        const call = async (url: string, headers: Record<string, string> = { "accept-encoding": "gzip" }) => {
            const reply = new MockReply();
            await app.handle({ method: "GET", url, headers: new Headers(headers) }, reply);
            return reply;
        };

        const big = await call("/big");
        expect(big.headers.get("content-encoding")).toBe("gzip");
        expect(big.headers.get("vary")).toContain("Accept-Encoding");
        expect(Number(big.headers.get("content-length"))).toBe(big.body.byteLength);
        expect(JSON.parse(gunzipSync(Buffer.from(big.body)).toString())).toEqual({ data: "x".repeat(500) });

        const small = await call("/small");
        expect(small.headers.get("content-encoding")).toBeNull();

        const sse = await call("/sse");
        expect(sse.headers.get("content-encoding")).toBeNull();

        const encoded = await call("/encoded");
        expect(encoded.body).toBeInstanceOf(Response);
        expect(encoded.body.headers.get("content-encoding")).toBe("gzip");
        expect(await encoded.body.text()).toBe("already");

        const noAccept = await call("/big", {});
        expect(noAccept.headers.get("content-encoding")).toBeNull();
        app.artifactHooks.clear();
    });
});

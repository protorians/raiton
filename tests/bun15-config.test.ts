import "reflect-metadata";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { RaitonConfig } from "../source/core/config/config.ts";
import { getConfigJsonSchema, validateConfig } from "../source/core/config/schema.ts";
import { defineConfigSync } from "../source/core/config/define.ts";
import { Application } from "../source/core/application.ts";

const previousNodeEnv = process.env.NODE_ENV;

describe("Bun 1.5 configuration (spec 012)", () => {
    beforeEach(() => RaitonConfig.reset());
    afterEach(() => {
        RaitonConfig.reset();
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
    });

    it("exposes safe opt-in defaults for every new field", () => {
        RaitonConfig.applyLoaded({});
        expect(RaitonConfig.get("http2")).toBe(false);
        expect(RaitonConfig.get("reusePort")).toBe(false);
        expect(RaitonConfig.get("idleTimeout")).toBeUndefined();
        expect(RaitonConfig.get("compression")).toEqual({
            enabled: false,
            threshold: 1024,
            encodings: ["br", "gzip"],
        });
        expect(RaitonConfig.get("build")).toMatchObject({
            backend: "esbuild",
            aot: false,
            trim: false,
            obfuscate: false,
            allowCodeFromDisk: false,
            noCompileRuntime: false,
            autoloadBunfig: false,
            autoloadDotenv: false,
        });
        expect(RaitonConfig.get("artifacts")?.mode).toBe("scan");
        expect(RaitonConfig.get("security")).toEqual({ disallowCodeGeneration: false });
        expect(RaitonConfig.get("websocket")).toEqual({
            backpressure: { enabled: true, highWaterMark: 64 },
        });
    });

    it("keeps existing configurations without new fields valid", () => {
        const result = validateConfig({
            rootDir: "./source",
            version: "1.0.0",
            port: 5711,
            artifacts: { types: ["controller"] },
        });
        expect(result.valid).toBe(true);
        expect(result.errors).toHaveLength(0);
    });

    it("rejects http2 without HTTPS/TLS before listening", () => {
        expect(
            validateConfig({ rootDir: "./source", http2: true }).errors.some((error) => error.field === "http2"),
        ).toBe(true);
        expect(
            validateConfig({
                rootDir: "./source",
                http2: true,
                https: { enabled: true },
            }).valid,
        ).toBe(false);
        expect(
            validateConfig({
                rootDir: "./source",
                http2: true,
                https: { enabled: true, certificate: { cert: "", key: "" } },
            }).valid,
        ).toBe(false);
        expect(
            validateConfig({
                rootDir: "./source",
                http2: true,
                https: { enabled: true, certificate: { cert: "CERT", key: "KEY" } },
            }).valid,
        ).toBe(true);
    });

    it("bounds idleTimeout and validates compression options", () => {
        expect(validateConfig({ rootDir: "./source", idleTimeout: 0 }).valid).toBe(true);
        expect(validateConfig({ rootDir: "./source", idleTimeout: 960 }).valid).toBe(true);
        expect(
            validateConfig({ rootDir: "./source", idleTimeout: -1 }).errors.some(
                (error) => error.field === "idleTimeout",
            ),
        ).toBe(true);
        expect(
            validateConfig({ rootDir: "./source", idleTimeout: 961 }).errors.some(
                (error) => error.field === "idleTimeout",
            ),
        ).toBe(true);
        expect(validateConfig({ rootDir: "./source", idleTimeout: 1.5 }).valid).toBe(false);

        const invalid = validateConfig({
            rootDir: "./source",
            compression: {
                enabled: true,
                threshold: -1,
                encodings: ["br", "zstd"],
                level: 12,
            },
        });
        expect(invalid.errors.map((error) => error.field)).toEqual(
            expect.arrayContaining(["compression.threshold", "compression.encodings", "compression.level"]),
        );
        expect(
            validateConfig({
                rootDir: "./source",
                compression: { enabled: true, threshold: 256, encodings: ["br", "gzip"], level: 6 },
            }).valid,
        ).toBe(true);
    });

    it("validates security, websocket backpressure and HTTP session fields", () => {
        expect(
            validateConfig({
                rootDir: "./source",
                security: { disallowCodeGeneration: true },
            }).valid,
        ).toBe(true);
        expect(
            validateConfig({
                rootDir: "./source",
                security: { disallowCodeGeneration: "strict" },
            }).valid,
        ).toBe(true);
        expect(
            validateConfig({
                rootDir: "./source",
                security: { disallowCodeGeneration: "yes" as any },
            }).errors.some((error) => error.field === "security.disallowCodeGeneration"),
        ).toBe(true);
        expect(
            validateConfig({
                rootDir: "./source",
                security: { allowedHosts: [""] },
            }).valid,
        ).toBe(false);

        expect(
            validateConfig({
                rootDir: "./source",
                websocket: { backpressure: { enabled: true, highWaterMark: 8, maxBytes: 4096 } },
            }).valid,
        ).toBe(true);
        expect(
            validateConfig({
                rootDir: "./source",
                websocket: { backpressure: { highWaterMark: 0 } },
            }).errors.some((error) => error.field === "websocket.backpressure.highWaterMark"),
        ).toBe(true);
        expect(
            validateConfig({
                rootDir: "./source",
                websocket: { backpressure: { maxBytes: 0 } },
            }).errors.some((error) => error.field === "websocket.backpressure.maxBytes"),
        ).toBe(true);

        expect(
            validateConfig({
                rootDir: "./source",
                http: {
                    allowedHosts: ["localhost"],
                    session: {
                        proxy: { url: "http://proxy:8080", respectNoProxy: true },
                        tls: { ca: ["CA"], rejectUnauthorized: true },
                        keepAlive: { enabled: true, idleTimeout: 30, maxIdleSockets: 8 },
                        unix: "/tmp/app.sock",
                    },
                },
            }).valid,
        ).toBe(true);
        expect(
            validateConfig({
                rootDir: "./source",
                http: { session: { keepAlive: { idleTimeout: -1, maxIdleSockets: 1.5 } } },
            }).errors.map((error) => error.field),
        ).toEqual(
            expect.arrayContaining(["http.session.keepAlive.idleTimeout", "http.session.keepAlive.maxIdleSockets"]),
        );
        expect(
            validateConfig({
                rootDir: "./source",
                http: { session: { proxy: { url: "" } } },
            }).errors.some((error) => error.field === "http.session.proxy.url"),
        ).toBe(true);
    });

    it("validates build options, loaders and define maps", () => {
        expect(
            validateConfig({
                rootDir: "./source",
                build: {
                    backend: "bun",
                    aot: true,
                    trim: true,
                    sourcemap: "external",
                    explain: "guards",
                    outfile: "build/app",
                    assets: ["public"],
                    aotOrder: ["order.txt"],
                    loaders: { ".data": "base64", ".bin": "binary" },
                    define: { "process.env.FOO": JSON.stringify("bar") },
                    entrypoints: ["source/extra.ts"],
                    minify: { syntax: true, keepNames: true },
                    target: "bun",
                },
            }).valid,
        ).toBe(true);

        const invalid = validateConfig({
            rootDir: "./source",
            build: {
                backend: "rollup" as any,
                sourcemap: "hidden" as any,
                explain: "unknown" as any,
                loaders: { txt: "text", ".x": 42 as any },
                define: { A: 1 as any },
                target: "browser" as any,
                minify: [] as any,
                entrypoints: [""],
            },
        });
        const fields = invalid.errors.map((error) => error.field);
        expect(fields).toEqual(
            expect.arrayContaining([
                "build.backend",
                "build.sourcemap",
                "build.explain",
                "build.loaders.txt",
                "build.loaders..x",
                "build.define",
                "build.target",
                "build.minify",
                "build.entrypoints",
            ]),
        );
    });

    it("publishes the new fields in the JSON schema", () => {
        const schema = getConfigJsonSchema();
        expect(schema.properties.http2.type).toBe("boolean");
        expect(schema.properties.reusePort.default).toBe(false);
        expect(schema.properties.idleTimeout.maximum).toBe(960);
        expect(schema.properties.compression.properties.encodings.items.enum).toEqual(["br", "gzip", "deflate"]);
        expect(schema.properties.build.properties.backend.enum).toEqual(["esbuild", "bun"]);
        expect(schema.properties.http.properties.session).toBeDefined();
        expect(schema.properties.security.properties.disallowCodeGeneration.default).toBe(false);
        expect(schema.properties.artifacts.properties.mode.enum).toContain("glob");
    });

    it("supports programmatic overrides while preserving defaults", () => {
        const config = defineConfigSync({
            rootDir: "./source",
            port: 5720,
            reusePort: true,
            compression: { enabled: true },
        });
        expect(config.port).toBe(5720);
        expect(config.reusePort).toBe(true);
        expect(config.compression).toEqual({ enabled: true });
        expect(config.http2).toBeUndefined();

        RaitonConfig.applyLoaded({
            rootDir: "./source",
            compression: { enabled: true, threshold: 2048 },
            build: { backend: "bun" },
        });
        expect(RaitonConfig.get("compression")).toEqual({
            enabled: true,
            threshold: 2048,
            encodings: ["br", "gzip"],
        });
        expect(RaitonConfig.get("build")?.backend).toBe("bun");
        expect(RaitonConfig.get("http2")).toBe(false);
        expect(RaitonConfig.errors).toHaveLength(0);
    });

    it("makes development explicit in Applications", () => {
        process.env.NODE_ENV = "development";
        const production = new Application({ port: 0, development: false });
        expect(production.development).toBe(false);
        production.artifactHooks.clear();

        const development = new Application({ port: 0, development: true });
        expect(development.development).toBe(true);
        development.artifactHooks.clear();
    });
});

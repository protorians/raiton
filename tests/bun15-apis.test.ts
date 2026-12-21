import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, test as baseTest } from "bun:test";
import { diffLines, diffStructured, diffText, diffJson, parsePatch } from "../source/core/helpers/diff.ts";
import { allKeyed, allSettledKeyed } from "../source/core/helpers/async.ts";
import {
    ArchiveError,
    createArchive,
    createZipArchive,
    extractArchive,
    isArchiveAvailable,
    readArchive,
    writeArchive,
} from "../source/core/archive/index.ts";
import {
    createHttpSession,
    disposeHttpSessions,
    httpFetch,
    HttpSession,
    HttpSessionUnsupportedError,
    matchesNoProxyEntry,
    setDefaultHttpSession,
    shouldBypassProxy,
} from "../source/framework/http/session.ts";
import {
    BunRedisUnsupportedError,
    createBunRedisClient,
    isBunRedisAvailable,
    redactRedisUrl as redactRedisUrlFromRedis,
} from "../source/core/helpers/bun-redis.ts";
import {
    openSqliteDatabase,
    registerSqliteAggregate,
    registerSqliteFunction,
    registerSqliteRowHooks,
    SqliteUnsupportedError,
} from "../source/core/helpers/sqlite.ts";
import {
    activeCodeGenerationGuard,
    codeGenerationRemediation,
    installCodeGenerationGuard,
    resolveCodeGenerationPolicy,
} from "../source/core/security/code-generation.ts";
import {
    diagnoseViteImports,
    findViteImportsInSource,
    scanViteImports,
    supportsViteImports,
} from "../source/core/vite-imports.ts";
import {
    clearStaticArtifactModules,
    discoverArtifacts,
    findStaticRegistry,
    generateStaticRegistryModule,
    getStaticArtifactModules,
    matchArtifactGlob,
    registerStaticArtifactModules,
    writeStaticRegistry,
} from "../source/core/artifact-discovery.ts";
import {
    aotCompilerArgs,
    createAotProfile,
    findAotConfigFile,
    generateAotEntrySource,
    supportsAot,
    validateAotOptions,
    writeAotEntry,
} from "../source/core/aot/index.ts";
import { detectRuntimeCapabilities, parseVersion } from "../source/framework/runtime/capabilities.ts";
import { ORM_TYPES, ormArtifactFiles } from "../source/generators/orm.templates.ts";
import { artifactFiles } from "../source/generators/artifact.templates.ts";
import { projectFiles } from "../source/generators/project.templates.ts";
import { RaitonConfig } from "../source/core/config/config.ts";

const roots: string[] = [];

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-bun15-apis-"));
    roots.push(directory);
    return directory;
}

function write(root: string, relative: string, content: string): void {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf-8");
}

afterEach(() => {
    activeCodeGenerationGuard()?.restore();
    RaitonConfig.reset();
    clearStaticArtifactModules();
    for (const directory of roots.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

const testWithFixture = baseTest.extend<{ greeting: string }>({
    greeting: async ({}, use) => {
        await use("hello from test.extend");
    },
});

testWithFixture("supports Bun 1.5 test.extend fixtures", ({ greeting }) => {
    expect(greeting).toBe("hello from test.extend");
});

describe("multi-runtime helpers (spec 012)", () => {
    it("produces identical structured and unified diffs with Bun.diff and the fallback", () => {
        const before = "line 1\r\nline 2\r\nline 3\r\nline 4\n";
        const after = "line 1\nline 2 changed\nline 3\nline 4\nextra\n";
        const native = diffStructured(before, after, { fromFile: "a.txt", toFile: "b.txt" });
        expect(native.equal).toBe(false);
        expect(native.patch).toContain("--- a.txt");
        expect(native.patch).toContain("+++ b.txt");
        expect(native.patch).toContain("-line 2");
        expect(native.patch).toContain("+line 2 changed");
        expect(native.hunks.length).toBeGreaterThanOrEqual(1);
        expect(diffText("same", "same")).toBe("");
        expect(diffStructured("same", "same").equal).toBe(true);
        expect(diffLines("", "").length).toBe(0);
        expect(diffJson({ a: 1 }, { a: 2 })).toContain('+  "a": 2');
        expect(parsePatch(native.patch).length).toBe(native.hunks.length);

        const BunObject = (globalThis as any).Bun;
        const original = BunObject?.diff?.lines;
        let fallback: ReturnType<typeof diffStructured>;
        try {
            if (BunObject?.diff) BunObject.diff.lines = undefined;
            fallback = diffStructured(before, after, { fromFile: "a.txt", toFile: "b.txt" });
        } finally {
            if (BunObject?.diff && original) BunObject.diff.lines = original;
        }
        expect(fallback!.equal).toBe(native.equal);
        expect(fallback!.patch).toBe(native.patch);
        expect(fallback!.lines).toEqual(native.lines);
    });

    it("handles moved lines, empty inputs and large diffs", () => {
        const movedBefore = "a\nb\nc\nd\ne\n";
        const movedAfter = "c\nd\ne\na\nb\n";
        const moved = diffStructured(movedBefore, movedAfter);
        expect(moved.equal).toBe(false);
        expect(moved.patch.length).toBeGreaterThan(0);

        const largeBefore = Array.from({ length: 1500 }, (_, index) => `v${index}`).join("\n");
        const largeAfter = Array.from({ length: 1500 }, (_, index) => (index === 1000 ? "changed" : `v${index}`)).join(
            "\n",
        );
        const large = diffStructured(largeBefore, largeAfter);
        expect(large.patch).toContain("+changed");
        expect(diffStructured("", "a\n").patch).toContain("+a");
        expect(diffStructured("a\n", "").patch).toContain("-a");
    });

    it("runs allKeyed/allSettledKeyed with native support and fallback", async () => {
        const values = await allKeyed({
            a: Promise.resolve(1),
            b: Promise.resolve("two"),
            c: 3 as any,
        });
        expect(values).toEqual({ a: 1, b: "two", c: 3 });
        expect(await allKeyed({})).toEqual({});

        await expect(
            allKeyed({
                ok: Promise.resolve(1),
                bad: Promise.reject(new Error("nope")),
            }),
        ).rejects.toThrow("nope");

        const settled = await allSettledKeyed({
            ok: Promise.resolve(1),
            bad: Promise.reject(new Error("nope")),
        });
        expect(settled.ok).toEqual({ status: "fulfilled", value: 1 });
        expect(settled.bad.status).toBe("rejected");
        expect(await allSettledKeyed({})).toEqual({});

        const nativeAllKeyed = (Promise as any).allKeyed;
        const nativeAllSettledKeyed = (Promise as any).allSettledKeyed;
        try {
            (Promise as any).allKeyed = undefined;
            (Promise as any).allSettledKeyed = undefined;
            expect(await allKeyed({ x: Promise.resolve(5), y: Promise.resolve(6) })).toEqual({ x: 5, y: 6 });
            await expect(allKeyed({ x: Promise.reject(new Error("fallback")) })).rejects.toThrow("fallback");
            const fallbackSettled = await allSettledKeyed({
                x: Promise.resolve(5),
                y: Promise.reject(new Error("fallback")),
            });
            expect(fallbackSettled.x).toEqual({ status: "fulfilled", value: 5 });
            expect(fallbackSettled.y.status).toBe("rejected");
        } finally {
            (Promise as any).allKeyed = nativeAllKeyed;
            (Promise as any).allSettledKeyed = nativeAllSettledKeyed;
        }
    });
});

describe("archives, HTTP sessions, security and optional adapters", () => {
    it("creates, reads and extracts ZIP/TAR archives with explicit errors", async () => {
        expect(isArchiveAvailable()).toBe(true);
        const directory = tempDir();
        const zipFile = path.join(directory, "bundle.zip");
        const entries = {
            "main.mjs": "console.log('ok')",
            "assets/data.txt": new TextEncoder().encode("payload"),
        };
        await writeArchive(zipFile, entries, { format: "zip" });
        const zipBytes = fs.readFileSync(zipFile);
        expect(zipBytes[0]).toBe(0x50);
        expect(zipBytes[1]).toBe(0x4b);
        const read = await readArchive(zipFile);
        expect(read.map((entry) => entry.path)).toEqual(["assets/data.txt", "main.mjs"]);
        expect(new TextDecoder().decode(read[1].data)).toBe("console.log('ok')");

        const extracted = path.join(directory, "out");
        const result = await extractArchive(zipFile, extracted);
        expect(result.entries).toBe(2);
        expect(fs.readFileSync(path.join(extracted, "main.mjs"), "utf-8")).toBe("console.log('ok')");
        expect(fs.readFileSync(path.join(extracted, "assets/data.txt"), "utf-8")).toBe("payload");

        const filtered = await readArchive(zipFile, { glob: "*.mjs" });
        expect(filtered.map((entry) => entry.path)).toEqual(["main.mjs"]);

        const tar = await createArchive(entries, { format: "tar" });
        const tarRead = await readArchive(tar, { format: "tar" });
        expect(tarRead.map((entry) => entry.path)).toEqual(["assets/data.txt", "main.mjs"]);
        const tarGz = await createArchive(entries, { format: "tar.gz" });
        const tarGzRead = await readArchive(tarGz, { format: "tar.gz" });
        expect(tarGzRead.length).toBe(2);

        await expect(createZipArchive(entries, { password: "secret" })).rejects.toMatchObject({
            code: "ARCHIVE_PASSWORD_UNSUPPORTED",
        });
        await expect(createArchive({ "../escape": "x" }, { format: "zip" })).rejects.toBeInstanceOf(ArchiveError);
        await expect(createArchive({ "a.txt": "x", "A.txt": "y" }, { format: "zip" })).rejects.toMatchObject({
            code: "ARCHIVE_DUPLICATE_ENTRY",
        });
    });

    it("evaluates NO_PROXY wildcards, CIDR, host:port and proxy:false", () => {
        expect(matchesNoProxyEntry(new URL("https://api.example.com/x"), "*.example.com")).toBe(true);
        expect(matchesNoProxyEntry(new URL("https://example.com/x"), "*.example.com")).toBe(false);
        expect(matchesNoProxyEntry(new URL("https://example.com/x"), ".example.com")).toBe(true);
        expect(matchesNoProxyEntry(new URL("https://sub.example.com/x"), "example.com")).toBe(true);
        expect(matchesNoProxyEntry(new URL("https://other.test/x"), "example.com")).toBe(false);
        expect(matchesNoProxyEntry(new URL("http://10.1.2.3/x"), "10.0.0.0/8")).toBe(true);
        expect(matchesNoProxyEntry(new URL("http://11.1.2.3/x"), "10.0.0.0/8")).toBe(false);
        expect(matchesNoProxyEntry(new URL("http://localhost:8080/x"), "localhost:8080")).toBe(true);
        expect(matchesNoProxyEntry(new URL("http://localhost:9090/x"), "localhost:8080")).toBe(false);
        expect(matchesNoProxyEntry(new URL("https://anything.test/x"), "*")).toBe(true);
        expect(shouldBypassProxy("https://api.example.com", "localhost,*.example.com")).toBe(true);
        expect(shouldBypassProxy("https://api.example.com", "localhost")).toBe(false);
    });

    it("creates HTTP sessions lazily, routes fetches and releases resources", async () => {
        const calls: any[] = [];
        const session = new HttpSession(
            { keepAlive: { idleTimeout: 10 } },
            {
                fetch: (async (input: any, init: any) => {
                    calls.push({ input: String(input), init });
                    return new Response("mock");
                }) as any,
                ignoreEnv: true,
            },
        );
        expect(session.supportsNativeSession).toBe(true);
        expect(await (await session.fetch("http://example.test/a")).text()).toBe("mock");
        expect(calls).toHaveLength(1);
        session.dispose();

        await disposeHttpSessions();
        setDefaultHttpSession(
            new HttpSession(
                {},
                {
                    fetch: (async () => new Response("configured")) as any,
                },
            ),
        );
        const response = await httpFetch("http://example.test/");
        expect(await response.text()).toBe("configured");
        await disposeHttpSessions();

        expect(() => createHttpSession({ proxy: "http://proxy:8080" }, { nativeSession: false })).toThrow(
            HttpSessionUnsupportedError,
        );
        expect(() => createHttpSession({ tls: { ca: "CA" } }, { nativeSession: false })).toThrow(
            HttpSessionUnsupportedError,
        );
        const direct = createHttpSession(
            {},
            {
                nativeSession: false,
                fetch: (async () => new Response("ok")) as any,
            },
        );
        expect(await (await direct.fetch("http://example.test")).text()).toBe("ok");
        direct.dispose();

        const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("native") });
        try {
            const nativeSession = new HttpSession({ keepAlive: false }, { ignoreEnv: true });
            const nativeResponse = await nativeSession.fetch(`http://127.0.0.1:${server.port}/`);
            expect(await nativeResponse.text()).toBe("native");
            nativeSession.dispose();
            // The session remains reusable after dispose().
            const again = await nativeSession.fetch(`http://127.0.0.1:${server.port}/`);
            expect(await again.text()).toBe("native");
        } finally {
            server.stop(true);
        }
    });

    it("blocks eval/new Function when security.disallowCodeGeneration is enabled", () => {
        expect(resolveCodeGenerationPolicy(false, undefined)).toBe(false);
        expect(resolveCodeGenerationPolicy(true, "strict")).toBe("strict");
        expect(codeGenerationRemediation()).toContain("eval");

        const guard = installCodeGenerationGuard(true);
        expect(guard?.installed).toBe(true);
        expect(() => eval("1 + 1")).toThrow(/disabled/);
        expect(() => new Function("return 2")()).toThrow(/disabled/);
        try {
            eval("1+1");
        } catch (error: any) {
            expect(error.code).toBe("CODE_GENERATION_DISALLOWED");
        }
        guard?.restore();
        expect(eval("2 + 2")).toBe(4);
    });

    it("keeps Bun.redis and bun:sqlite optional and lazily loaded", async () => {
        expect(isBunRedisAvailable()).toBe(true);
        expect(redactRedisUrlFromRedis("redis://user:secret@localhost:6379/0")).not.toContain("secret");
        expect(() => createBunRedisClient("redis://localhost:6379", { autoConnect: false })).not.toThrow();
        expect(new BunRedisUnsupportedError().code).toBe("BUN_REDIS_UNSUPPORTED_RUNTIME");
        expect(new SqliteUnsupportedError().code).toBe("SQLITE_UNSUPPORTED_RUNTIME");

        const database = await openSqliteDatabase();
        expect(registerSqliteFunction(database, "twice", (value: number) => value * 2)).toBe(true);
        expect((database.query!("SELECT twice(4) AS value").get() as any).value).toBe(8);
        expect(
            registerSqliteAggregate(database, "total", {
                start: () => 0,
                step: (sum: number, value: number) => sum + value,
                result: (sum: number) => sum,
            }),
        ).toBe(true);
        expect((database.query!("SELECT total(3) AS value").get() as any).value).toBe(3);
        database.run("CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)");
        const inserted: any[] = [];
        expect(registerSqliteRowHooks(database, { onInsert: (context) => inserted.push(context) })).toBe(true);
        database.run("INSERT INTO items (name) VALUES ('a')");
        expect(inserted[0]?.table).toBe("items");
        database.close();
    });
});

describe("artifact discovery, Vite imports and AOT profiles", () => {
    it("discovers artifacts deterministically in scan, glob and static modes", () => {
        const root = tempDir();
        write(root, "source/controllers/users.controller.ts", "export class UsersController {}\n");
        write(root, "source/services/users.service.ts", "export class UsersService {}\n");
        write(root, "source/services/zzz.service.ts", "export class ZzzService {}\n");
        write(root, "tests/fixture.controller.ts", "export class Fixture {}\n");
        write(root, "node_modules/pkg/x.controller.ts", "export class X {}\n");
        write(root, "dist/generated.controller.ts", "export class Y {}\n");

        const scan = discoverArtifacts(root, { mode: "scan" });
        expect(scan.artifacts.map((entry) => entry.relative)).toEqual([
            "source/controllers/users.controller.ts",
            "source/services/users.service.ts",
            "source/services/zzz.service.ts",
        ]);
        const globbed = discoverArtifacts(root, { mode: "glob", glob: "**/*.service.ts" });
        expect(globbed.artifacts.map((entry) => entry.relative)).toEqual([
            "source/services/users.service.ts",
            "source/services/zzz.service.ts",
        ]);

        const registry = writeStaticRegistry(root, undefined, { types: [] });
        expect(fs.existsSync(registry.file)).toBe(true);
        expect(findStaticRegistry(root)).toBe(registry.file);
        const staticResult = discoverArtifacts(root, { mode: "static" });
        expect(staticResult.artifacts.map((entry) => entry.relative)).toEqual(
            scan.artifacts.map((entry) => entry.relative),
        );
        const moduleSource = generateStaticRegistryModule(root, staticResult);
        expect(moduleSource).toContain("import * as artifact0");
        expect(moduleSource).toContain("export default artifacts");

        // Missing static file and duplicate entries become diagnostics.
        write(
            root,
            ".raiton/artifacts.registry.json",
            JSON.stringify({
                artifacts: [
                    "source/controllers/users.controller.ts",
                    "source/controllers/users.controller.ts",
                    "source/missing.controller.ts",
                ],
            }),
        );
        const diagnostic = discoverArtifacts(root, { mode: "static" });
        expect(diagnostic.diagnostics.map((item) => item.code)).toEqual(
            expect.arrayContaining(["ARTIFACT_DUPLICATE", "ARTIFACT_FILE_MISSING"]),
        );

        expect(matchArtifactGlob("source/a.controller.ts", "**/*.controller.ts")).toBe(true);
        expect(matchArtifactGlob("source/a.controller.ts", "**/*.{controller,dto}.ts")).toBe(true);
        expect(matchArtifactGlob("source/a.service.ts", "**/*.{controller,dto}.ts")).toBe(false);
        expect(matchArtifactGlob("source/a.controller.ts", "!**/*.service.ts")).toBe(true);
        expect(matchArtifactGlob("source/a.service.ts", ["**/*.ts", "!**/*.service.ts"])).toBe(false);

        registerStaticArtifactModules([{ file: "a.ts", module: {} }]);
        expect(getStaticArtifactModules()?.length).toBe(1);
        clearStaticArtifactModules();
        expect(getStaticArtifactModules()).toBeNull();
    });

    it("detects Vite import suffixes and diagnoses unsupported backends", () => {
        const source = [
            'import inline from "./asset.txt?inline"',
            'import worker from "./worker.ts?worker"',
            'import wasm from "./module.wasm?init"',
            'import source wasmSource from "./demo.wasm"',
            'import styles from "./card.module.css"',
            'import plain from "./plain.ts"',
        ].join("\n");
        const findings = findViteImportsInSource(source, "source/main.ts");
        expect(findings.map((finding) => finding.kind)).toEqual(
            expect.arrayContaining(["inline", "worker", "init", "wasm-source", "css-module"]),
        );
        expect(findings.some((finding) => finding.specifier.includes("plain.ts"))).toBe(false);

        const root = tempDir();
        write(root, "source/main.ts", source);
        write(root, "README.md", "import x from './x?inline'");
        const scanned = scanViteImports([path.join(root, "source/main.ts"), path.join(root, "README.md")]);
        expect(scanned.length).toBe(findings.length);

        expect(supportsViteImports({ backend: "bun", bun15: true })).toBe(true);
        expect(supportsViteImports({ backend: "esbuild", bun15: true })).toBe(false);
        const info = diagnoseViteImports(findings, { backend: "bun", bun15: true, runtime: "bun 1.5.0" });
        expect(info[0].code).toBe("VITE_IMPORTS_SUPPORTED");
        expect(info[0].severity).toBe("info");
        const error = diagnoseViteImports(findings, { backend: "esbuild", bun15: true, runtime: "bun 1.5.0" });
        expect(error[0].code).toBe("VITE_SUFFIX_UNSUPPORTED");
        expect(error[0].severity).toBe("error");
    });

    it("validates AOT options and generates deterministic entries and compiler args", () => {
        const capabilities = detectRuntimeCapabilities();
        expect(supportsAot(capabilities)).toBe(true);
        expect(parseVersion("1.5.0-beta.1")).toEqual([1, 5, 0]);

        const valid = validateAotOptions(
            {
                aot: true,
                trim: true,
                sourcemap: "external",
                explain: "trim",
                development: false,
                autoloadBunfig: true,
                autoloadDotenv: false,
                disallowCodeGeneration: "strict",
                assets: ["README.md"],
            },
            capabilities,
        );
        expect(valid.valid).toBe(true);

        const invalid = validateAotOptions(
            {
                trim: true,
                noCompileRuntime: true,
                obfuscate: true,
                sourcemap: "inline",
                explain: "unknown" as any,
            },
            capabilities,
        );
        expect(invalid.valid).toBe(false);
        expect(invalid.errors.map((error) => error.code)).toEqual(expect.arrayContaining(["AOT_INVALID_OPTIONS"]));

        const root = tempDir();
        write(root, "README.md", "readme");
        write(root, "order.txt", "source/main.ts\n");
        write(root, "source/main.ts", "export default async () => ({ok: true})\n");
        write(root, "source/controllers/users.controller.ts", "export class UsersController {}\n");
        write(root, "raiton.config.ts", "export default {rootDir: './source'}\n");

        const missingAsset = validateAotOptions(
            { assets: ["missing.txt"], aotOrder: ["missing-order.txt"] },
            capabilities,
            root,
        );
        expect(missingAsset.valid).toBe(false);
        expect(missingAsset.errors.map((error) => error.code)).toEqual(
            expect.arrayContaining(["AOT_ASSET_MISSING", "AOT_ORDER_FILE_MISSING"]),
        );

        expect(findAotConfigFile(root)).toContain("raiton.config.ts");
        const profile = createAotProfile({
            workdir: root,
            source: path.join(root, "source"),
            bootstrapper: path.join(root, "source/main.ts"),
            projectName: "demo",
            buildOptions: {
                development: false,
                sourcemap: "external",
                disallowCodeGeneration: true,
                allowCodeFromDisk: true,
            },
            artifactsConfig: { types: [] },
        });
        expect(profile.artifacts.map((entry) => entry.relative)).toEqual(["controllers/users.controller.ts"]);
        const entry = generateAotEntrySource(profile);
        expect(entry).toContain('import "reflect-metadata";');
        expect(entry).toContain("registerStaticArtifactModules([");
        expect(entry).toContain("import * as artifact0");
        expect(entry).toContain("RaitonConfig.applyLoaded");
        const written = writeAotEntry(profile);
        expect(fs.existsSync(written)).toBe(true);

        const args = aotCompilerArgs({
            ...profile,
            buildOptions: {
                ...profile.buildOptions,
                trim: true,
                obfuscate: true,
                explain: "trim",
                assets: ["README.md"],
                aotOrder: ["order.txt"],
                noCompileRuntime: false,
                autoloadBunfig: true,
                autoloadDotenv: false,
                disallowCodeGeneration: "strict",
            },
        });
        expect(args).toEqual(
            expect.arrayContaining([
                "--compile",
                "--aot",
                "--trim",
                "--obfuscate",
                "--explain=trim",
                "--sourcemap=external",
                "--asset",
                "README.md",
                "--aot-order",
                "order.txt",
                "--aot-allow-code-from-disk",
                "--production",
                "--compile-autoload-bunfig",
                "--no-compile-autoload-dotenv",
                "--disallow-code-generation-from-strings=strict",
            ]),
        );
    });
});

describe("templates and diagnostics (spec 012)", () => {
    it("updates Bun templates without imposing Bun tooling on Node/Deno", () => {
        const bunFiles = projectFiles({ name: "demo", template: "api", runtime: "bun" });
        const bunPkg = JSON.parse(bunFiles.find((file) => file.path === "package.json")!.content);
        expect(bunPkg.scripts).toMatchObject({
            check: "bun check --no-script",
            lint: "bun lint --no-script",
            fmt: "bun fmt --no-script",
        });
        expect(bunPkg.devDependencies["@types/bun"]).toBe("^1.5.0");
        expect(bunFiles.map((file) => file.path)).toContain("bunfig.toml");
        const bunTest = bunFiles.find((file) => file.path === "tests/demo.test.ts")!;
        expect(bunTest.content).toContain('from "bun:test"');
        const bunConfig = bunFiles.find((file) => file.path === "raiton.config.ts")!;
        expect(bunConfig.content).toContain("http2: true");
        expect(bunConfig.content).toContain("compression:");
        expect(bunConfig.content).toContain("aot: true");

        for (const runtime of ["node", "deno"] as const) {
            const files = projectFiles({ name: "demo", template: "api", runtime });
            const pkg = JSON.parse(files.find((file) => file.path === "package.json")!.content);
            expect(pkg.scripts.check).toBeUndefined();
            expect(pkg.scripts.lint).toBeUndefined();
            expect(pkg.scripts.fmt).toBeUndefined();
            expect(files.map((file) => file.path)).not.toContain("bunfig.toml");
            const test = files.find((file) => file.path === "tests/demo.test.ts")!;
            expect(test.content).toContain("node:test");
        }

        const generatedBun = artifactFiles("test", "users", "bun");
        expect(generatedBun[0].content).toContain('from "bun:test"');
        const generatedNode = artifactFiles("test", "users", "node");
        expect(generatedNode[0].content).toContain('from "node:test"');

        for (const orm of ORM_TYPES) {
            const files = ormArtifactFiles(orm, "source/database");
            expect(files.length).toBeGreaterThan(0);
            if (orm === "drizzle") {
                const provider = files.find((file) => file.path.includes("drizzle.provider"))!;
                expect(provider.content).toContain("DATABASE_URL");
                expect(provider.content).toContain("onUnmount");
                expect(provider.content).toContain("Bun SQL client");
            }
        }
    });
});

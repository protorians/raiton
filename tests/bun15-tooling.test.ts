import "reflect-metadata";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { RaitonBuilder } from "../source/core/builder.ts";
import { RaitonConfig } from "../source/core/config/config.ts";

const REPO = path.resolve(import.meta.dir, "..");
const BIN = path.join(REPO, "source", "bin", "index.ts");
const roots: string[] = [];

class TestBuilder extends RaitonBuilder {
    public compileNow() {
        return this.compile();
    }

    public globEntry(pattern: string) {
        return (this as any).expandEntrypointGlob(pattern);
    }

    public typecheckNow(options: any = {}) {
        return this.typecheck(options);
    }
}

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-bun15-tooling-"));
    roots.push(directory);
    return directory;
}

function write(root: string, relative: string, content: string): void {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf-8");
}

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

function cli(cwd: string, args: string[]) {
    const result = spawnSync(process.execPath, [BIN, ...args], {
        cwd,
        encoding: "utf-8",
        env: { ...process.env, NO_COLOR: "1" },
        timeout: 90_000,
    });
    return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function projectFixture(): string {
    const root = tempDir();
    write(
        root,
        "package.json",
        JSON.stringify(
            {
                name: "tooling-fixture",
                private: true,
                type: "module",
                dependencies: { raiton: "file:..", "reflect-metadata": "^0.2.2" },
                devDependencies: { "@types/bun": "^1.5.0" },
            },
            null,
            2,
        ),
    );
    fs.mkdirSync(path.join(root, "node_modules"), { recursive: true });
    fs.symlinkSync(REPO, path.join(root, "node_modules", "raiton"), "dir");
    write(
        root,
        "tsconfig.json",
        JSON.stringify(
            {
                compilerOptions: {
                    target: "ES2022",
                    module: "NodeNext",
                    moduleResolution: "NodeNext",
                    strict: true,
                    experimentalDecorators: true,
                    emitDecoratorMetadata: true,
                    noEmit: true,
                    skipLibCheck: true,
                    types: ["bun"],
                },
                include: ["source"],
            },
            null,
            2,
        ),
    );
    write(
        root,
        "source/main.ts",
        `export default async (thread: any) => {
  const {Application, RaitonConfig} = await import(${JSON.stringify(path.join(REPO, "source/core/index.ts"))});
  const {RuntimeType} = await import(${JSON.stringify(path.join(REPO, "source/framework/enums/index.ts"))});
  const project = RaitonConfig.toObject();
  const app = new Application({
    port: project.port ?? 5711,
    prefix: project.prefix ?? "/api",
    hostname: project.hostname,
  });
  return await thread.setup({application: app, runtime: RuntimeType.Bun}).run();
};
`,
    );
    return root;
}

beforeEach(() => {
    RaitonConfig.reset();
    RaitonConfig.current.set("rootDir", "./source");
});
afterEach(() => {
    RaitonConfig.reset();
    for (const directory of roots.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

describe("Bun 1.5 build tooling (spec 012)", () => {
    it("runs bun check and falls back cleanly, failing the typecheck preflight on errors", async () => {
        const root = tempDir();
        write(
            root,
            "tsconfig.json",
            JSON.stringify({
                compilerOptions: {
                    target: "ES2022",
                    module: "NodeNext",
                    moduleResolution: "NodeNext",
                    strict: true,
                    noEmit: true,
                },
                include: ["source"],
            }),
        );
        write(root, "source/main.ts", "export const value: number = 1;\n");

        const builder = new TestBuilder(root, { serve: true, check: true });
        await builder.typecheckNow({ incremental: true });
        expect(fs.existsSync(path.join(root, "tsconfig.bun-check.tsbuildinfo"))).toBe(true);

        write(root, "source/main.ts", "export const value: number = 'not-a-number';\n");
        let failure: any;
        try {
            await builder.typecheckNow();
        } catch (error) {
            failure = error;
        }
        expect(failure).toBeDefined();
        expect(failure.code).toBe("TYPECHECK_FAILED");
        expect(failure.exitCode).toBe(4);
        expect(String(failure.message)).toContain("TS2322");
    });

    it("compiles with the Bun backend, validates loaders and expands glob entry points", async () => {
        const root = tempDir();
        write(root, "source/main.ts", "export default async () => ({ok: true})\n");
        write(
            root,
            "source/controllers/users.controller.ts",
            "export class UsersController { list() { return [] } }\n",
        );
        write(root, "source/extra/one.ts", "export const one = 1\n");
        write(root, "source/extra/two.ts", "export const two = 2\n");

        const builder = new TestBuilder(root, {
            serve: true,
            hmr: false,
            check: false,
            build: { backend: "bun", loaders: { ".txt": "text" } },
        });
        await builder.prepare();
        await builder.compileNow();
        expect(builder.buildResult?.backend).toBe("bun");
        expect(fs.existsSync(path.join(root, ".raiton", "server", "main.mjs"))).toBe(true);
        expect(fs.existsSync(path.join(root, ".raiton", "server", "controllers", "users.controller.mjs"))).toBe(true);

        const matches = builder.globEntry("source/extra/*.ts");
        expect(matches.map((file) => path.basename(file)).sort()).toEqual(["one.ts", "two.ts"]);

        const badLoader = new TestBuilder(root, {
            serve: true,
            hmr: false,
            check: false,
            build: { backend: "bun", loaders: { ".txt": "unknown-loader" } },
        });
        await badLoader.prepare();
        await expect(badLoader.compileNow()).rejects.toMatchObject({ code: "BUN_BUILD_INVALID_LOADER" });
    }, 60_000);

    it("supports custom outdir and declaration generation with bun build --dts", async () => {
        const root = tempDir();
        write(root, "source/main.ts", "export default async () => ({ok: true})\n");
        write(root, "lib/entry.ts", "export const answer: number = 42\n");
        const builder = new TestBuilder(root, {
            serve: true,
            hmr: false,
            check: false,
            build: { backend: "bun", outdir: "custom-out" },
        });
        await builder.prepare();
        await builder.compileNow();
        expect(fs.existsSync(path.join(root, "custom-out", "main.mjs"))).toBe(true);

        const declarations = await builder.buildDeclarations({
            entry: [path.join(root, "lib", "entry.ts")],
            outdir: "types-out",
        });
        expect(
            fs.existsSync(path.join(declarations.outdir, "entry.d.ts")) ||
                fs.existsSync(path.join(declarations.outdir, "lib", "entry.d.ts")),
        ).toBe(true);
    }, 60_000);

    it("runs the check CLI with stable JSON and exit codes", () => {
        const root = tempDir();
        write(
            root,
            "tsconfig.json",
            JSON.stringify({
                compilerOptions: {
                    target: "ES2022",
                    module: "NodeNext",
                    moduleResolution: "NodeNext",
                    strict: true,
                    noEmit: true,
                },
                include: ["source"],
            }),
        );
        write(root, "source/main.ts", "export const value: number = 1;\n");

        const ok = cli(root, ["check", "--json"]);
        expect(ok.status, ok.stderr).toBe(0);
        const payload = JSON.parse(ok.stdout);
        expect(payload.ok).toBe(true);
        expect(payload.runtime.checker).toBe("bun-check");

        write(root, "source/main.ts", "export const value: number = 'bad';\n");
        const failed = cli(root, ["check", "--json"]);
        expect(failed.status).toBe(4);
        const error = JSON.parse(failed.stdout);
        expect(error.error).toBe(true);
        expect(error.code).toBe("TYPECHECK_FAILED");
    }, 60_000);

    it("documents new build flags in CLI help", () => {
        const result = cli(REPO, ["build", "--help"]);
        expect(result.status).toBe(0);
        for (const flag of [
            "--check",
            "--no-check",
            "--incremental",
            "--no-follow-imports",
            "--backend",
            "--compile",
            "--aot",
            "--trim",
            "--outfile",
            "--outdir",
            "--explain",
            "--sourcemap",
            "--obfuscate",
            "--asset",
            "--aot-allow-code-from-disk",
            "--no-compile-runtime",
            "--aot-order",
            "--compile-autoload-bunfig",
            "--disallow-code-generation-from-strings",
            "--archive",
            "--dts",
            "--library",
        ]) {
            expect(result.stdout).toContain(flag);
        }
        const start = cli(REPO, ["start", "--help"]);
        expect(start.status).toBe(0);
        expect(start.stdout).toContain("--check");
        expect(start.stdout).toContain("--disallow-code-generation-from-strings");
    });

    it("resolves raiton/* type imports under nodenext", () => {
        // Declarations are gitignored: generate them when a fresh checkout has
        // not run `bun run build:types` yet.
        if (!fs.existsSync(path.join(REPO, "build", "types", "core", "index.d.ts"))) {
            const built = spawnSync(process.execPath, [path.join(REPO, "scripts", "build-types.ts")], {
                cwd: REPO,
                encoding: "utf-8",
            });
            expect(built.status, built.stderr).toBe(0);
        }
        const root = tempDir();
        fs.mkdirSync(path.join(root, "node_modules"), { recursive: true });
        fs.symlinkSync(REPO, path.join(root, "node_modules", "raiton"), "dir");
        write(
            root,
            "tsconfig.json",
            JSON.stringify({
                compilerOptions: {
                    target: "ES2022",
                    module: "NodeNext",
                    moduleResolution: "NodeNext",
                    strict: true,
                    noEmit: true,
                    skipLibCheck: true,
                },
                include: ["source"],
            }),
        );
        write(
            root,
            "source/main.ts",
            `import type {ConfigurableInterface} from "raiton/types"
import type {RuntimeServerOptionsInterface} from "raiton/types"
export const config: Partial<ConfigurableInterface> = {rootDir: "./source"}
export const options: RuntimeServerOptionsInterface = {development: false, http2: false, reusePort: false}
`,
        );
        const result = cli(root, ["check", "--json"]);
        expect(result.status, result.stderr).toBe(0);
        expect(JSON.parse(result.stdout).ok).toBe(true);
    }, 60_000);

    it("reports stable doctor/inspect diagnostics with runtime capabilities and no secrets", async () => {
        const root = projectFixture();
        const port = await freePort();
        write(
            root,
            "raiton.config.json",
            JSON.stringify({
                rootDir: "./source",
                version: "0.1.0",
                port,
                hostname: "127.0.0.1",
            }),
        );

        const doctor = cli(root, ["doctor", "--json"]);
        expect(doctor.status, doctor.stderr).toBe(0);
        const payload = JSON.parse(doctor.stdout);
        expect(payload.runtime.name).toBe("bun");
        expect(payload.runtime.tools.check).toBe(true);
        expect(payload.runtime.http2).toBe(true);
        expect(payload.runtime.aot).toBe(true);
        expect(payload.runtime.capabilities.bun15).toBe(true);
        expect(payload.runtime.securityRecommendation).toContain("Bun 1.5");
        const codes = payload.issues.map((issue: any) => issue.code);
        expect(codes).toEqual(
            expect.arrayContaining([
                "BUN_VERSION",
                "BUN_TOOLS",
                "BUN_HTTP2",
                "BUN_AOT",
                "BUN_NATIVE_ADDON",
                "BUN_TYPES_VERSION",
                "BUN_SECURITY_RECOMMENDATION",
            ]),
        );
        expect(JSON.stringify(payload)).not.toMatch(/NPM_TOKEN|GITHUB_TOKEN|SECRET/);

        const inspect = cli(root, ["inspect", "--json"]);
        expect(inspect.status, inspect.stderr).toBe(0);
        const manifest = JSON.parse(inspect.stdout);
        expect(manifest.runtime).toBe("bun");
        expect(manifest.runtimeCapabilities.version).toMatch(/^\d+\.\d+\.\d+/);
        expect(manifest.runtimeCapabilities.bun15).toBe(true);
        expect(manifest.runtimeCapabilities.capabilities ?? manifest.runtimeCapabilities.tools).toBeDefined();
        expect(manifest.project.rootDir).toBe("./source");
    }, 60_000);
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "bun:test";

const REPO = path.resolve(import.meta.dir, "..");
const BIN = path.join(REPO, "source", "bin", "index.ts");
const roots: string[] = [];

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-docs-command-"));
    roots.push(directory);
    return directory;
}

function write(root: string, relative: string, content: string): void {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content, "utf-8");
}

function project(): string {
    const root = tempDir();
    write(
        root,
        "package.json",
        JSON.stringify({ name: "docs-command-fixture", private: true, type: "module" }, null, 2),
    );
    fs.mkdirSync(path.join(root, "node_modules"), { recursive: true });
    fs.symlinkSync(REPO, path.join(root, "node_modules", "raiton"), "dir");

    const core = path.join(REPO, "source", "core", "index.ts");
    const enums = path.join(REPO, "source", "framework", "enums", "index.ts");
    const types = path.join(REPO, "source", "types", "index.ts");
    write(
        root,
        "source/main.ts",
        `
import {Application} from ${JSON.stringify(core)};
import {RuntimeType} from ${JSON.stringify(enums)};
import type {ThreadInterface} from ${JSON.stringify(types)};

export default async (thread: ThreadInterface) => {
  return await thread.setup({
    application: new Application({}),
    runtime: RuntimeType.Bun,
  }).run();
};
`,
    );
    write(
        root,
        "raiton.config.ts",
        `export default {
  rootDir: "./source",
  version: "0.1.0",
};
`,
    );
    write(root, "docs/user-guide/getting-started.md", "# Getting started\n\nLocal guide marker.\n");
    return root;
}

function run(root: string, args: string[]) {
    const result = spawnSync(process.execPath, [BIN, ...args], {
        cwd: root,
        encoding: "utf-8",
        env: { ...process.env, NO_COLOR: "1" },
        timeout: 60_000,
    });
    return {
        status: result.status,
        stdout: result.stdout ?? "",
        stderr: result.stderr ?? "",
    };
}

afterAll(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("docs agents command", () => {
    it("writes agent files at the project root and references under docs/generated", () => {
        const root = project();
        write(root, "AGENTS.md", "# AGENTS.md\n\nCustom repository rule.\n");

        const result = run(root, ["docs", "agents", "--json"]);
        expect(result.status, result.stderr).toBe(0);
        const payload = JSON.parse(result.stdout);
        expect(payload.files).toContain("AGENTS.md");
        expect(payload.files).toContain("CLAUDE.md");
        expect(payload.files).toContain("llms.txt");
        expect(payload.files).toContain("llms-full.txt");
        expect(payload.files).toContain("docs/generated/manifest.json");
        expect(payload.stale).toEqual([]);

        for (const file of ["AGENTS.md", "CLAUDE.md", "llms.txt", "llms-full.txt"]) {
            expect(fs.existsSync(path.join(root, file))).toBe(true);
        }
        for (const file of ["manifest.json", "config-schema.json", "manifest-schema.json", "cli/commands.md"]) {
            expect(fs.existsSync(path.join(root, "docs/generated", file))).toBe(true);
        }
        expect(fs.existsSync(path.join(root, "docs/AGENTS.md"))).toBe(false);
        expect(fs.existsSync(path.join(root, "docs/CLAUDE.md"))).toBe(false);
        expect(fs.existsSync(path.join(root, "docs/llms.txt"))).toBe(false);

        const llms = fs.readFileSync(path.join(root, "llms.txt"), "utf-8");
        expect(llms).toContain("(docs/user-guide/getting-started.md)");
        const full = fs.readFileSync(path.join(root, "llms-full.txt"), "utf-8");
        expect(full).toContain("Local guide marker.");

        const agents = fs.readFileSync(path.join(root, "AGENTS.md"), "utf-8");
        expect(agents).toContain("Custom repository rule.");
        expect(agents).toContain("<!-- raiton:generated:start -->");
        expect(agents).toContain("<!-- raiton:generated:end -->");

        const checked = run(root, ["docs", "agents", "--check", "--json"]);
        expect(checked.status, checked.stderr).toBe(0);
        expect(JSON.parse(checked.stdout).stale).toEqual([]);
    }, 30_000);

    it("fails --check with exit code 4 when generated files are stale", () => {
        const root = project();
        expect(run(root, ["docs", "agents", "--json"]).status).toBe(0);

        fs.appendFileSync(path.join(root, "llms.txt"), "stale\n", "utf-8");

        const stale = run(root, ["docs", "agents", "--check", "--json"]);
        expect(stale.status).toBe(4);
        expect(JSON.parse(stale.stdout).stale).toContain("llms.txt");
    }, 30_000);
});

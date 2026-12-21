import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "bun:test";

const REPO = path.resolve(import.meta.dir, "..");
const BIN = path.join(REPO, "source", "bin", "index.ts");
const roots: string[] = [];

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-pqc-cli-"));
    roots.push(directory);
    return directory;
}

function write(root: string, relative: string, content: string): void {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content, "utf-8");
}

function project(config: string): string {
    const root = tempDir();
    write(root, "package.json", JSON.stringify({ name: "pqc-cli-fixture", private: true, type: "module" }, null, 2));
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
    write(root, "raiton.config.ts", config);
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

const ENABLED = `export default {
  rootDir: "./source",
  version: "0.1.0",
  pqc: {
    enabled: true,
    provider: "auto",
    defaultScheme: "hybrid-x25519-ml-kem-768",
    defaultSignature: "ml-dsa-65",
    defaultKeyId: "app-pqc",
  },
};
`;

const DISABLED = `export default {
  rootDir: "./source",
  version: "0.1.0",
};
`;

describe("pqc CLI", () => {
    it("emits one valid JSON document for doctor, keys and algorithms", () => {
        const root = project(ENABLED);

        const doctor = run(root, ["pqc", "doctor", "--json"]);
        expect(doctor.status, doctor.stderr).toBe(0);
        const doctorPayload = JSON.parse(doctor.stdout);
        expect(doctorPayload.schemaVersion).toBe("1.0.0");
        expect(doctorPayload.enabled).toBe(true);
        expect(doctorPayload.health.provider).toBe("noble");
        expect(doctorPayload.diagnostics.length).toBeGreaterThan(0);

        const keys = run(root, ["pqc", "keys", "--json"]);
        expect(keys.status, keys.stderr).toBe(0);
        const keysPayload = JSON.parse(keys.stdout);
        expect(keysPayload.schemaVersion).toBe("1.0.0");
        expect(Array.isArray(keysPayload.keys)).toBe(true);

        const algorithms = run(root, ["pqc", "algorithms", "--json"]);
        expect(algorithms.status, algorithms.stderr).toBe(0);
        const algorithmsPayload = JSON.parse(algorithms.stdout);
        expect(algorithmsPayload.schemes).toContain("hybrid-x25519-ml-kem-768");
        expect(algorithmsPayload.algorithms.find((item: any) => item.id === "ml-dsa-65").available).toBe(true);
    });

    it("distinguishes a disabled module from a failing one", () => {
        const root = project(DISABLED);
        const doctor = run(root, ["pqc", "doctor", "--json"]);
        expect(doctor.status).toBe(0);
        const payload = JSON.parse(doctor.stdout);
        expect(payload.enabled).toBe(false);
        expect(payload.operational).toBe(false);
        expect(payload.diagnostics[0].code).toBe("PQC_DISABLED");

        const algorithms = run(root, ["pqc", "algorithms", "--json"]);
        expect(algorithms.status).toBe(0);
        expect(JSON.parse(algorithms.stdout)).toEqual({
            schemaVersion: "1.0.0",
            enabled: false,
            schemes: [],
            algorithms: [],
        });
    });

    it("rejects an unknown algorithm before serving with a stable error", () => {
        const root = project(`export default {
  rootDir: "./source",
  version: "0.1.0",
  pqc: {enabled: true, defaultScheme: "rsa-2048"},
};
`);
        const result = run(root, ["pqc", "doctor", "--json"]);
        expect(result.status).not.toBe(0);
        const payload = JSON.parse(result.stdout);
        expect(payload.error).toBe(true);
        expect(payload.code).toBe("INTROSPECTION_FAILED");
    });

    it("never prints secret keywords in machine-readable output", () => {
        const root = project(ENABLED);
        for (const command of ["doctor", "keys", "algorithms"]) {
            const result = run(root, ["pqc", command, "--json"]);
            expect(result.status, result.stderr).toBe(0);
            expect(result.stdout).not.toMatch(/secret[_-]?key|private[_-]?key|sharedSecret|"dek"/i);
        }
    });
});

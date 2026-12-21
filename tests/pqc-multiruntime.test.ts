import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "bun:test";
import { build } from "esbuild";

const ROOT = path.resolve(import.meta.dir, "..");
const temporary: string[] = [];

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-pqc-runtime-"));
    temporary.push(directory);
    return directory;
}

afterAll(() => {
    for (const directory of temporary.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

function smokeSource(): string {
    const runtime = path.join(ROOT, "source", "core", "pqc", "runtime.ts");
    const vault = path.join(ROOT, "source", "core", "vault", "vault.ts");
    const provider = path.join(ROOT, "source", "core", "vault", "local-provider.ts");
    return `
import {PqcRuntime} from ${JSON.stringify(runtime)};
import {Vault} from ${JSON.stringify(vault)};
import {LocalKeyProvider} from ${JSON.stringify(provider)};

const runtime = typeof (globalThis as any).Bun !== "undefined"
  ? "bun"
  : typeof (globalThis as any).Deno !== "undefined"
    ? "deno"
    : "node";

const key = "${"r".repeat(32)}";
const vault = new Vault({provider: new LocalKeyProvider({masterKey: key, keyPrefix: "runtime"})});
const pqc = await PqcRuntime.create({enabled: true, defaultKeyId: "runtime", maxPayloadBytes: 1024}, {vault});
const envelope = await pqc.encrypt("runtime payload", {aad: "tenant:1"});
const plaintext = await pqc.decryptText(envelope, {aad: "tenant:1"});
const signature = await pqc.sign("runtime payload");
const verified = await pqc.verify("runtime payload", signature);
let aadCode = "";
try { await pqc.decryptText(envelope, {aad: "tenant:2"}); } catch (error: any) { aadCode = String(error?.code ?? ""); }
const pure = await pqc.encrypt("pure", {scheme: "ml-kem-768"});
const purePlaintext = await pqc.decryptText(pure);
await pqc.close();
process.stdout.write("RESULT:" + JSON.stringify({runtime, plaintext, verified, aadCode, purePlaintext, scheme: envelope.scheme}) + "\\n");
`;
}

async function bundle(): Promise<string> {
    const directory = tempDir();
    const entry = path.join(directory, "smoke.ts");
    const outfile = path.join(directory, "smoke.mjs");
    fs.writeFileSync(entry, smokeSource(), "utf-8");
    await build({
        entryPoints: [entry],
        bundle: true,
        platform: "node",
        format: "esm",
        target: "node20",
        outfile,
        absWorkingDir: ROOT,
        logLevel: "silent",
        nodePaths: [path.join(ROOT, "node_modules")],
        tsconfigRaw: {
            compilerOptions: {
                target: "ES2022",
                module: "ESNext",
            },
        },
    });
    return outfile;
}

function available(runtime: "bun" | "node" | "deno"): boolean {
    if (runtime === "bun") return true;
    const result = spawnSync(runtime, ["--version"], { encoding: "utf8", timeout: 10_000 });
    return result.status === 0;
}

function run(runtime: "bun" | "node" | "deno", file: string) {
    const command = runtime === "deno" ? "deno" : runtime === "node" ? "node" : process.execPath;
    const args = runtime === "deno" ? ["run", "--allow-all", file] : [file];
    const result = spawnSync(command, args, { encoding: "utf8", timeout: 60_000 });
    const lines = (result.stdout ?? "").trim().split(/\r?\n/).filter(Boolean);
    const line =
        lines.findLast?.((value) => value.startsWith("RESULT:")) ??
        [...lines].reverse().find((value) => value.startsWith("RESULT:"));
    return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        result: line ? JSON.parse(line.slice("RESULT:".length)) : undefined,
    };
}

describe("PQC runtime parity", () => {
    it("runs hybrid encryption, signatures and pure ML-KEM on Bun, Node.js and Deno", async () => {
        const file = await bundle();
        for (const runtime of ["bun", "node", "deno"] as const) {
            if (!available(runtime)) continue;
            const output = run(runtime, file);
            expect(output.status, `${runtime}: ${output.stderr || output.stdout}`).toBe(0);
            expect(output.result, `${runtime}: ${output.stderr || output.stdout}`).toBeDefined();
            expect(output.result.runtime).toBe(runtime);
            expect(output.result.plaintext).toBe("runtime payload");
            expect(output.result.verified).toBe(true);
            expect(output.result.aadCode).toBe("PQC_AAD_MISMATCH");
            expect(output.result.purePlaintext).toBe("pure");
            expect(output.result.scheme).toBe("hybrid-x25519-ml-kem-768");
        }
    }, 120_000);
});

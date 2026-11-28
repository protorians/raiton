import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {afterAll, describe, expect, it} from "bun:test";
import {build} from "esbuild";

const ROOT = path.resolve(import.meta.dir, "..");
const temporary: string[] = [];

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-runtime-"));
    temporary.push(directory);
    return directory;
}

afterAll(() => {
    for (const directory of temporary.splice(0)) fs.rmSync(directory, {recursive: true, force: true});
});

function smokeSource(): string {
    const contracts = path.join(ROOT, "source", "contracts", "event.ts");
    const typebox = path.join(ROOT, "source", "contracts", "typebox.ts");
    const decorators = path.join(ROOT, "source", "framework", "decorators", "event.decorator.ts");
    const testing = path.join(ROOT, "source", "framework", "events", "testing.ts");
    const types = path.join(ROOT, "source", "types", "events.ts");

    return `
import "reflect-metadata";
import {defineEvent} from ${JSON.stringify(contracts)};
import {t} from ${JSON.stringify(typebox)};
import {EventSubscriber, OnEvent} from ${JSON.stringify(decorators)};
import {createEventHarness} from ${JSON.stringify(testing)};
import type {EventContextInterface} from ${JSON.stringify(types)};

const Created = defineEvent({
  name: "parity.user.created",
  version: 1,
  payload: t.object({userId: t.string(), email: t.string().email()}),
});
const Derived = defineEvent({
  name: "parity.user.notified",
  version: 1,
  payload: t.object({userId: t.string()}),
});

let parentId = "";
const derived: Array<{correlationId?: string; causationId?: string}> = [];

@EventSubscriber({name: "parity-events", retry: {attempts: 1, baseDelayMs: 0, jitter: false}})
class ParitySubscriber {
  @OnEvent(Created)
  async created(ctx: EventContextInterface<{userId: string; email: string}>) {
    parentId = ctx.id;
    await ctx.publish(Derived, {userId: ctx.payload.userId});
  }

  @OnEvent(Derived)
  notified(ctx: EventContextInterface<{userId: string}>) {
    derived.push({correlationId: ctx.envelope.correlationId, causationId: ctx.envelope.causationId});
  }
}

const runtime = typeof (globalThis as any).Bun !== "undefined"
  ? "bun"
  : typeof (globalThis as any).Deno !== "undefined"
    ? "deno"
    : "node";

const harness = createEventHarness({subscribers: [ParitySubscriber]});
await harness.publish(Created, {userId: "u1", email: "a@b.com"}, {correlationId: "req-parity"});
await harness.drain();
let invalidCode = "";
try {
  await harness.publish(Created, {userId: "u1", email: "not-an-email"});
} catch (error: any) {
  invalidCode = String(error?.code ?? "");
}
const result = {
  runtime,
  handled: harness.handled("parity.user.created").length,
  derived,
  parentId,
  invalidCode,
  dlq: harness.dlq().length,
};
const stopStarted = Date.now();
await harness.stop();
(result as any).stopMs = Date.now() - stopStarted;
const handles = (process as any)._getActiveHandles?.() ?? [];
(result as any).handles = handles.map((handle: any) => handle?.constructor?.name ?? typeof handle);
(result as any).requests = ((process as any)._getActiveRequests?.() ?? []).map((request: any) => request?.constructor?.name);
(result as any).resources = (process as any).getActiveResourcesInfo?.();
process.stdout.write("RESULT:" + JSON.stringify(result) + "\\n");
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
                experimentalDecorators: true,
                emitDecoratorMetadata: false,
                target: "ES2022",
                module: "ESNext",
            },
        },
    });
    return outfile;
}

function available(runtime: "bun" | "node" | "deno"): boolean {
    if (runtime === "bun") return true;
    const result = spawnSync(runtime, ["--version"], {encoding: "utf8", timeout: 10_000});
    return result.status === 0;
}

function run(runtime: "bun" | "node" | "deno", file: string) {
    const command = runtime === "deno"
        ? "deno"
        : runtime === "node"
            ? "node"
            : process.execPath;
    const args = runtime === "deno"
        ? ["run", "--allow-all", file]
        : [file];
    const result = spawnSync(command, args, {encoding: "utf8", timeout: 30_000});
    const lines = (result.stdout ?? "").trim().split(/\r?\n/).filter(Boolean);
    const line = lines.findLast?.(value => value.startsWith("RESULT:")) ?? [...lines].reverse().find(value => value.startsWith("RESULT:"));
    return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        result: line ? JSON.parse(line.slice("RESULT:".length)) : undefined,
    };
}

describe("event runtime parity", () => {
    it("runs the same smoke scenario on Bun, Node.js and Deno", async () => {
        const file = await bundle();
        for (const runtime of ["bun", "node", "deno"] as const) {
            if (!available(runtime)) continue;
            const output = run(runtime, file);
            expect(output.status, `${runtime}: ${output.stderr || output.stdout}`).toBe(0);
            expect(output.result, `${runtime}: ${output.stderr || output.stdout}`).toBeDefined();
            expect(output.result.runtime).toBe(runtime);
            expect(output.result.handled).toBe(1);
            expect(output.result.dlq).toBe(0);
            expect(output.result.invalidCode).toBe("EVENT_PAYLOAD_INVALID");
            expect(output.result.derived).toHaveLength(1);
            expect(output.result.derived[0].correlationId).toBe("req-parity");
            expect(output.result.derived[0].causationId).toBe(output.result.parentId);
        }
    }, 90_000);
});

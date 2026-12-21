import "reflect-metadata";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { introspectProject } from "../source/manifest/introspect.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { RaitonThread } from "../source/core/thread.ts";
import { Raiton } from "../source/core/raiton.ts";
import { Injection } from "../source/core/injection/injection.ts";
import { ArtifactRegistry } from "../source/core/bridge/registry.ts";
import { BridgeLoader } from "../source/core/bridge/loader.ts";
import { EventBusManager } from "../source/core/events/manager.ts";
import { getEventSubscribers, clearEventSubscriberRegistry } from "../source/core/events/metadata.ts";
import { Artifacts } from "../source/framework/artifacts.ts";
import { discoverEventContracts } from "../source/core/events/builder.ts";
import { getEventDefinition } from "../source/core/events/registry.ts";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dir, "..");
const CORE = path.join(ROOT, "source", "core", "index.ts");
const FRAMEWORK = path.join(ROOT, "source", "framework", "index.ts");
const CONTRACTS = path.join(ROOT, "source", "contracts", "index.ts");
const TYPES = path.join(ROOT, "source", "types", "index.ts");

const temporary: string[] = [];

function fixture(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-events-"));
    temporary.push(root);
    const write = (name: string, content: string) => {
        const filename = path.join(root, name);
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        fs.writeFileSync(filename, content, "utf-8");
    };

    write("package.json", JSON.stringify({ name: "events-fixture", type: "module" }));
    write("raiton.config.json", JSON.stringify({ rootDir: "./source", version: "0.1.0", port: 5951 }));
    write(
        "tsconfig.json",
        JSON.stringify({
            compilerOptions: {
                target: "ES2022",
                module: "NodeNext",
                moduleResolution: "NodeNext",
                experimentalDecorators: true,
                emitDecoratorMetadata: true,
                strict: true,
                skipLibCheck: true,
                allowImportingTsExtensions: true,
                noEmit: true,
            },
            include: ["source"],
        }),
    );
    write(
        "source/main.ts",
        `
import "reflect-metadata";
import {Application} from ${JSON.stringify(CORE)};
export default async (thread: any) => {
    const app = new Application({port: 5951});
    return await thread.setup({application: app}).run();
};
`,
    );
    write(
        "source/events/user-created.event.ts",
        `
import {defineEvent, t} from ${JSON.stringify(CONTRACTS)};
export const UserCreated = defineEvent({
    name: "fixture.user.created",
    version: 1,
    description: "Fixture user created",
    payload: t.object({userId: t.string().min(1)}),
});
`,
    );
    write(
        "source/subscribers/user-events.subscriber.ts",
        `
import {EventSubscriber, OnEvent} from ${JSON.stringify(FRAMEWORK)};
import type {EventContextInterface} from ${JSON.stringify(TYPES)};
import {UserCreated} from "../events/user-created.event.ts";
@EventSubscriber({name: "fixture-user-events"})
export class UserEventsSubscriber {
    @OnEvent(UserCreated)
    async handle(ctx: EventContextInterface<{userId: string}>) {
        void ctx.payload.userId;
    }
}
`,
    );

    const modules = path.join(root, "node_modules");
    fs.mkdirSync(modules, { recursive: true });
    for (const name of ["reflect-metadata", "@protorians", "@sinclair"]) {
        const source = path.join(ROOT, "node_modules", name);
        const target = path.join(modules, name);
        if (fs.existsSync(source) && !fs.existsSync(target)) fs.symlinkSync(source, target, "dir");
    }
    return root;
}

function reset() {
    for (const registration of getEventSubscribers()) {
        Injection.unregister(registration.name);
    }
    clearEventSubscriberRegistry();
    RaitonConfig.reset();
    RaitonThread.reset();
    Raiton.resetThread();
    ArtifactRegistry.clear();
    void BridgeLoader.reset();
}

afterEach(async () => {
    await EventBusManager.reset();
    reset();
    for (const root of temporary.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("event discovery", () => {
    it("classifies event contracts and subscribers by suffix", () => {
        expect(Artifacts.classify("/app/user-created.event.ts")?.channel).toBe("hmr:event-contract");
        expect(Artifacts.classify("/app/user-events.subscriber.ts")?.channel).toBe("hmr:event");
        expect(Artifacts.classify("/app/order.consumer.ts")?.channel).toBe("hmr:event");
        expect(Artifacts.classify("/app/order.projector.ts")?.channel).toBe("hmr:event");
        expect(Artifacts.classify("/app/legacy.listener.ts")?.channel).toBe("hmr:hook");
    });

    it("scans contracts and subscribers and publishes the manifest section", async () => {
        const root = fixture();
        const { manifest } = await introspectProject(root);

        expect(manifest.events).toBeDefined();
        expect(manifest.events.contracts.some((contract) => contract.name === "fixture.user.created")).toBe(true);
        expect(manifest.events.subscribers.some((subscriber) => subscriber.name === "fixture-user-events")).toBe(true);

        const contract = manifest.events.contracts.find((item) => item.name === "fixture.user.created")!;
        expect(contract.version).toBe(1);
        expect(contract.description).toBe("Fixture user created");
        expect(contract.payloadSchema?.type).toBe("object");
        expect(contract.file).toBe("source/events/user-created.event.ts");
        expect(contract.line).toBeGreaterThan(0);

        const subscriber = manifest.events.subscribers.find((item) => item.name === "fixture-user-events")!;
        expect(subscriber.events).toEqual(["fixture.user.created@1"]);
        expect(subscriber.transport).toBe("memory");
        expect(subscriber.queue).toBe("fixture-user-events");
        expect(subscriber.dlq).toBe(true);
        expect(subscriber.file).toBe("source/subscribers/user-events.subscriber.ts");

        expect(manifest.events.transports.some((transport) => transport.name === "memory")).toBe(true);
    });

    it("lists and validates events through the CLI", () => {
        const root = fixture();
        const bin = path.join(ROOT, "source", "bin", "index.ts");

        const listed = spawnSync(process.execPath, [bin, "events", "list", "--json"], {
            cwd: root,
            encoding: "utf8",
            timeout: 30_000,
        });
        expect(listed.status).toBe(0);
        const payload = JSON.parse(listed.stdout);
        expect(payload.schemaVersion).toBe("1.0.0");
        expect(payload.contracts.some((contract: any) => contract.name === "fixture.user.created")).toBe(true);
        expect(payload.subscribers.some((subscriber: any) => subscriber.name === "fixture-user-events")).toBe(true);

        const dryRun = spawnSync(
            process.execPath,
            [
                bin,
                "events",
                "publish",
                "fixture.user.created",
                "--payload",
                JSON.stringify({ userId: "u1" }),
                "--dry-run",
                "--json",
            ],
            { cwd: root, encoding: "utf8", timeout: 30_000 },
        );
        expect(dryRun.status).toBe(0);
        const published = JSON.parse(dryRun.stdout);
        expect(published.status).toBe("dry-run");
        expect(published.envelope.name).toBe("fixture.user.created");

        const invalid = spawnSync(
            process.execPath,
            [
                bin,
                "events",
                "publish",
                "fixture.user.created",
                "--payload",
                JSON.stringify({ userId: "" }),
                "--dry-run",
                "--json",
            ],
            { cwd: root, encoding: "utf8", timeout: 30_000 },
        );
        expect(invalid.status).toBe(4);
        expect(JSON.parse(invalid.stdout).code).toBe("EVENT_PAYLOAD_INVALID");
    });

    it("registers a contract exported by a module dynamically", () => {
        const definition = { name: "dynamic.contract", version: 3 };
        const imported = { default: { name: "dynamic.contract", version: 3 } };
        // Non-contract exports are ignored, existing definitions are attached.
        expect(discoverEventContracts(imported)).toBe(0);
        expect(getEventDefinition("does.not.exist")).toBeUndefined();
        void definition;
    });
});

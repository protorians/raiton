import "reflect-metadata";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { introspectProject } from "../source/manifest/introspect.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { RaitonThread } from "../source/core/thread.ts";
import { Raiton } from "../source/core/raiton.ts";
import { ArtifactRegistry } from "../source/core/bridge/registry.ts";
import { BridgeLoader } from "../source/core/bridge/loader.ts";
import { Injection } from "../source/core/injection/injection.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const CORE = path.join(ROOT, "source", "core", "index.ts");
const FRAMEWORK = path.join(ROOT, "source", "framework", "index.ts");

const temporary: string[] = [];

function fixture(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-hooks-"));
    temporary.push(root);
    const write = (name: string, content: string) => {
        const filename = path.join(root, name);
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        fs.writeFileSync(filename, content, "utf-8");
    };

    write("raiton.config.json", JSON.stringify({ rootDir: "./source", version: "0.1.0", port: 5894 }));
    write("package.json", JSON.stringify({ name: "hooks-fixture", dependencies: { raiton: "*" } }));
    write(
        "source/main.ts",
        `
import "reflect-metadata";
import {Application} from ${JSON.stringify(CORE)};
export default async (thread: any) => {
    const app = new Application({port: 5894});
    return await thread.setup({application: app}).run();
};
`,
    );
    write(
        "source/audit.service.ts",
        `
import {Hookable, Injectable} from ${JSON.stringify(FRAMEWORK)};
@Injectable()
@Hookable()
export class AuditService {
    record() { return "recorded"; }
}
`,
    );
    write(
        "source/audit.observer.ts",
        `
import {HookFor, Before} from ${JSON.stringify(FRAMEWORK)};
import {AuditService} from "./audit.service.ts";
@HookFor(AuditService)
export class AuditServiceHook {
    @Before("record")
    before() {}
}
`,
    );
    write(
        "source/artifacts.bridge.ts",
        `
import {defineArtifactBridge} from ${JSON.stringify(CORE)};
import {AuditServiceHook} from "./audit.observer.ts";
export default defineArtifactBridge({
    artifacts: [
        {artifactHook: AuditServiceHook},
        {hook: "onError", handler: () => {}, name: "bridge-on-error", priority: 5},
    ],
});
`,
    );

    const modules = path.join(root, "node_modules");
    fs.mkdirSync(modules, { recursive: true });
    const reflect = path.join(ROOT, "node_modules", "reflect-metadata");
    const target = path.join(modules, "reflect-metadata");
    if (fs.existsSync(reflect) && !fs.existsSync(target)) {
        fs.symlinkSync(reflect, target, "dir");
    }
    return root;
}

afterEach(() => {
    for (const record of ArtifactRegistry.records()) {
        const definition = Injection.definition(record.name);
        if (record.construct && definition?.construct === record.construct) {
            Injection.unregister(record.name);
        }
    }
    Injection.unregister("AuditService");
    Injection.unregister("AuditServiceHook");
    RaitonConfig.reset();
    RaitonThread.reset();
    Raiton.resetThread();
    ArtifactRegistry.clear();
    void BridgeLoader.reset();
    for (const root of temporary.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("artifact hooks discovery and bridge", () => {
    it("mounts an {artifactHook} descriptor and exposes it in the manifest", async () => {
        const root = fixture();
        const { manifest, application } = await introspectProject(root);

        const hooks = manifest.hooks!;
        expect(hooks.capabilities.lifecycle).toContain("onError");
        expect(hooks.capabilities.artifactPhases).toContain("around");
        expect(hooks.lifecycle.some((entry) => entry.phase === "onError" && entry.priority === 5)).toBe(true);
        expect(
            hooks.artifacts.some(
                (entry) =>
                    entry.hook === "AuditServiceHook" &&
                    entry.target === "AuditService" &&
                    entry.method === "record" &&
                    entry.phase === "before",
            ),
        ).toBe(true);
        expect((application as any).artifactHooks.diagnosticsList()).toEqual([]);
    });
});

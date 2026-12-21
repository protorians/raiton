import "reflect-metadata";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "bun:test";
import { Artifacts } from "../source/framework/artifacts.ts";
import { Plugin } from "../source/framework/decorators/plugin.decorator.ts";
import { Injectable } from "../source/framework/decorators/injection.decorator.ts";
import { classifyConstruct } from "../source/core/bridge/classifier.ts";
import { resolvePlugin } from "../source/core/plugins/metadata.ts";
import { Application } from "../source/core/application.ts";
import { Injection } from "../source/core/injection/injection.ts";
import { ArtifactRegistry } from "../source/core/bridge/registry.ts";
import { BridgeLoader } from "../source/core/bridge/loader.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { RaitonThread } from "../source/core/thread.ts";
import { Raiton } from "../source/core/raiton.ts";
import { introspectProject } from "../source/manifest/introspect.ts";

const ROOT = path.resolve(import.meta.dir, "..");
const FRAMEWORK = path.join(ROOT, "source", "framework", "index.ts");
const CORE = path.join(ROOT, "source", "core", "index.ts");

const temporary: string[] = [];
const registered: string[] = [];

function fixture(files: Record<string, string>): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-plugin-"));
    temporary.push(root);

    for (const [name, content] of Object.entries(files)) {
        const filename = path.join(root, name);
        fs.mkdirSync(path.dirname(filename), { recursive: true });
        fs.writeFileSync(filename, content, "utf-8");
    }

    const modules = path.join(root, "node_modules");
    fs.mkdirSync(modules, { recursive: true });
    for (const name of ["reflect-metadata"]) {
        const source = path.join(ROOT, "node_modules", name);
        const target = path.join(modules, name);
        if (fs.existsSync(source) && !fs.existsSync(target)) {
            fs.symlinkSync(source, target, "dir");
        }
    }

    return root;
}

function reset() {
    for (const name of registered.splice(0)) Injection.unregister(name);
    for (const record of ArtifactRegistry.records()) {
        const definition = Injection.definition(record.name);
        if (record.construct && definition?.construct === record.construct) {
            Injection.unregister(record.name);
        }
    }
    RaitonConfig.reset();
    RaitonThread.reset();
    Raiton.resetThread();
    ArtifactRegistry.clear();
    void BridgeLoader.reset();
}

afterEach(() => {
    reset();
    for (const root of temporary.splice(0)) {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

describe("plugins par décorateur", () => {
    it("classe les fichiers *.plugin.ts sur le canal dédié", () => {
        expect(Artifacts.classify("/project/source/plugins/audit.plugin.ts")).toEqual({
            channel: "hmr:plugin",
            artifactType: "plugin",
        });
    });

    it("expose un constructeur @Plugin comme plugin consommable", () => {
        @Plugin({ name: "unit-decorated-plugin" })
        class UnitDecoratedPlugin {
            setup() {
                (globalThis as any).__unitDecoratedPlugin = true;
            }
        }
        registered.push("unit-decorated-plugin");

        expect(classifyConstruct(UnitDecoratedPlugin)?.kind).toBe("plugin");

        const plugin = resolvePlugin(UnitDecoratedPlugin);
        expect(plugin?.name).toBe("unit-decorated-plugin");
        plugin?.setup({} as any);
        expect((globalThis as any).__unitDecoratedPlugin).toBe(true);
        delete (globalThis as any).__unitDecoratedPlugin;
    });

    it("enregistre une classe @Plugin passée directement à application.register", () => {
        @Plugin({ name: "unit-register-plugin" })
        class UnitRegisterPlugin {
            setup() {
                (globalThis as any).__unitRegisterPlugin = true;
            }
        }
        registered.push("unit-register-plugin");

        const application = new Application({ port: 0 });
        application.register(UnitRegisterPlugin);

        expect(application.plugins.map((plugin) => plugin.name)).toContain("unit-register-plugin");
        expect((globalThis as any).__unitRegisterPlugin).toBe(true);
        delete (globalThis as any).__unitRegisterPlugin;
    });

    it("découvre et monte un artifact *.plugin.ts par le scan", async () => {
        const root = fixture({
            "raiton.config.json": JSON.stringify({ rootDir: "./source", version: "0.1.0", port: 5898 }),
            "package.json": JSON.stringify({ name: "plugin-fixture" }),
            "source/main.ts": `
import "reflect-metadata";
import {Application} from ${JSON.stringify(CORE)};
export default async (thread: any) => thread.setup({application: new Application({port: 5898})}).run();
`,
            "source/services/greeter.service.ts": `
import {Injectable} from ${JSON.stringify(FRAMEWORK)};
@Injectable()
export class GreeterService {
    message = "scanned-plugin";
}
`,
            "source/plugins/audit.plugin.ts": `
import {Inject} from ${JSON.stringify(FRAMEWORK)};
import {Plugin} from ${JSON.stringify(FRAMEWORK)};
import {GreeterService} from "../services/greeter.service.ts";

@Plugin({name: "audit-plugin"})
export class AuditPlugin {
    constructor(@Inject(GreeterService) private readonly greeter: GreeterService) {}

    setup(scope: any) {
        (globalThis as any).__scannedPlugin = this.greeter.message;
        scope.addHook("onRequest", (context: any) => {
            context.state.auditPlugin = "loaded";
        });
    }
}
`,
            "source/controllers/audit.controller.ts": `
import {Controllable, Get} from ${JSON.stringify(FRAMEWORK)};
@Controllable("/audit")
export class AuditController {
    @Get("/")
    index(context: any) {
        return {
            plugin: context?.state?.auditPlugin ?? null,
        };
    }
}
`,
        });

        const { application, manifest } = await introspectProject(root);

        expect((globalThis as any).__scannedPlugin).toBe("scanned-plugin");
        expect(application.plugins.map((plugin) => plugin.name)).toContain("audit-plugin");

        const artifact = ArtifactRegistry.records().find(
            (record) => record.kind === "plugin" && record.name === "audit-plugin",
        );
        expect(artifact?.origin).toBe("scan");
        expect(artifact?.file?.endsWith("audit.plugin.ts")).toBe(true);

        const route = manifest.routes.find((item) => item.path === "/audit/");
        expect(route?.origin).toBe("scan");

        delete (globalThis as any).__scannedPlugin;
    });

    it("monte une classe @Plugin déclarée dans le bridge", async () => {
        const root = fixture({
            "raiton.config.json": JSON.stringify({ rootDir: "./source", version: "0.1.0", port: 5897 }),
            "package.json": JSON.stringify({ name: "plugin-bridge-fixture" }),
            "source/main.ts": `
import "reflect-metadata";
import {Application} from ${JSON.stringify(CORE)};
export default async (thread: any) => thread.setup({application: new Application({port: 5897})}).run();
`,
            "source/plugins/bridge.plugin.ts": `
import {Plugin} from ${JSON.stringify(FRAMEWORK)};
@Plugin({name: "bridge-decorated-plugin"})
export class BridgeDecoratedPlugin {
    setup() {
        (globalThis as any).__bridgeDecoratedPlugin = true;
    }
}
`,
            "source/artifacts.bridge.ts": `
import {defineArtifactBridge} from ${JSON.stringify(CORE)};
import {BridgeDecoratedPlugin} from "./plugins/bridge.plugin.ts";
export default defineArtifactBridge({
    artifacts: [BridgeDecoratedPlugin],
});
`,
        });

        const { application } = await introspectProject(root);

        expect((globalThis as any).__bridgeDecoratedPlugin).toBe(true);
        expect(application.plugins.map((plugin) => plugin.name)).toContain("bridge-decorated-plugin");

        const artifact = ArtifactRegistry.records().find(
            (record) => record.kind === "plugin" && record.name === "bridge-decorated-plugin",
        );
        expect(artifact?.origin).toBe("bridge");
        expect(artifact?.file?.endsWith("bridge.plugin.ts")).toBe(true);

        delete (globalThis as any).__bridgeDecoratedPlugin;
    });

    it("accepte un descripteur {plugin} avec une classe décorée", async () => {
        const root = fixture({
            "raiton.config.json": JSON.stringify({ rootDir: "./source", version: "0.1.0", port: 5896 }),
            "package.json": JSON.stringify({ name: "plugin-descriptor-fixture" }),
            "source/main.ts": `
import "reflect-metadata";
import {Application} from ${JSON.stringify(CORE)};
export default async (thread: any) => thread.setup({application: new Application({port: 5896})}).run();
`,
            "source/extensions/plugin.ts": `
import {Plugin} from ${JSON.stringify(FRAMEWORK)};
@Plugin({name: "descriptor-decorated-plugin"})
export class DescriptorDecoratedPlugin {
    setup() {
        (globalThis as any).__descriptorDecoratedPlugin = true;
    }
}
`,
            "source/artifacts.bridge.ts": `
import {defineArtifactBridge} from ${JSON.stringify(CORE)};
import {DescriptorDecoratedPlugin} from "./extensions/plugin.ts";
export default defineArtifactBridge({
    artifacts: [{plugin: DescriptorDecoratedPlugin}],
});
`,
        });

        const { application } = await introspectProject(root);

        expect((globalThis as any).__descriptorDecoratedPlugin).toBe(true);
        expect(application.plugins.map((plugin) => plugin.name)).toContain("descriptor-decorated-plugin");

        delete (globalThis as any).__descriptorDecoratedPlugin;
    });
});

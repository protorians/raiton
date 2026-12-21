import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import path from "node:path";
import { introspectProject } from "../source/manifest/introspect.ts";
import { ModuleManager } from "../source/core/modules/manager.ts";
import { AgentRegistry } from "../source/core/agents/store.ts";
import { KitRegistry } from "../source/core/kits/registry.ts";
import { RaitonThread } from "../source/core/thread.ts";
import { Raiton } from "../source/core/raiton.ts";
import { RaitonConfig } from "../source/core/config/config.ts";

const fixture = path.join(import.meta.dir, "fixtures/platform-project");

afterEach(() => {
    ModuleManager.reset();
    AgentRegistry.clear();
    KitRegistry.clear();
    RaitonThread.reset();
    Raiton.resetThread();
    RaitonConfig.reset();
});

describe("platform project discovery", () => {
    it("discovers, installs and manifests modules and agents", async () => {
        const { manifest } = await introspectProject(fixture);

        const module = ModuleManager.current.get("notify");
        expect(module?.status).toBe("installed");
        expect(module?.capabilities).toEqual(["email"]);
        expect(ModuleManager.current.locator.get("notify:ready")).toBe(true);

        const agent = AgentRegistry.get("support");
        expect(agent).toBeDefined();
        expect(agent!.tools?.map((tool) => (typeof tool === "string" ? tool : tool.name))).toEqual(["ping"]);

        const kit = KitRegistry.get("commerce");
        expect(kit).toBeDefined();
        expect(kit!.compliance).toEqual(["PCI-DSS"]);

        expect(manifest.modules?.find((entry) => entry.name === "notify")?.capabilities).toEqual(["email"]);
        expect(manifest.agents?.find((entry) => entry.name === "support")?.tools).toEqual(["ping"]);
        expect(manifest.kits?.find((entry) => entry.name === "commerce")?.resources).toBe(2);
    });
});

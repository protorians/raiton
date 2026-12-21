import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { defineKit } from "../source/framework/kits/define.ts";
import { scaffoldKit } from "../source/framework/kits/scaffold.ts";
import { installKit } from "../source/core/kits/manager.ts";
import { KitRegistry } from "../source/core/kits/registry.ts";

afterEach(() => KitRegistry.clear());

describe("domain kits", () => {
    it("defines a kit and installs its capabilities", async () => {
        const kit = defineKit({
            name: "commerce",
            requires: ["auth", "payments"],
            capabilities: [
                { name: "catalog", default: true },
                { name: "checkout", requires: ["catalog"], default: true },
                { name: "subscriptions", default: false },
            ],
            resources: [{ name: "Order", kind: "entity" }],
            compliance: ["PCI-DSS"],
            setup: (context) => {
                context.services.set("commerce:orders", { ready: true });
            },
        });

        const services = new Map<string, unknown>();
        const state = await installKit(kit, { services });
        expect(state.status).toBe("installed");
        expect(state.capabilities.sort()).toEqual(["catalog", "checkout"]);
        expect(services.get("commerce:orders")).toEqual({ ready: true });
    });

    it("scaffolds editable kit files", () => {
        const kit = defineKit({
            name: "healthcare",
            capabilities: [{ name: "patients", default: true }],
            compliance: ["HIPAA"],
        });
        const scaffold = scaffoldKit(kit);
        expect(scaffold.kit).toBe("healthcare");
        expect(scaffold.files.map((file) => file.path)).toContain("source/healthcare/healthcare.kit.ts");
        expect(scaffold.files[0].content).toContain("defineKit");
        expect(scaffold.files[0].content).toContain("HIPAA");
    });

    it("keeps a registry of kits", () => {
        const kit = defineKit({ name: "booking" });
        KitRegistry.register(kit);
        expect(KitRegistry.get("booking")).toBe(kit);
        expect(KitRegistry.list().map((entry) => entry.name)).toEqual(["booking"]);
    });
});

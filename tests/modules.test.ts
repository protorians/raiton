import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { createModuleHarness, defineModule, Module } from "../source/framework/modules/index.ts";
import { ModuleRegistry } from "../source/core/modules/registry.ts";
import { ModuleManager } from "../source/core/modules/manager.ts";
import { resolveCapabilities, resolveModuleOrder } from "../source/core/modules/capabilities.ts";
import { ModuleError } from "../source/core/modules/errors.ts";
import { Artifacts } from "../source/framework/artifacts.ts";

afterEach(() => {
    ModuleRegistry.clear();
    ModuleManager.reset();
});

describe("module kernel", () => {
    it("resolves default, selected and dependent capabilities", () => {
        const definition = defineModule({
            name: "identity",
            capabilities: [
                { name: "identity", default: true },
                { name: "organizations", requires: ["identity"] },
                { name: "federation", default: false },
            ],
        });

        expect([...resolveCapabilities(definition)]).toEqual(["identity"]);
        expect([...resolveCapabilities(definition, { capabilities: ["organizations"] })].sort()).toEqual([
            "identity",
            "organizations",
        ]);
        expect(
            [...resolveCapabilities(definition, { capabilities: { identity: true, federation: true } })].sort(),
        ).toEqual(["federation", "identity"]);
        expect(() =>
            resolveCapabilities(definition, { capabilities: { organizations: true, identity: false } }),
        ).toThrow(ModuleError);
    });

    it("orders module dependencies before dependants", () => {
        const a = defineModule({ name: "a" });
        const b = defineModule({ name: "b", requires: ["a"] });
        expect(resolveModuleOrder([b, a]).map((module) => module.name)).toEqual(["a", "b"]);
        expect(() => resolveModuleOrder([b])).toThrow(ModuleError);
    });

    it("installs, exposes services, checks health and stops modules", async () => {
        const events: string[] = [];
        const definition = defineModule({
            name: "notifications",
            provides: ["notifications:service"],
            capabilities: [{ name: "email", default: true }],
            adapter: {
                name: "memory",
                create: () => ({
                    name: "memory",
                    health: () => ({ status: "ok" as const, message: "ready" }),
                    close: () => {
                        events.push("close");
                    },
                }),
            },
            setup: () => {
                events.push("setup");
            },
            teardown: () => {
                events.push("teardown");
            },
        });

        const harness = createModuleHarness();
        const result = await harness.install(definition);
        expect(result).toMatchObject({ name: "notifications", installed: true, capabilities: ["email"] });
        expect(events).toEqual(["setup"]);
        expect(harness.services.get("notifications:service")).toBeDefined();
        expect(await harness.manager.health()).toEqual({
            notifications: { status: "ok", message: "ready" },
        });

        await harness.manager.stop("notifications");
        expect(events).toEqual(["setup", "teardown", "close"]);
    });

    it("supports class modules through the decorator", async () => {
        const calls: string[] = [];

        @Module({ name: "audit", capabilities: [{ name: "trail", default: true }] })
        class AuditModule {
            setup() {
                calls.push("setup");
            }
            teardown() {
                calls.push("teardown");
            }
        }

        void AuditModule;
        const definition = ModuleRegistry.get("audit");
        expect(definition).toBeDefined();

        const harness = createModuleHarness();
        await harness.install(definition!);
        expect(calls).toEqual(["setup"]);
        await harness.manager.stop("audit");
        expect(calls).toEqual(["setup", "teardown"]);
    });

    it("classifies module and agent artifacts", () => {
        expect(Artifacts.classify("/tmp/notify.module.ts")).toEqual({
            channel: "hmr:module",
            artifactType: "module",
        });
        expect(Artifacts.classify("/tmp/support.agent.ts")).toEqual({
            channel: "hmr:agent",
            artifactType: "agent",
        });
    });
});

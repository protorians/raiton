import "reflect-metadata";
import { describe, expect, it } from "bun:test";
import { createAuthHarness } from "../source/framework/auth/testing.ts";
import { createApiKeyStrategy } from "../source/framework/auth/strategies/api-key.strategy.ts";

const strategy = () =>
    createApiKeyStrategy("key", {
        type: "api-key",
        header: "x-api-key",
        verify: () => ({ id: "u1", strategy: "key", attributes: {} }),
    });

function cookieOf(context: any): string {
    const header = context.request.reply.headers.get("set-cookie");
    return String(header).split(";")[0];
}

describe("sessions d'authentification", () => {
    it("émet un cookie signé, restaure la session puis invalide au logout", async () => {
        const harness = await createAuthHarness({
            strategies: [strategy()],
            config: {
                session: {
                    enabled: true,
                    store: "memory",
                    rotate: false,
                    csrf: true,
                    cookie: {
                        name: "raiton.sid",
                        secretEnv: "AUTH_HARNESS_SECRET",
                        secure: false,
                        sameSite: "lax",
                    },
                },
            },
        });

        const first = await harness.authenticate({ strategies: ["key"] }, { "x-api-key": "k" });
        expect(first.decision).toBe("authenticated");
        const cookie = cookieOf(first);
        expect(cookie.startsWith("raiton.sid=")).toBe(true);
        expect(first.request.reply.headers.get("set-cookie")).toContain("HttpOnly");

        const restored = await harness.authenticate({ strategies: [] }, { cookie });
        expect(restored.principal?.id).toBe("u1");
        expect(restored.principal?.sessionId).toBeDefined();

        await harness.manager.sessions!.logout(restored.request);
        const replay = await harness.authenticate({ strategies: [] }, { cookie });
        expect(replay.decision).toBe("failed");
    });

    it("valide le jeton CSRF des méthodes mutantes", async () => {
        const harness = await createAuthHarness({
            strategies: [strategy()],
            config: {
                session: {
                    enabled: true,
                    store: "memory",
                    rotate: false,
                    csrf: true,
                    cookie: { name: "sid", secretEnv: "AUTH_HARNESS_SECRET", secure: false },
                },
            },
        });

        const first = await harness.authenticate({ strategies: ["key"] }, { "x-api-key": "k" });
        const cookie = cookieOf(first);
        const token = first.request.reply.headers.get("x-csrf-token")!;

        const context: any = harness.request({ cookie });
        context.req.method = "POST";
        expect(await harness.manager.sessions!.validateCsrf(context)).toBe(false);

        const valid: any = harness.request({ cookie, "x-csrf-token": token });
        valid.req.method = "POST";
        expect(await harness.manager.sessions!.validateCsrf(valid)).toBe(true);
    });

    it("tourne l'identifiant de session et invalide l'ancien", async () => {
        const harness = await createAuthHarness({
            strategies: [strategy()],
            config: {
                session: {
                    enabled: true,
                    store: "memory",
                    rotate: true,
                    rotateEverySec: 0,
                    cookie: { name: "sid", secretEnv: "AUTH_HARNESS_SECRET", secure: false },
                },
            },
        });

        const first = await harness.authenticate({ strategies: ["key"] }, { "x-api-key": "k" });
        const firstId = first.principal!.sessionId!;
        const cookie = cookieOf(first);

        const second = await harness.authenticate({ strategies: [] }, { cookie });
        expect(second.principal!.sessionId).not.toBe(firstId);
        const replay = await harness.authenticate({ strategies: [] }, { cookie });
        expect(replay.decision).toBe("failed");
    });
});

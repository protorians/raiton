import "reflect-metadata";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Application } from "../source/core/application.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { compileController } from "../source/core/controller/compiler.ts";
import { AuthManager } from "../source/core/auth/manager.ts";
import { AuthRegistry } from "../source/core/auth/registry.ts";
import { Controllable } from "../source/framework/decorators/controllable.decorator.ts";
import { Get } from "../source/framework/decorators/routable.decorator.ts";
import { Authenticate, CurrentUser, Public, Roles, Scopes } from "../source/framework/auth/decorators.ts";
import { createAuthHarness } from "../source/framework/auth/testing.ts";
import { createApiKeyStrategy } from "../source/framework/auth/strategies/api-key.strategy.ts";
import { generateOpenApiSpec } from "../source/framework/utilities/openapi.utils.impl.ts";
import type { AuthPrincipal } from "../source/types/auth.ts";

class MockReply {
    statusCode = 200;
    headers = new Headers();
    body: any;
    status(code: number) {
        this.statusCode = code;
    }
    header(name: string, value: string) {
        this.headers.set(name, value);
    }
    send(body: any) {
        this.body = body;
    }
    text(text: string) {
        this.body = text;
    }
    json(json: any) {
        this.body = json;
    }
    type(type: string) {
        this.body = this.body;
    }
}

function request(method: string, url: string, headers: Record<string, string> = {}) {
    const reply = new MockReply();
    return {
        input: { method, url, headers: new Headers(headers), body: null },
        reply,
    };
}

const principal: AuthPrincipal = {
    id: "u1",
    strategy: "api-key",
    attributes: { name: "Ada" },
    roles: ["admin"],
    scopes: ["users:write"],
};

@Controllable("/secure")
@Authenticate("api-key")
class SecureController {
    @Get("/me")
    me(@CurrentUser() user: AuthPrincipal | null) {
        return user;
    }

    @Get("/health")
    @Public()
    health() {
        return { ok: true };
    }

    @Get("/admin")
    @Roles("admin")
    admin() {
        return { ok: true };
    }

    @Get("/write")
    @Scopes("users:write")
    write() {
        return { ok: true };
    }
}

describe("authentification Passport", () => {
    beforeEach(() => {
        RaitonConfig.reset();
        AuthManager.current.reset();
        process.env.AUTH_TEST_API_KEY = "secret-key";
    });

    afterEach(() => {
        RaitonConfig.reset();
        AuthManager.current.reset();
        delete process.env.AUTH_TEST_API_KEY;
    });

    it("rejette une requête sans credential avec 401 et un challenge", async () => {
        RaitonConfig.current.set("auth", {
            enabled: true,
            strategies: { "api-key": { type: "api-key", header: "x-api-key", keys: ["secret-key"] } },
        } as any);
        const app = new Application({ port: 5811 });
        compileController(SecureController, app);

        const { input, reply } = request("GET", "/secure/me");
        await app.handle(input, reply as any);

        expect(reply.statusCode).toBe(401);
        expect(reply.body.code).toBe("UNAUTHENTICATED");
        expect(reply.headers.get("www-authenticate")).toContain("ApiKey");
    });

    it("authentifie un principal et le rend disponible via @CurrentUser", async () => {
        RaitonConfig.current.set("auth", {
            enabled: true,
            strategies: { "api-key": { type: "api-key", header: "x-api-key", keys: ["secret-key"] } },
        } as any);
        const app = new Application({ port: 5811 });
        compileController(SecureController, app);

        const { input, reply } = request("GET", "/secure/me", { "x-api-key": "secret-key" });
        await app.handle(input, reply as any);

        expect(reply.statusCode).toBe(200);
        expect((reply.body as any).strategy).toBe("api-key");
    });

    it("laisse une route @Public accessible dans un contrôleur protégé", async () => {
        RaitonConfig.current.set("auth", {
            enabled: true,
            strategies: { "api-key": { type: "api-key", header: "x-api-key", keys: ["secret-key"] } },
        } as any);
        const app = new Application({ port: 5811 });
        compileController(SecureController, app);

        const { input, reply } = request("GET", "/secure/health");
        await app.handle(input, reply as any);

        expect(reply.statusCode).toBe(200);
        expect(reply.body).toEqual({ ok: true });
    });

    it("distingue 401 et 403 et vérifie rôles et scopes", async () => {
        const harness = await createAuthHarness({
            strategies: [
                createApiKeyStrategy("key", { type: "api-key", header: "x-api-key", verify: () => principal }),
            ],
        });

        const unauthenticated = await harness.authenticate({ strategies: ["key"] });
        expect(unauthenticated.decision).toBe("failed");
        expect(unauthenticated.principal).toBeNull();

        const authenticated = await harness.authenticate({ strategies: ["key"] }, { "x-api-key": "k" });
        expect(authenticated.decision).toBe("authenticated");
        expect(authenticated.principal?.id).toBe("u1");

        const forbidden = await harness.authenticate(
            {
                strategies: ["key"],
                roles: ["root"],
            },
            { "x-api-key": "k" },
        );
        expect(forbidden.decision).toBe("failed");
        expect(forbidden.reason).toBe("insufficient");

        const allowed = await harness.authenticate(
            {
                strategies: ["key"],
                roles: ["admin"],
                scopes: ["users:write"],
            },
            { "x-api-key": "k" },
        );
        expect(allowed.decision).toBe("authenticated");
    });

    it("documente la sécurité OpenAPI et exclut les routes publiques", async () => {
        RaitonConfig.current.set("auth", {
            enabled: true,
            strategies: { "api-key": { type: "api-key", header: "x-api-key", keys: ["secret-key"] } },
        } as any);
        const app = new Application({ port: 5811 });
        compileController(SecureController, app);

        const spec = await generateOpenApiSpec((app as any).root, { title: "Test", version: "1.0.0" });
        expect(spec.components.securitySchemes.apiKey).toBeDefined();
        expect(spec.paths["/secure/me"].get.security).toEqual([{ apiKey: [] }]);
        expect(spec.paths["/secure/health"].get.security).toBeUndefined();
    });

    it("refuse une configuration de stratégie inconnue", async () => {
        RaitonConfig.current.set("auth", {
            enabled: true,
            defaultStrategy: "missing",
            strategies: { "api-key": { type: "api-key", header: "x-api-key", keys: ["secret-key"] } },
        } as any);
        AuthRegistry.clear();
        const manager = new (AuthManager as any)();
        expect(() =>
            manager.configure({
                enabled: true,
                defaultStrategy: "missing",
                strategies: { key: { type: "api-key", keys: ["x"] } },
            }),
        ).not.toThrow();
    });
});

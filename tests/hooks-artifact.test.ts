import "reflect-metadata";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { LifetimeEnum } from "@protorians/core";
import { Application } from "../source/core/application.ts";
import { RaitonThread } from "../source/core/thread.ts";
import { Raiton } from "../source/core/raiton.ts";
import { Injection } from "../source/core/injection/injection.ts";
import { compileController } from "../source/core/controller/compiler.ts";
import { classifyConstruct } from "../source/core/bridge/classifier.ts";
import { Controllable } from "../source/framework/decorators/controllable.decorator.ts";
import { Get, Post } from "../source/framework/decorators/routable.decorator.ts";
import { Body } from "../source/framework/decorators/parametrable.decorator.ts";
import { Injectable } from "../source/framework/decorators/injection.decorator.ts";
import { After, Around, Before, HookFor, Hookable, OnError } from "../source/framework/decorators/hook.decorator.ts";
import { Cache } from "../source/framework/cache/cache.decorator.ts";
import { HttpException } from "../source/framework/exceptions/http-exception.ts";
import { HttpStatus } from "../source/framework/enums/http-status.enum.ts";
import type { ArtifactHookContext } from "../source/types/index.ts";

class MockReply {
    statusCode = 200;
    headers = new Headers();
    body: any;
    sent = 0;

    status(code: number) {
        this.statusCode = code;
    }

    header(name: string, value: string) {
        this.headers.set(name, value);
    }

    send(body: any) {
        this.sent += 1;
        this.body = body;
    }

    text(text: string) {
        this.send(text);
    }

    json(json: any) {
        this.send(json);
    }

    type() {}
}

function request(method: string, url: string, body?: any) {
    const reply = new MockReply();
    const input: any = {
        method,
        url,
        headers: new Headers(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    };
    return { input, reply };
}

let events: string[] = [];
let beforeArgs: any[] = [];
let handlerArgs: any[] = [];
let observedResult: any;
let observedError: any;

@Hookable()
@Controllable("/hooked")
class HookedController {
    @Post("/create")
    create(@Body() input: any) {
        events.push("method");
        handlerArgs = [input];
        return { created: input };
    }

    @Get("/http-error")
    httpError() {
        events.push("method-http-error");
        throw new HttpException("no", HttpStatus.FORBIDDEN);
    }
}

@HookFor(HookedController, { priority: 10 })
class HookedControllerHook {
    @Before("create", { priority: 0 })
    before(ctx: ArtifactHookContext<HookedController, "create">) {
        events.push("before");
        beforeArgs = [...ctx.args];
    }

    @Around("create", { priority: 0 })
    async around(ctx: ArtifactHookContext<HookedController, "create">, next: () => Promise<unknown>) {
        events.push("around:in");
        await next();
        events.push("around:out");
        return { ignored: true };
    }

    @After("create")
    after(ctx: ArtifactHookContext<HookedController, "create">, result: any) {
        events.push("after");
        observedResult = result ?? ctx.result;
    }

    @OnError("httpError")
    onError(ctx: ArtifactHookContext<HookedController, "httpError">, error: unknown) {
        events.push("on-error");
        observedError = error ?? ctx.error;
    }
}

@Hookable()
@Controllable("/policy")
class PolicyController {
    @Get("/ignore")
    ignore() {
        events.push("policy-handler");
        return { ok: true };
    }

    @Get("/around")
    around() {
        events.push("around-handler");
        return { ok: true };
    }
}

@HookFor(PolicyController, { exceptionPolicy: "ignore" })
class IgnoringHook {
    @Before("ignore", { exceptionPolicy: "ignore" })
    beforeIgnore() {
        throw new HttpException("ignored", HttpStatus.BAD_REQUEST);
    }

    @Before("around")
    beforeAround() {
        throw new HttpException("ignored-around", HttpStatus.BAD_REQUEST);
    }
}

@HookFor(PolicyController, { exceptionPolicy: "ignore" })
class IgnoringAroundHook {
    @Around("around", { exceptionPolicy: "ignore" })
    around() {
        throw new HttpException("around-always-propagates", HttpStatus.CONFLICT);
    }
}

@Hookable()
@Controllable("/ordered")
class OrderedController {
    @Get("/")
    value() {
        events.push("ordered-handler");
        return { ok: true };
    }
}

@HookFor(OrderedController)
class PriorityHookTen {
    @Before("value", { priority: 10 })
    before() {
        events.push("priority-ten");
    }
}

@HookFor(OrderedController)
class PriorityHookZeroA {
    @Before("value", { priority: 0 })
    before() {
        events.push("priority-zero-a");
    }
}

@HookFor(OrderedController)
class PriorityHookZeroB {
    @Before("value", { priority: 0 })
    before() {
        events.push("priority-zero-b");
    }
}

@Hookable()
@Injectable(LifetimeEnum.SINGLETON, "HookableAuditService")
class HookableAuditService {
    find(id: string) {
        events.push("service-find");
        return { id };
    }
}

interface ServiceContext {
    request?: unknown;
    args: any[];
}

let serviceContext: ServiceContext | undefined;

@HookFor(HookableAuditService)
class HookableAuditHook {
    @Before("find")
    before(ctx: ArtifactHookContext<any, any>) {
        serviceContext = {
            request: ctx.request,
            args: ctx.args as any[],
        };
        events.push("service-hook");
    }
}

@Hookable()
@Controllable("/service")
class ServiceConsumerController {
    constructor(private readonly service: HookableAuditService) {}

    @Get("/")
    read() {
        return this.service.find("42");
    }
}

@Hookable()
@Controllable("/around-invalid")
class AroundInvalidController {
    @Get("/none")
    none() {
        events.push("none-method");
        return { ok: true };
    }

    @Get("/twice")
    twice() {
        events.push("twice-method");
        return { ok: true };
    }
}

@HookFor(AroundInvalidController)
class AroundWithoutNextHook {
    @Around("none")
    async around() {}
}

@HookFor(AroundInvalidController)
class AroundTwiceHook {
    @Around("twice")
    async around(_ctx: any, next: () => Promise<unknown>) {
        await next();
        await next();
    }
}

@Hookable()
@Controllable("/hooked-cache")
class HookedCacheController {
    @Get("/")
    @Cache({ ttl: 60_000 })
    value() {
        events.push("cache-method");
        return { value: 1 };
    }
}

@HookFor(HookedCacheController)
class HookedCacheHook {
    @Before("value")
    before() {
        events.push("cache-hook");
    }
}

@Hookable()
@Injectable(LifetimeEnum.SINGLETON, "PartiallyHookedService")
class PartiallyHookedService {
    plain() {
        return "plain";
    }

    hooked() {
        return "hooked";
    }
}

@HookFor(PartiallyHookedService)
class PartiallyHookedHook {
    @Before("hooked")
    before() {}
}

@Hookable()
@Injectable(LifetimeEnum.SINGLETON, "InvalidHookTarget")
class InvalidHookTarget {
    existing() {
        return true;
    }
}

@HookFor(InvalidHookTarget)
class InvalidMethodHook {
    @Before("missingMethod")
    before() {}
}

const apps: Application[] = [];

function boot(): Application {
    RaitonThread.reset();
    Raiton.resetThread();
    const app = new Application({ port: 0 });
    const thread = new RaitonThread(
        {
            workdir: process.cwd(),
            options: { serve: false, hmr: false },
        } as any,
        { serve: false },
    );
    thread.application = app;
    Raiton.thread = thread;
    apps.push(app);
    return app;
}

beforeEach(() => {
    events = [];
    beforeArgs = [];
    handlerArgs = [];
    observedResult = undefined;
    observedError = undefined;
    serviceContext = undefined;
});

afterEach(() => {
    for (const app of apps.splice(0)) app.artifactHooks.clear();
    RaitonThread.reset();
    Raiton.resetThread();
});

describe("artifact hooks", () => {
    it("produces an actionable diagnostic for an unknown target method", () => {
        const app = boot();
        app.artifactHooks.mountHookClass(InvalidMethodHook);
        const diagnostic = app.artifactHooks.diagnosticsList().find((entry) => entry.code === "HOOK_METHOD_UNKNOWN");
        expect(diagnostic).toBeDefined();
        expect(diagnostic?.target).toBe("InvalidHookTarget");
        expect(diagnostic?.method).toBe("missingMethod");
        expect(diagnostic?.action).toBeTruthy();
    });

    it("classifies @HookFor classes as artifact hooks", () => {
        expect(classifyConstruct(HookedControllerHook)?.kind).toBe("artifact-hook");
    });

    it("observes controller arguments and result without replacing them", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(HookedControllerHook);
        app.artifactHooks.apply();
        compileController(HookedController, app);

        const { input, reply } = request("POST", "/hooked/create", { name: "Ada" });
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(200);
        expect(reply.body).toEqual({ created: { name: "Ada" } });
        expect(events).toEqual(["before", "around:in", "method", "around:out", "after"]);
        expect(beforeArgs[0]).toEqual({ name: "Ada" });
        expect(handlerArgs[0]).toBe(beforeArgs[0]);
        expect(observedResult).toEqual({ created: { name: "Ada" } });
    });

    it("runs @OnError after a method failure and skips @After", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(HookedControllerHook);
        app.artifactHooks.apply();
        compileController(HookedController, app);

        const { input, reply } = request("GET", "/hooked/http-error");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(403);
        expect(events).toEqual(["method-http-error", "on-error"]);
        expect(observedError).toBeInstanceOf(HttpException);
    });

    it("orders hooks by priority then registration order", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(PriorityHookTen);
        app.artifactHooks.mountHookClass(PriorityHookZeroA);
        app.artifactHooks.mountHookClass(PriorityHookZeroB);
        app.artifactHooks.apply();
        compileController(OrderedController, app);

        const { input, reply } = request("GET", "/ordered/");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(200);
        expect(events).toEqual(["priority-zero-a", "priority-zero-b", "priority-ten", "ordered-handler"]);
    });

    it("ignores HTTP exceptions on @Before when the policy is ignore", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(IgnoringHook);
        app.artifactHooks.apply();
        compileController(PolicyController, app);

        const { input, reply } = request("GET", "/policy/ignore");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(200);
        expect(reply.body).toEqual({ ok: true });
        expect(events).toEqual(["policy-handler"]);
    });

    it("always propagates @Before HTTP exceptions when the policy is propagate", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(IgnoringHook);
        // The second declaration targets `around` with the class policy
        // `ignore`, so override it at the phase level for this assertion.
        app.artifactHooks.clear();
        const { Before, HookFor } = await import("../source/framework/decorators/hook.decorator.ts");
        @HookFor(PolicyController)
        class StrictHook {
            @Before("around", { exceptionPolicy: "propagate" })
            before() {
                throw new HttpException("strict", HttpStatus.BAD_REQUEST);
            }
        }
        app.artifactHooks.mountHookClass(StrictHook);
        app.artifactHooks.apply();
        compileController(PolicyController, app);

        const { input, reply } = request("GET", "/policy/around");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(400);
        expect(events).not.toContain("around-handler");
    });

    it("always propagates an @Around exception even with the ignore policy", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(IgnoringAroundHook);
        app.artifactHooks.apply();
        compileController(PolicyController, app);

        const { input, reply } = request("GET", "/policy/around");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(409);
        expect(events).not.toContain("around-handler");
    });

    it("exposes the current request to service hooks and undefined outside HTTP", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(HookableAuditHook);
        app.artifactHooks.apply();
        compileController(ServiceConsumerController, app);

        const service = Injection.get<HookableAuditService>("HookableAuditService")!;
        expect(await service.find("offline")).toEqual({ id: "offline" });
        expect(serviceContext?.request).toBeUndefined();

        events = [];
        const { input, reply } = request("GET", "/service/");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(200);
        expect(reply.body).toEqual({ id: "42" });
        expect(serviceContext?.request).toBeDefined();
    });

    it("rejects an @Around that never calls next or calls it twice", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(AroundWithoutNextHook);
        app.artifactHooks.mountHookClass(AroundTwiceHook);
        app.artifactHooks.apply();
        compileController(AroundInvalidController, app);

        const none = request("GET", "/around-invalid/none");
        await app.handle(none.input, none.reply);
        expect(none.reply.statusCode).toBe(500);
        expect(events).not.toContain("none-method");

        events = [];
        const twice = request("GET", "/around-invalid/twice");
        await app.handle(twice.input, twice.reply);
        expect(twice.reply.statusCode).toBe(500);
        expect(events).toEqual(["twice-method"]);
    });

    it("skips artifact hooks on a route cache hit", async () => {
        const app = boot();
        app.artifactHooks.mountHookClass(HookedCacheHook);
        app.artifactHooks.apply();
        compileController(HookedCacheController, app);

        const first = request("GET", "/hooked-cache/");
        await app.handle(first.input, first.reply);
        expect(first.reply.body).toEqual({ value: 1 });
        expect(events).toEqual(["cache-hook", "cache-method"]);

        events = [];
        const second = request("GET", "/hooked-cache/");
        await app.handle(second.input, second.reply);
        expect(second.reply.body).toEqual({ value: 1 });
        expect(events).toEqual([]);
    });

    it("reapplies hooks when the target class is recompiled by HMR", () => {
        const app = boot();
        app.artifactHooks.mountHookClass(PartiallyHookedHook);
        app.artifactHooks.apply();

        class PartiallyHookedServiceReloaded {
            plain() {
                return "plain";
            }

            hooked() {
                return "hooked";
            }
        }

        const original = PartiallyHookedServiceReloaded.prototype.hooked;
        app.artifactHooks.rebindTargetName("PartiallyHookedService", PartiallyHookedServiceReloaded);

        expect(PartiallyHookedServiceReloaded.prototype.hooked).not.toBe(original);
        expect(
            app.artifactHooks.list().every((definition) => definition.targetClass === PartiallyHookedServiceReloaded),
        ).toBe(true);
    });

    it("does not wrap a method that has no hook", () => {
        const app = boot();
        const plain = PartiallyHookedService.prototype.plain;
        const hooked = PartiallyHookedService.prototype.hooked;

        app.artifactHooks.mountHookClass(PartiallyHookedHook);
        app.artifactHooks.apply();

        expect(PartiallyHookedService.prototype.plain).toBe(plain);
        expect(PartiallyHookedService.prototype.hooked).not.toBe(hooked);
    });

    it("replaces a hook atomically and never duplicates it after repeated reloads", () => {
        const app = boot();
        for (let index = 0; index < 30; index++) {
            app.artifactHooks.mountHookClass(HookedControllerHook);
        }
        const definitions = app.artifactHooks
            .list()
            .filter((definition) => definition.hookName === "HookedControllerHook");
        expect(definitions.filter((definition) => definition.phase === "before").length).toBe(1);
        expect(definitions.filter((definition) => definition.phase === "after").length).toBe(1);
        expect(definitions.filter((definition) => definition.phase === "around").length).toBe(1);
        expect(definitions.filter((definition) => definition.phase === "error").length).toBe(1);
        expect(beforeArgs).toEqual([]);
    });
});

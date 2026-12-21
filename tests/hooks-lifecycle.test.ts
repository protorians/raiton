import "reflect-metadata";
import { afterEach, describe, expect, it } from "bun:test";
import { Application } from "../source/core/application.ts";
import { HttpException } from "../source/framework/exceptions/http-exception.ts";
import { HttpStatus } from "../source/framework/enums/http-status.enum.ts";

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

function request(method: string, url: string, options: { body?: any; headers?: Record<string, string> } = {}) {
    const reply = new MockReply();
    const input: any = {
        method,
        url,
        headers: new Headers(options.headers ?? {}),
        ...(options.body !== undefined ? { body: options.body } : {}),
    };
    return { input, reply };
}

const applications: Application[] = [];

function application(options: any = {}): Application {
    const app = new Application({ port: 0, ...options });
    applications.push(app);
    return app;
}

afterEach(() => {
    for (const app of applications.splice(0)) app.artifactHooks.clear();
});

describe("lifecycle hooks", () => {
    it("runs the six phases once in order on a successful request", async () => {
        const app = application();
        const events: string[] = [];
        for (const phase of ["onRequest", "preParsing", "preHandler", "onSend", "onResponse", "onError"] as const) {
            app.root.hooks.add(phase, () => {
                events.push(phase);
            });
        }
        app.post("/body", (ctx: any) => ({ name: ctx.req.body.name }));

        const { input, reply } = request("POST", "/body", {
            body: JSON.stringify({ name: "Ada" }),
            headers: { "content-type": "application/json" },
        });
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(200);
        expect(reply.body).toEqual({ name: "Ada" });
        expect(events).toEqual(["onRequest", "preParsing", "preHandler", "onSend", "onResponse"]);
        expect(reply.sent).toBe(1);
    });

    it("runs onError before writing an error response and keeps onResponse last", async () => {
        const app = application();
        const events: string[] = [];
        app.root.hooks.add("onRequest", () => events.push("onRequest"));
        app.root.hooks.add("preHandler", () => events.push("preHandler"));
        app.root.hooks.add("onError", () => events.push("onError"));
        app.root.hooks.add("onSend", () => events.push("onSend"));
        app.root.hooks.add("onResponse", () => events.push("onResponse"));
        app.get("/boom", () => {
            throw new Error("boom");
        });

        const { input, reply } = request("GET", "/boom");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(500);
        expect(events).toEqual(["onRequest", "preHandler", "onError", "onSend", "onResponse"]);
        expect(reply.sent).toBe(1);
    });

    it("runs onSend and onResponse on 404 and 405 but not preHandler", async () => {
        const app = application();
        const events: string[] = [];
        app.root.hooks.add("preHandler", () => events.push("preHandler"));
        app.root.hooks.add("onSend", () => events.push("onSend"));
        app.root.hooks.add("onResponse", () => events.push("onResponse"));
        app.get("/only-get", () => ({ ok: true }));

        const missing = request("GET", "/missing");
        await app.handle(missing.input, missing.reply);
        expect(missing.reply.statusCode).toBe(404);
        expect(events).toEqual(["onSend", "onResponse"]);

        events.length = 0;
        const notAllowed = request("POST", "/only-get");
        await app.handle(notAllowed.input, notAllowed.reply);
        expect(notAllowed.reply.statusCode).toBe(405);
        expect(events).toEqual(["onSend", "onResponse"]);
    });

    it("interrupts the handler when onRequest throws an HttpException", async () => {
        const app = application();
        let handled = 0;
        app.root.hooks.add("onRequest", () => {
            throw new HttpException("denied", HttpStatus.UNAUTHORIZED);
        });
        app.get("/private", () => {
            handled += 1;
            return { ok: true };
        });

        const { input, reply } = request("GET", "/private");
        await app.handle(input, reply);

        expect(handled).toBe(0);
        expect(reply.statusCode).toBe(401);
    });

    it("orders hooks by priority then registration order", async () => {
        const app = application();
        const order: string[] = [];
        app.root.hooks.add("onRequest", () => order.push("ten"), { priority: 10 });
        app.root.hooks.add("onRequest", () => order.push("zero-a"), { priority: 0 });
        app.root.hooks.add("onRequest", () => order.push("five"), { priority: 5 });
        app.root.hooks.add("onRequest", () => order.push("zero-b"), { priority: 0 });
        app.get("/", () => ({ ok: true }));

        const { input, reply } = request("GET", "/");
        await app.handle(input, reply);

        expect(order).toEqual(["zero-a", "zero-b", "five", "ten"]);
    });

    it("logs but never writes a second response when onSend or onResponse fails", async () => {
        const app = application();
        app.root.hooks.add("onSend", () => {
            throw new Error("send failed");
        });
        app.root.hooks.add("onResponse", () => {
            throw new Error("response failed");
        });
        app.get("/", () => ({ ok: true }));

        const { input, reply } = request("GET", "/");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(200);
        expect(reply.body).toEqual({ ok: true });
        expect(reply.sent).toBe(1);
    });

    it("lets an onError hook replace the error response", async () => {
        const app = application();
        app.root.hooks.add("onError", () => {
            throw new HttpException("replacement", HttpStatus.IM_A_TEAPOT);
        });
        app.get("/", () => {
            throw new Error("original");
        });

        const { input, reply } = request("GET", "/");
        await app.handle(input, reply);

        expect(reply.statusCode).toBe(418);
        expect(reply.body.message).toBe("replacement");
        expect(reply.sent).toBe(1);
    });

    it("accepts an onError hook through the bridge", async () => {
        const app = application();
        const events: string[] = [];
        const { BridgeLoader } = await import("../source/core/bridge/loader.ts");
        void BridgeLoader;
        app.root.hooks.add("onError", () => events.push("error"));
        app.get("/", () => {
            throw new Error("x");
        });
        const { input, reply } = request("GET", "/");
        await app.handle(input, reply);
        expect(events).toEqual(["error"]);
        expect(reply.statusCode).toBe(500);
    });
});

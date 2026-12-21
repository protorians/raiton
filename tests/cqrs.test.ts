import "reflect-metadata";
import { describe, expect, it } from "bun:test";
import { t } from "../source/contracts/index.ts";
import { defineCommand, defineQuery } from "../source/contracts/cqrs.ts";
import { CommandHandler, QueryHandler } from "../source/framework/cqrs/decorators.ts";
import { createCqrsHarness } from "../source/core/cqrs/testing.ts";
import { CqrsRegistry } from "../source/core/cqrs/registry.ts";
import { idempotencyMiddleware, MemoryIdempotencyStore } from "../source/framework/cqrs/middleware/index.ts";
import { CommandBus, QueryBus } from "../source/core/cqrs/buses.ts";
import { CqrsPipeline } from "../source/core/cqrs/pipeline.ts";
import { runWithCqrsState } from "../source/core/cqrs/actor.ts";

const CreateUser = defineCommand({
    name: "user.create",
    version: 1,
    payload: t.object({ email: t.string().email(), name: t.string().min(2) }),
    result: t.object({ id: t.string(), email: t.string() }),
});

const GetUser = defineQuery({
    name: "user.get",
    version: 1,
    payload: t.object({ id: t.string() }),
});

const users = new Map<string, { id: string; email: string }>();

@CommandHandler(CreateUser)
class CreateUserHandler {
    async handle(command: { payload: { email: string; name: string } }) {
        const user = { id: String(users.size + 1), email: command.payload.email };
        users.set(user.id, user);
        return user;
    }
}

@QueryHandler(GetUser)
class GetUserHandler {
    async handle(command: { payload: { id: string } }) {
        return users.get(command.payload.id) ?? null;
    }
}

describe("CQRS", () => {
    it("exécute une commande puis une requête typées", async () => {
        const harness = createCqrsHarness({ handlers: [CreateUserHandler, GetUserHandler] });
        const created = await harness.command(CreateUser, { email: "ada@example.com", name: "Ada" });
        expect(created).toEqual({ id: "1", email: "ada@example.com" });

        const found = await harness.query(GetUser, { id: created.id });
        expect(found).toEqual({ id: "1", email: "ada@example.com" });
    });

    it("valide le payload avant le handler", async () => {
        const harness = createCqrsHarness({ handlers: [CreateUserHandler] });
        await expect(harness.command(CreateUser, { email: "invalid", name: "A" })).rejects.toMatchObject({
            code: "COMMAND_VALIDATION_ERROR",
        });
    });

    it("refuse un handler manquant avec un code stable", async () => {
        const harness = createCqrsHarness({ handlers: [] });
        await expect(harness.command(CreateUser, { email: "ada@example.com", name: "Ada" })).rejects.toMatchObject({
            code: "COMMAND_HANDLER_NOT_FOUND",
        });
    });

    it("refuse la commande depuis un handler de requête par défaut", async () => {
        const commands = new CommandBus();
        const context = {
            kind: "query" as const,
            name: "x",
            version: 1,
            id: "1",
            principal: null,
            startedAt: Date.now(),
            metadata: {},
            depth: 1,
        };
        const bus = new CommandBus();

        await expect(
            runWithCqrsState({ kind: "query" }, () =>
                bus.execute({
                    kind: "command",
                    name: "user.create",
                    version: 1,
                    id: "1",
                    payload: { email: "ada@example.com", name: "Ada" },
                }),
            ),
        ).rejects.toMatchObject({ code: "CQRS_DISPATCH_FORBIDDEN" });
    });

    it("rend l'idempotence concurrente explicite", async () => {
        const store = new MemoryIdempotencyStore();
        const pipeline = new CqrsPipeline();
        pipeline.use(idempotencyMiddleware(store));

        const context: any = {
            idempotencyKey: "key-1",
            kind: "command",
            name: "x",
            version: 1,
            id: "1",
            principal: null,
            startedAt: Date.now(),
            metadata: {},
            depth: 1,
        };
        let calls = 0;
        await pipeline.execute(context, async () => {
            calls += 1;
            return "ok";
        });
        await expect(
            pipeline.execute({ ...context, id: "2" }, async () => {
                calls += 1;
            }),
        ).rejects.toMatchObject({ code: "CQRS_IDEMPOTENCY_CONFLICT" });
        expect(calls).toBe(1);
    });

    it("résout les handlers par nom et version", () => {
        createCqrsHarness({ handlers: [CreateUserHandler] });
        CqrsRegistry.registerContract(CreateUser as any);
        const handler = CqrsRegistry.handler("command", "user.create", 1);
        expect(handler?.construct.name).toBe("CreateUserHandler");
        expect(CqrsRegistry.versions("command", "user.create")).toEqual([1]);
    });
});

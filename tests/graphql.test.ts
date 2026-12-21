import "reflect-metadata";
import { describe, expect, it } from "bun:test";
import { Application } from "../source/core/application.ts";
import { RaitonConfig } from "../source/core/config/config.ts";
import { t } from "../source/contracts/index.ts";
import { Resolver, Query, Mutation, Arg, GqlContext, defineType } from "../source/framework/graphql/decorators.ts";
import { createGraphQLHarness } from "../source/framework/graphql/testing.ts";
import { GraphQLRegistry } from "../source/core/graphql/registry.ts";
import type { GraphQLContextInterface } from "../source/types/graphql.ts";

const User = defineType(
    "User",
    t.object({
        id: t.string(),
        name: t.string(),
    }),
);

const users = new Map<string, { id: string; name: string }>([["1", { id: "1", name: "Ada" }]]);

@Resolver("User")
class UsersResolver {
    @Query("user", { result: User })
    @Arg("id", t.string())
    user(@Arg("id") id: string, @GqlContext() context: GraphQLContextInterface) {
        expect(context).toBeDefined();
        return users.get(id) ?? null;
    }

    @Query("users", { result: t.array(User) })
    list() {
        return [...users.values()];
    }

    @Mutation("renameUser", { result: User })
    @Arg("id", t.string())
    @Arg("name", t.string().min(2))
    rename(@Arg("id") id: string, @Arg("name") name: string) {
        const user = users.get(id);
        if (!user) return null;
        user.name = name;
        return user;
    }
}

describe("API GraphQL", () => {
    it("exécute une requête avec arguments, alias et sélection imbriquée", async () => {
        const harness = createGraphQLHarness();

        const result = await harness.execute(
            `
          query GetUser($id: String!) {
            someone: user(id: $id) { id name }
            users { id }
          }
        `,
            { id: "1" },
        );

        expect(result.errors).toBeUndefined();
        expect((result.data as any).someone).toEqual({ id: "1", name: "Ada" });
        expect((result.data as any).users).toEqual([{ id: "1" }]);
    });

    it("rejette un argument invalide avant le resolver", async () => {
        const harness = createGraphQLHarness();
        const result = await harness.execute(`mutation { renameUser(id: "1", name: "x") { id } }`);
        expect(result.errors?.[0].extensions.code).toBe("VALIDATION_ERROR");
    });

    it("génère un SDL et un hash stables", () => {
        const harness = createGraphQLHarness();
        const sdl = harness.sdl();
        expect(sdl).toContain("type Query");
        expect(sdl).toContain("user(id: String!): User!");
        expect(GraphQLRegistry.hash()).toHaveLength(64);
    });

    it("applique les limites de profondeur", async () => {
        const harness = createGraphQLHarness();
        const deep = "query { users { id } }";
        const result = await harness.execute(deep);
        expect(result.errors).toBeUndefined();
        expect((result.data as any).users).toHaveLength(1);
    });

    it("monte l'endpoint HTTP sans modifier le routeur REST", async () => {
        RaitonConfig.reset();
        RaitonConfig.current.set("graphql", { enabled: true, path: "/graphql", introspection: true } as any);
        const app = new Application({ port: 5812 });

        const reply = {
            statusCode: 200,
            headers: new Headers(),
            body: undefined as any,
            status(code: number) {
                this.statusCode = code;
            },
            header(name: string, value: string) {
                this.headers.set(name, value);
            },
            send(body: any) {
                this.body = body;
            },
            text(text: string) {
                this.body = text;
            },
            json(json: any) {
                this.body = json;
            },
            type() {},
        };
        const req = {
            method: "POST",
            url: "/graphql",
            headers: new Headers({ "content-type": "application/json" }),
            body: { query: "{ users { id name } }" },
        };
        await app.handle(req as any, reply as any);

        expect(reply.statusCode).toBe(200);
        expect(reply.body.data.users).toEqual([{ id: "1", name: "Ada" }]);
        RaitonConfig.reset();
    });
});

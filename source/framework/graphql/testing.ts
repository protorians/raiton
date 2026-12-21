import type {
    GraphQLHarnessInterface,
    GraphQLHarnessOptionsInterface,
    GraphQLExecutionResult,
} from "../../types/graphql.ts";
import { GraphQLRegistry } from "../../core/graphql/registry.ts";
import { GraphQLExecutor } from "../../core/graphql/executor.ts";
import { Injection } from "../../core/injection/index.ts";
import { LifetimeEnum } from "@protorians/core";
import { Injectable } from "../decorators/injection.decorator.ts";

function mockContext(extra: Partial<import("../../types/graphql.ts").GraphQLContextInterface> = {}) {
    const state: Record<string, any> = {};
    const reply = {
        status() {},
        header() {},
        send() {},
        text() {},
        json() {},
        type() {},
    };
    const req = {
        method: "POST",
        url: "/graphql",
        headers: new Headers(),
        body: undefined,
    };
    const context: any = {
        req,
        reply,
        state,
        decorate() {},
        get(key: string) {
            return state[key];
        },
        send(body: any) {
            reply.send();
            return body;
        },
    };
    return { request: context, principal: null, correlationId: "graphql-harness", state, ...extra };
}

/**
 * GraphQL test harness (spec 007 FR testing). It exercises the in-process
 * parser, registry and executor without an HTTP server.
 */
export function createGraphQLHarness(options: GraphQLHarnessOptionsInterface = {}): GraphQLHarnessInterface {
    for (const resolver of options.resolvers ?? []) {
        if (!Injection.has((resolver as any).name)) {
            Injectable(LifetimeEnum.SINGLETON, (resolver as any).name)(resolver as any);
        }
    }

    const context = mockContext(options.context as any);

    return {
        async execute(query, variables = {}, operationName) {
            const executor = new GraphQLExecutor({
                context,
                introspection: true,
                authorize: async () => undefined,
            });
            return executor.execute({ query, variables, operationName });
        },
        sdl() {
            return GraphQLRegistry.sdl();
        },
        reset() {
            GraphQLRegistry.clear();
        },
    };
}

export { mockContext as createGraphQLContext };

/**
 * Runtime capability matrix for GraphQL (spec 007 FR-032).
 *
 * SSE is dependency-free and available on Bun, Node.js and Deno through the
 * standard stream primitives. WebSocket is only advertised when a transport is
 * installed; the built-in plugin does not claim it.
 */
export const GRAPHQL_CAPABILITIES = {
    sse: true,
    websocket: false,
    introspection: true,
    graphiql: true,
    persistedQueries: false,
} as const;

export type GraphQLCapability = keyof typeof GRAPHQL_CAPABILITIES;

export function graphqlSupports(capability: GraphQLCapability): boolean {
    return GRAPHQL_CAPABILITIES[capability] === true;
}

export function resolveSubscriptionTransports(
    requested: Array<"sse" | "websocket"> | undefined,
): Array<"sse" | "websocket"> {
    const transports = requested ?? ["sse"];
    return transports.filter((transport) => transport === "sse" || graphqlSupports("websocket"));
}

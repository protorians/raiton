import type {
    GraphQLDocumentNode,
    GraphQLLimitsInterface,
    GraphQLSelectionNode,
} from "../../types/graphql.ts";
import {GraphQLError, GRAPHQL_ERROR_CODES} from "./errors.ts";

const DEFAULT_LIMITS: Required<GraphQLLimitsInterface> = {
    depth: 10,
    complexity: 1000,
    aliases: 50,
    documentBytes: 65_536,
    variableBytes: 65_536,
    timeoutMs: 5_000,
    rateLimitPerMinute: 0,
};

export function resolveLimits(limits?: GraphQLLimitsInterface): Required<GraphQLLimitsInterface> {
    return {...DEFAULT_LIMITS, ...(limits ?? {})};
}

function byteLength(value: string | undefined): number {
    if (!value) return 0;
    return new TextEncoder().encode(value).byteLength;
}

function walk(
    selections: GraphQLSelectionNode[],
    document: GraphQLDocumentNode,
    depth: number,
    state: {maxDepth: number; fields: number; aliases: number},
): void {
    state.maxDepth = Math.max(state.maxDepth, depth);
    for (const selection of selections) {
        if (selection.kind === "field") {
            state.fields += 1;
            if (selection.alias) state.aliases += 1;
            if (selection.selections) walk(selection.selections, document, depth + 1, state);
        } else if (selection.kind === "inline-fragment") {
            walk(selection.selections ?? [], document, depth + 1, state);
        } else if (selection.kind === "fragment") {
            const fragment = document.fragments[selection.fragmentName ?? ""];
            if (fragment) walk(fragment.selections, document, depth + 1, state);
        }
    }
}

/**
 * Enforce depth, complexity, alias, size and rate limits before execution.
 * These checks never run a resolver.
 */
export function enforceLimits(
    document: GraphQLDocumentNode,
    rawQuery: string,
    variables: Record<string, any>,
    limits: Required<GraphQLLimitsInterface>,
): void {
    if (byteLength(rawQuery) > limits.documentBytes) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_LIMIT_EXCEEDED,
            `Document exceeds ${limits.documentBytes} bytes`,
            400,
            {limit: "documentBytes", max: limits.documentBytes},
        );
    }
    if (byteLength(JSON.stringify(variables)) > limits.variableBytes) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_LIMIT_EXCEEDED,
            `Variables exceed ${limits.variableBytes} bytes`,
            400,
            {limit: "variableBytes", max: limits.variableBytes},
        );
    }

    const state = {maxDepth: 0, fields: 0, aliases: 0};
    for (const operation of document.operations) {
        walk(operation.selections, document, 1, state);
    }

    if (state.maxDepth > limits.depth) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_LIMIT_EXCEEDED,
            `Query depth ${state.maxDepth} exceeds limit ${limits.depth}`,
            400,
            {limit: "depth", max: limits.depth, actual: state.maxDepth},
        );
    }
    if (state.fields > limits.complexity) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_LIMIT_EXCEEDED,
            `Query complexity ${state.fields} exceeds limit ${limits.complexity}`,
            400,
            {limit: "complexity", max: limits.complexity, actual: state.fields},
        );
    }
    if (state.aliases > limits.aliases) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_LIMIT_EXCEEDED,
            `Query aliases ${state.aliases} exceed limit ${limits.aliases}`,
            400,
            {limit: "aliases", max: limits.aliases, actual: state.aliases},
        );
    }
}

const buckets = new Map<string, {count: number; resetAt: number}>();

export function enforceRateLimit(identity: string, limits: Required<GraphQLLimitsInterface>): void {
    if (!limits.rateLimitPerMinute) return;
    const now = Date.now();
    const bucket = buckets.get(identity);
    if (!bucket || bucket.resetAt <= now) {
        buckets.set(identity, {count: 1, resetAt: now + 60_000});
        return;
    }
    bucket.count += 1;
    if (bucket.count > limits.rateLimitPerMinute) {
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_RATE_LIMITED,
            "Too many GraphQL operations",
            429,
            {limit: "rateLimitPerMinute", max: limits.rateLimitPerMinute},
        );
    }
}

export function resetGraphQLRateLimits(): void {
    buckets.clear();
}

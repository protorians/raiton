import type {GraphQLErrorPayload} from "../../types/graphql.ts";
import type {ContractIssue} from "../../contracts/schema.ts";

export const GRAPHQL_ERROR_CODES = {
    GRAPHQL_PARSE_ERROR: "GRAPHQL_PARSE_ERROR",
    GRAPHQL_VALIDATION_ERROR: "GRAPHQL_VALIDATION_ERROR",
    GRAPHQL_OPERATION_NOT_FOUND: "GRAPHQL_OPERATION_NOT_FOUND",
    GRAPHQL_MUTATION_VIA_GET: "GRAPHQL_MUTATION_VIA_GET",
    GRAPHQL_LIMIT_EXCEEDED: "GRAPHQL_LIMIT_EXCEEDED",
    GRAPHQL_TIMEOUT: "GRAPHQL_TIMEOUT",
    GRAPHQL_RATE_LIMITED: "GRAPHQL_RATE_LIMITED",
    GRAPHQL_INTROSPECTION_DISABLED: "GRAPHQL_INTROSPECTION_DISABLED",
    UNAUTHENTICATED: "UNAUTHENTICATED",
    FORBIDDEN: "FORBIDDEN",
    VALIDATION_ERROR: "VALIDATION_ERROR",
    INTERNAL_SERVER_ERROR: "INTERNAL_SERVER_ERROR",
} as const;

export class GraphQLError extends Error {
    constructor(
        public readonly code: string,
        message: string,
        public readonly statusCode = 400,
        public readonly details?: any,
        public readonly path?: Array<string | number>,
    ) {
        super(message);
        this.name = "GraphQLError";
    }

    toPayload(): GraphQLErrorPayload {
        return {
            message: this.message,
            ...(this.path ? {path: this.path} : {}),
            extensions: {
                code: this.code,
                ...(this.statusCode ? {statusCode: this.statusCode} : {}),
                ...(this.details !== undefined ? {details: this.details} : {}),
            },
        };
    }
}

export function graphqlValidationError(
    issues: ContractIssue[],
    path?: Array<string | number>,
): GraphQLError {
    return new GraphQLError(
        GRAPHQL_ERROR_CODES.VALIDATION_ERROR,
        "Invalid arguments",
        400,
        issues.map(issue => ({path: issue.path, message: issue.message, code: issue.code})),
        path,
    );
}

export function partialErrors(
    errors: GraphQLError[],
): GraphQLErrorPayload[] {
    return errors.map(error => error.toPayload());
}

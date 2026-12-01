import {Value} from "@sinclair/typebox/value";
import type {TSchema, Static} from "@sinclair/typebox";
import type {
    CqrsContract,
    CqrsKind,
    CqrsMessage,
    CqrsValidationIssue,
} from "../types/cqrs.ts";

function randomId(): string {
    const crypto = (globalThis as any).crypto;
    if (crypto?.randomUUID) return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface DefineCqrsOptions<TPayload extends TSchema, TResult extends TSchema | undefined> {
    name: string;
    version?: number;
    description?: string;
    payload: TPayload;
    result?: TResult;
}

function normalizeIssues(schema: TSchema, input: unknown): CqrsValidationIssue[] {
    const issues: CqrsValidationIssue[] = [];
    for (const error of Value.Errors(schema, input)) {
        issues.push({
            path: String(error.path).replace(/^\//, "").replace(/\//g, "."),
            code: String(error.type ?? "invalid_value"),
            message: error.message ?? "Invalid value",
        });
    }
    if (!issues.length) issues.push({path: "", code: "invalid_value", message: "Invalid value"});
    return issues;
}

function defineContract<TKind extends CqrsKind>(
    kind: TKind,
    options: DefineCqrsOptions<any, any>,
): CqrsContract<TKind, any, any> {
    if (!options.name || typeof options.name !== "string") {
        throw new Error("A CQRS contract requires a non-empty name.");
    }
    const version = options.version ?? 1;
    const contract: CqrsContract<TKind, any, any> = {
        kind,
        name: options.name,
        version,
        description: options.description,
        payload: options.payload,
        result: options.result,
        key: `${options.name}@${version}`,
        validate(input: unknown) {
            if (Value.Check(options.payload, input)) {
                return {success: true, value: input};
            }
            return {success: false, issues: normalizeIssues(options.payload, input)};
        },
        create(payload: any): CqrsMessage<TKind, any, any> {
            return {
                kind,
                name: options.name,
                version,
                payload,
                id: randomId(),
            };
        },
    };
    return contract;
}

/** Declare a command contract. A command has exactly one handler. */
export function defineCommand<
    TPayload extends TSchema,
    TResult extends TSchema | undefined = undefined,
>(options: DefineCqrsOptions<TPayload, TResult>) {
    return defineContract("command", options) as CqrsContract<
        "command",
        Static<TPayload>,
        TResult extends TSchema ? Static<TResult> : any
    >;
}

/** Declare a query contract. A query has exactly one handler. */
export function defineQuery<
    TPayload extends TSchema,
    TResult extends TSchema | undefined = undefined,
>(options: DefineCqrsOptions<TPayload, TResult>) {
    return defineContract("query", options) as CqrsContract<
        "query",
        Static<TPayload>,
        TResult extends TSchema ? Static<TResult> : any
    >;
}

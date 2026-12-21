/**
 * CQRS primitives (spec 009). A command has exactly one handler; a query has
 * exactly one handler; an event is broadcast to zero or more subscribers.
 */
import type { TSchema, Static } from "@sinclair/typebox";
import type { ConstructorType } from "./contruct.ts";
import type { AuthPrincipal } from "./auth.ts";

export type CqrsKind = "command" | "query";

export interface CqrsContract<TKind extends CqrsKind = CqrsKind, TPayload = any, TResult = any> {
    readonly kind: TKind;
    readonly name: string;
    readonly version: number;
    readonly description?: string;
    readonly payload: TSchema;
    readonly result?: TSchema;
    readonly validate: (input: unknown) => { success: boolean; value?: TPayload; issues?: CqrsValidationIssue[] };
    /** Build a typed message. Validation still happens in the bus. */
    create(payload: TPayload): CqrsMessage<TKind, TPayload, TResult>;
    readonly key: string;
}

export interface CqrsMessage<TKind extends CqrsKind = CqrsKind, TPayload = any, TResult = any> {
    kind: TKind;
    name: string;
    version: number;
    payload: TPayload;
    /** Stable idempotency key. */
    id: string;
    metadata?: CqrsMessageMetadataInterface;
    readonly __result?: TResult;
}

export interface CqrsMessageMetadataInterface {
    correlationId?: string;
    causationId?: string;
    idempotencyKey?: string;
    actorId?: string;
    headers?: Record<string, string | undefined>;
    occurredAt?: string;
}

export type CqrsCommand<TPayload = any, TResult = any> = CqrsMessage<"command", TPayload, TResult>;
export type CqrsQuery<TPayload = any, TResult = any> = CqrsMessage<"query", TPayload, TResult>;

export interface CqrsValidationIssue {
    path: string;
    code: string;
    message: string;
}

export interface CqrsContextInterface {
    readonly kind: CqrsKind;
    readonly name: string;
    readonly version: number;
    readonly id: string;
    readonly principal: AuthPrincipal | null;
    readonly correlationId?: string;
    readonly causationId?: string;
    readonly idempotencyKey?: string;
    readonly startedAt: number;
    readonly metadata: Record<string, any>;
    readonly depth: number;
    readonly signal?: AbortSignal;
    /** Unit of work, when a transaction middleware is installed. */
    unitOfWork?: CqrsUnitOfWorkInterface;
    result?: unknown;
}

export interface CqrsUnitOfWorkInterface {
    readonly id: string;
    begin?(): Promise<void>;
    commit?(): Promise<void>;
    rollback?(): Promise<void>;
}

export type CqrsMiddleware = (context: CqrsContextInterface, next: () => Promise<void>) => Promise<void> | void;

export type CqrsHandlerCallable = (message: CqrsMessage, context: CqrsContextInterface) => Promise<any> | any;

export interface CqrsHandlerMetadataInterface {
    kind: CqrsKind;
    name: string;
    version?: number;
    propertyKey: string;
    options?: CqrsHandlerOptionsInterface;
}

export interface CqrsHandlerOptionsInterface {
    version?: number;
    idempotent?: boolean;
    /** Roles/scopes enforced before the handler (spec 006). */
    roles?: string[];
    scopes?: string[];
    /** Allow a query handler to dispatch commands. @default false */
    allowCommandDispatch?: boolean;
}

export interface CqrsHandlerRegistrationInterface {
    kind: CqrsKind;
    name: string;
    version: number;
    construct: ConstructorType;
    propertyKey: string;
    options?: CqrsHandlerOptionsInterface;
    instance?: any;
    file?: string;
}

export interface CqrsConfigInterface {
    /** Defaults to `false`. */
    enabled?: boolean;
    /** Maximum nested dispatch depth. @default 8 */
    maxDepth?: number;
    /** Execution timeout in milliseconds. 0 disables. @default 0 */
    timeoutMs?: number;
    /** Idempotency store. */
    idempotency?: {
        enabled?: boolean;
        ttlMs?: number;
        token?: string;
    };
    /** Async execution transport. */
    async?: {
        enabled?: boolean;
        /** `scheduler`, `bull` or a registered task name. @default 'scheduler' */
        transport?: string;
        queue?: string;
    };
    /** Events published by handlers. */
    events?: {
        enabled?: boolean;
        outbox?: boolean;
    };
    /** Reject command dispatch from query handlers unless explicitly allowed. */
    allowCommandDispatchFromQuery?: boolean;
}

export interface CqrsAsyncReceiptInterface<T = any> {
    id: string;
    kind: CqrsKind;
    name: string;
    version: number;
    status: "queued" | "running" | "completed" | "failed" | "unavailable";
    transport: string;
    result?: T;
    error?: { code: string; message: string };
    errorCode?: string;
    message?: string;
    createdAt: string;
    completedAt?: string;
}

export interface CqrsResultStoreInterface {
    get(id: string): Promise<CqrsAsyncReceiptInterface | undefined>;
    set(receipt: CqrsAsyncReceiptInterface): Promise<void>;
}

export interface CqrsIdempotencyStoreInterface {
    begin(key: string, ttlMs: number): Promise<"acquired" | "duplicate" | "in-progress">;
    complete(key: string, ttlMs?: number): Promise<void>;
    release(key: string): Promise<void>;
}

export interface CqrsHarnessOptionsInterface {
    handlers?: Array<ConstructorType | { kind: CqrsKind; name: string; version?: number; handle: CqrsHandlerCallable }>;
    middlewares?: CqrsMiddleware[];
    config?: Partial<CqrsConfigInterface>;
    principal?: AuthPrincipal | null;
}

export interface CqrsHarnessInterface {
    command<TResult = any>(
        contract: CqrsContract,
        payload: any,
        metadata?: CqrsMessageMetadataInterface,
    ): Promise<TResult>;
    query<TResult = any>(
        contract: CqrsContract,
        payload: any,
        metadata?: CqrsMessageMetadataInterface,
    ): Promise<TResult>;
    register(contract: CqrsContract, handler: CqrsHandlerCallable): void;
    reset(): void;
    commands: import("../core/cqrs/buses.ts").CommandBus;
    queries: import("../core/cqrs/buses.ts").QueryBus;
}

export type CqrsInfer<S extends TSchema> = Static<S>;

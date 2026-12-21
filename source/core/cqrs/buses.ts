import { Logger } from "@protorians/logger";
import type {
    CqrsConfigInterface,
    CqrsContextInterface,
    CqrsContract,
    CqrsKind,
    CqrsMessage,
    CqrsMessageMetadataInterface,
} from "../../types/cqrs.ts";
import { RaitonConfig } from "../config/config.ts";
import { Injection } from "../injection/index.ts";
import { CqrsRegistry } from "./registry.ts";
import { CqrsPipeline } from "./pipeline.ts";
import { CqrsError, CQRS_ERROR_CODES, validationError } from "./errors.ts";
import { currentCqrsActor, currentCqrsDepth, currentCqrsKind, runWithCqrsState } from "./actor.ts";
import { currentEventCorrelation } from "../events/correlation.ts";
import { metrics } from "../../framework/observability/metrics.ts";

export interface CqrsExecuteOptions extends CqrsMessageMetadataInterface {
    principal?: import("../../types/auth.ts").AuthPrincipal | null;
    idempotencyKey?: string;
    /** Extra metadata attached to the execution context. */
    metadata?: Record<string, any>;
    /** Allow a query handler to dispatch a command for this call. */
    allowCommandFromQuery?: boolean;
}

function randomId(): string {
    const crypto = (globalThis as any).crypto;
    if (crypto?.randomUUID) return crypto.randomUUID();
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, name: string): Promise<T> {
    if (!ms || ms <= 0) return promise;
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(
                new CqrsError(CQRS_ERROR_CODES.CQRS_TIMEOUT, `CQRS operation "${name}" timed out after ${ms}ms`, 504),
            );
        }, ms);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

/**
 * Shared command/query bus runtime. Resolution is a single Map lookup; the
 * payload is validated before the handler runs.
 */
export class CqrsBusBase {
    readonly pipeline = new CqrsPipeline();
    protected config: CqrsConfigInterface = { enabled: false };
    protected configured = false;

    constructor(public readonly kind: CqrsKind) {}

    get enabled(): boolean {
        return this.config.enabled === true;
    }

    async configureFromProject(force = false): Promise<void> {
        if (this.configured && !force) return;
        this.config = {
            enabled: false,
            maxDepth: 8,
            timeoutMs: 0,
            ...(RaitonConfig.get("cqrs") ?? {}),
        };
        this.configured = true;
    }

    async execute<TResult = any>(
        message: CqrsMessage | CqrsContract,
        payloadOrOptions?: any,
        maybeOptions: CqrsExecuteOptions = {},
    ): Promise<TResult> {
        await this.configureFromProject();

        const isContract = isCqrsContract(message);
        const contract = isContract
            ? (message as CqrsContract)
            : CqrsRegistry.contract(`${message.name}@${message.version}`);
        const built: CqrsMessage = isContract
            ? (message as CqrsContract).create(payloadOrOptions)
            : (message as CqrsMessage);
        const options: CqrsExecuteOptions = isContract ? (maybeOptions ?? {}) : (payloadOrOptions ?? {});
        if (!built.id) built.id = randomId();
        if (options.metadata) built.metadata = options.metadata;

        const depth = currentCqrsDepth();
        const maxDepth = this.config.maxDepth ?? 8;
        if (depth >= maxDepth) {
            throw new CqrsError(
                CQRS_ERROR_CODES.CQRS_DEPTH_EXCEEDED,
                `CQRS dispatch depth ${depth + 1} exceeds ${maxDepth}`,
                500,
                { name: built.name, version: built.version },
            );
        }

        if (
            this.kind === "command" &&
            currentCqrsKind() === "query" &&
            !this.config.allowCommandDispatchFromQuery &&
            !options.allowCommandFromQuery
        ) {
            throw new CqrsError(
                CQRS_ERROR_CODES.CQRS_DISPATCH_FORBIDDEN,
                `Query handler attempted to dispatch command "${built.name}". ` +
                    `Enable cqrs.allowCommandDispatchFromQuery or pass allowCommandFromQuery.`,
                500,
            );
        }

        if (contract) {
            CqrsRegistry.registerContract(contract);
            const validation = contract.validate(built.payload);
            if (!validation.success) {
                throw validationError(this.kind, built.name, validation.issues ?? []);
            }
            built.payload = validation.value ?? built.payload;
        }

        const registration = CqrsRegistry.handler(this.kind, built.name, built.version);
        if (!registration) {
            throw new CqrsError(
                this.kind === "command"
                    ? CQRS_ERROR_CODES.COMMAND_HANDLER_NOT_FOUND
                    : CQRS_ERROR_CODES.QUERY_HANDLER_NOT_FOUND,
                `No ${this.kind} handler is registered for "${built.name}@${built.version}".`,
                500,
                { name: built.name, version: built.version, versions: CqrsRegistry.versions(this.kind, built.name) },
            );
        }

        const correlation = currentEventCorrelation();
        const context: CqrsContextInterface = {
            kind: this.kind,
            name: built.name,
            version: built.version,
            id: built.id,
            principal: options.principal ?? currentCqrsActor(),
            correlationId: options.correlationId ?? correlation?.correlationId ?? correlation?.requestId,
            causationId: options.causationId ?? correlation?.causationId,
            idempotencyKey: options.idempotencyKey ?? built.metadata?.idempotencyKey,
            startedAt: Date.now(),
            metadata: {
                ...(built.metadata ?? {}),
                ...(options.headers ? { headers: options.headers } : {}),
                authorization: {
                    roles: registration.options?.roles ?? [],
                    scopes: registration.options?.scopes ?? [],
                },
            },
            depth: depth + 1,
        };

        const started = performance.now();
        try {
            const instance = this.resolveInstance(registration);
            const handler = instance[registration.propertyKey];
            if (typeof handler !== "function") {
                throw new CqrsError(
                    CQRS_ERROR_CODES.INTERNAL_SERVER_ERROR,
                    `Handler method "${registration.propertyKey}" is missing on ${registration.construct.name}.`,
                    500,
                );
            }

            const result = await runWithCqrsState(
                { principal: context.principal, depth: depth + 1, kind: this.kind },
                () =>
                    withTimeout(
                        this.pipeline.execute(context, async () => {
                            return handler.call(instance, built, context);
                        }),
                        this.config.timeoutMs ?? 0,
                        `${this.kind}:${built.name}`,
                    ),
            );

            if (RaitonConfig.getObservability().mode !== "off") {
                metrics.increment("cqrs_executions_total", {
                    kind: this.kind,
                    name: built.name,
                    version: built.version,
                    result: "success",
                });
                metrics.observe("cqrs_duration_seconds", (performance.now() - started) / 1000, {
                    kind: this.kind,
                    name: built.name,
                });
            }
            return result as TResult;
        } catch (error: any) {
            if (RaitonConfig.getObservability().mode !== "off") {
                metrics.increment("cqrs_executions_total", {
                    kind: this.kind,
                    name: built.name,
                    version: built.version,
                    result: "failure",
                });
            }
            if (error instanceof CqrsError) throw error;
            Logger.error(
                `[cqrs] ${this.kind} ${built.name}@${built.version} failed` +
                    (context.correlationId ? ` correlation_id=${context.correlationId}` : ""),
                error?.message ?? error,
            );
            throw new CqrsError(
                CQRS_ERROR_CODES.INTERNAL_SERVER_ERROR,
                `The ${this.kind} handler for "${built.name}" failed.`,
                500,
                { name: built.name, version: built.version },
                error,
            );
        }
    }

    protected resolveInstance(registration: import("../../types/cqrs.ts").CqrsHandlerRegistrationInterface): any {
        if (registration.instance) return registration.instance;
        try {
            registration.instance = Injection.get(registration.construct.name) ?? new (registration.construct as any)();
        } catch {
            registration.instance = new (registration.construct as any)();
        }
        return registration.instance;
    }
}

export function isCqrsContract(value: any): value is CqrsContract {
    return Boolean(
        value && typeof value === "object" && typeof value.create === "function" && typeof value.payload === "object",
    );
}

export class CommandBus extends CqrsBusBase {
    private static _instance: CommandBus;
    static get current(): CommandBus {
        if (!CommandBus._instance) CommandBus._instance = new CommandBus();
        return CommandBus._instance;
    }
    constructor() {
        super("command");
    }
}

export class QueryBus extends CqrsBusBase {
    private static _instance: QueryBus;
    static get current(): QueryBus {
        if (!QueryBus._instance) QueryBus._instance = new QueryBus();
        return QueryBus._instance;
    }
    constructor() {
        super("query");
    }
}

export const commandBus = CommandBus.current;
export const queryBus = QueryBus.current;

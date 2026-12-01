import "reflect-metadata";
import {LifetimeEnum} from "@protorians/core";
import {Injectable} from "../decorators/injection.decorator.ts";
import {CqrsRegistry} from "../../core/cqrs/registry.ts";
import type {
    CqrsContract,
    CqrsHandlerOptionsInterface,
    CqrsKind,
} from "../../types/cqrs.ts";

export const CQRS_HANDLER_METADATA = Symbol.for("raiton:cqrs:handler");

interface HandlerTargetOptions extends CqrsHandlerOptionsInterface {
    /** Method handling the message. @default 'handle' */
    method?: string;
}

function parseReference(reference: CqrsContract | string): {name: string; version: number; contract?: CqrsContract} {
    if (typeof reference === "string") {
        const match = reference.match(/^(.+)@(\d+)$/);
        return {name: match?.[1] ?? reference, version: match ? Number(match[2]) : 1};
    }
    if (reference && typeof reference === "object" && typeof reference.name === "string") {
        return {name: reference.name, version: reference.version ?? 1, contract: reference};
    }
    throw new TypeError("@CommandHandler/@QueryHandler expects a contract or a name.");
}

function handlerDecorator(kind: CqrsKind) {
    return (reference: CqrsContract | string, options: HandlerTargetOptions = {}) => {
        return (target: any) => {
            const parsed = parseReference(reference);
            if (parsed.contract) CqrsRegistry.registerContract(parsed.contract);
            const propertyKey = options.method ?? "handle";
            const metadata = {
                kind,
                name: parsed.name,
                version: options.version ?? parsed.version,
                propertyKey,
                options,
                ...(parsed.contract ? {contract: parsed.contract} : {}),
            };
            Reflect.defineMetadata(CQRS_HANDLER_METADATA, metadata, target);
            Reflect.defineMetadata(CQRS_HANDLER_METADATA, metadata, target.prototype);
            Injectable(LifetimeEnum.SINGLETON, target.name)(target);
            CqrsRegistry.registerHandler({
                kind,
                name: metadata.name,
                version: metadata.version,
                construct: target,
                propertyKey,
                options,
            });
        };
    };
}

/**
 * Declare the single handler of a command contract.
 *
 * @example
 * ```ts
 * @CommandHandler(CreateUser)
 * class CreateUserHandler {
 *   async handle(command: Command<typeof CreateUser>) { ... }
 * }
 * ```
 */
export function CommandHandler(
    reference: CqrsContract | string,
    options: HandlerTargetOptions = {},
) {
    return handlerDecorator("command")(reference, options);
}

/** Declare the single handler of a query contract. */
export function QueryHandler(
    reference: CqrsContract | string,
    options: HandlerTargetOptions = {},
) {
    return handlerDecorator("query")(reference, options);
}

import type {
    CqrsHarnessInterface,
    CqrsHarnessOptionsInterface,
    CqrsContract,
    CqrsHandlerCallable,
    CqrsMessageMetadataInterface,
} from "../../types/cqrs.ts";
import {CqrsRegistry} from "../../core/cqrs/registry.ts";
import {CommandBus, QueryBus} from "../../core/cqrs/buses.ts";
import {defaultMiddlewares} from "../../framework/cqrs/middleware/index.ts";

class HarnessHandler {
}

/**
 * CQRS test harness (spec 009 T029). No HTTP server, no queue, no external
 * broker: contracts, handlers and the real buses are exercised in-process.
 */
export function createCqrsHarness(options: CqrsHarnessOptionsInterface = {}): CqrsHarnessInterface {
    CqrsRegistry.clear();

    const commands = new CommandBus();
    const queries = new QueryBus();
    for (const middleware of defaultMiddlewares) {
        commands.pipeline.use(middleware);
        queries.pipeline.use(middleware);
    }
    for (const middleware of options.middlewares ?? []) {
        commands.pipeline.use(middleware);
        queries.pipeline.use(middleware);
    }

    const register = (contract: CqrsContract, handler: CqrsHandlerCallable) => {
        CqrsRegistry.registerContract(contract);
        CqrsRegistry.registerHandler({
            kind: contract.kind,
            name: contract.name,
            version: contract.version,
            construct: HarnessHandler as any,
            propertyKey: "handle",
        });
        const registration = CqrsRegistry.handler(contract.kind, contract.name, contract.version)!;
        registration.instance = {handle: handler};
    };

    for (const entry of options.handlers ?? []) {
        if (typeof entry === "function") {
            // Re-register the decorated handler: the harness starts from a
            // clean registry so tests never leak handlers.
            const metadata = Reflect.getMetadata(
                Symbol.for("raiton:cqrs:handler"),
                (entry as any).prototype ?? entry,
            );
            if (!metadata) {
                throw new Error(`${(entry as any).name} is not decorated with @CommandHandler/@QueryHandler.`);
            }
            if (metadata.contract) CqrsRegistry.registerContract(metadata.contract);
            CqrsRegistry.registerHandler({
                kind: metadata.kind,
                name: metadata.name,
                version: metadata.version,
                construct: entry as any,
                propertyKey: metadata.propertyKey,
                options: metadata.options,
            });
            continue;
        }
        const contract = (entry as any).contract as CqrsContract | undefined;
        if (!contract) {
            throw new Error("An inline CQRS handler must expose its contract.");
        }
        register(contract, entry.handle);
    }

    return {
        command(contract, payload, metadata) {
            return commands.execute(contract, payload, (metadata ?? {}) as any);
        },
        query(contract, payload, metadata) {
            return queries.execute(contract, payload, (metadata ?? {}) as any);
        },
        register,
        reset() {
            CqrsRegistry.clear();
        },
        commands,
        queries,
    };
}

import { AsyncLocalStorage } from "node:async_hooks";
import type { ContextInterface } from "../../types/index.ts";

type AsyncStorageLike = {
    getStore(): ContextInterface | undefined;
    run<T>(store: ContextInterface, callable: () => T): T;
    enterWith(store: ContextInterface): void;
};

/**
 * `AsyncLocalStorage` is optional: some runtimes expose `node:async_hooks`
 * without the class. In that case hooks still run and `ctx.request` is simply
 * `undefined` — never an error.
 */
let storage: AsyncStorageLike | undefined;

try {
    if (typeof AsyncLocalStorage === "function") {
        storage = new AsyncLocalStorage<ContextInterface>() as AsyncStorageLike;
    }
} catch {
    storage = undefined;
}

export function hasAsyncLocalStorage(): boolean {
    return Boolean(storage);
}

/** Current HTTP context, or `undefined` outside a request. */
export function currentRequestContext(): ContextInterface | undefined {
    try {
        return storage?.getStore();
    } catch {
        return undefined;
    }
}

/** Run a callable with the HTTP context attached to its async tree. */
export function runWithRequestContext<T>(context: ContextInterface, callable: () => T): T {
    if (!storage) return callable();
    return storage.run(context, callable);
}

/** Attach the HTTP context to the remainder of the current async context. */
export function enterRequestHookContext(context: ContextInterface): void {
    try {
        storage?.enterWith(context);
    } catch {
        // A runtime without async context degrades silently.
    }
}

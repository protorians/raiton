import { AsyncLocalStorage } from "node:async_hooks";
import type { AuthPrincipal } from "../../types/auth.ts";
import type { CqrsKind } from "../../types/cqrs.ts";

interface CqrsExecutionState {
    principal: AuthPrincipal | null;
    depth: number;
    kind?: CqrsKind;
}

const storage = new AsyncLocalStorage<CqrsExecutionState>();

export function currentCqrsActor(): AuthPrincipal | null {
    return storage.getStore()?.principal ?? null;
}

export function currentCqrsDepth(): number {
    return storage.getStore()?.depth ?? 0;
}

export function currentCqrsKind(): CqrsKind | undefined {
    return storage.getStore()?.kind;
}

export function runWithCqrsState<T>(state: Partial<CqrsExecutionState>, callable: () => T): T {
    const current = storage.getStore() ?? { principal: null, depth: 0 };
    return storage.run({ ...current, ...state }, callable);
}

/** Attach the authenticated actor to the current async context (HTTP/GraphQL). */
export function enterCqrsActor(principal: AuthPrincipal | null): void {
    const current = storage.getStore() ?? { principal: null, depth: 0 };
    storage.enterWith({ ...current, principal });
}

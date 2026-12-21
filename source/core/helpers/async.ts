/**
 * Multi-runtime keyed promise helpers (spec 012 FR-052).
 *
 * Delegates to `Promise.allKeyed` / `Promise.allSettledKeyed` when the runtime
 * exposes them (Bun >= 1.5) and reconstructs the same keyed objects with
 * `Promise.all` / `Promise.allSettled` elsewhere.
 */

export type KeyedInput = Record<string, unknown>;

export async function allKeyed<T extends KeyedInput>(tasks: T): Promise<{ [K in keyof T]: Awaited<T[K]> }> {
    const keys = Object.keys(tasks);
    if (!keys.length) return {} as any;

    const native = (Promise as any).allKeyed;
    if (typeof native === "function") {
        return await native.call(Promise, tasks);
    }

    const values = await Promise.all(keys.map((key) => Promise.resolve((tasks as any)[key])));
    const output: Record<string, unknown> = {};
    keys.forEach((key, index) => {
        output[key] = values[index];
    });
    return output as any;
}

export async function allSettledKeyed<T extends KeyedInput>(
    tasks: T,
): Promise<{ [K in keyof T]: PromiseSettledResult<Awaited<T[K]>> }> {
    const keys = Object.keys(tasks);
    if (!keys.length) return {} as any;

    const native = (Promise as any).allSettledKeyed;
    if (typeof native === "function") {
        return await native.call(Promise, tasks);
    }

    const values = await Promise.allSettled(keys.map((key) => Promise.resolve((tasks as any)[key])));
    const output: Record<string, PromiseSettledResult<unknown>> = {};
    keys.forEach((key, index) => {
        output[key] = values[index];
    });
    return output as any;
}

/** Alias mirroring the native name. */
export const promiseAllKeyed = allKeyed;
export const promiseAllSettledKeyed = allSettledKeyed;

import type {
    HookHandlerCallable,
    HookNameType,
    LifecycleHookOptions,
    LifecycleHookRegistration,
} from "../types/index.ts";

function normalizePriority(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Lifecycle hook registry.
 *
 * Hooks are sorted by ascending priority and then by registration order. The
 * array is kept sorted on insertion so `run()` is a plain loop with no
 * allocation on the request hot path. An empty phase costs one `Map.get()`.
 */
export class HookStore {
    private hooks = new Map<HookNameType, LifecycleHookRegistration[]>();
    private sequence = 0;

    add(name: HookNameType, handler: HookHandlerCallable, options: LifecycleHookOptions = {}): this {
        const list = this.hooks.get(name) ?? [];
        const registration: LifecycleHookRegistration = {
            handler,
            priority: normalizePriority(options.priority),
            order: this.sequence++,
            ...(options.name ? { name: options.name } : {}),
            ...(options.origin ? { origin: options.origin } : {}),
        };

        let index = list.length;
        for (let cursor = 0; cursor < list.length; cursor++) {
            if (list[cursor].priority > registration.priority) {
                index = cursor;
                break;
            }
        }
        list.splice(index, 0, registration);
        this.hooks.set(name, list);
        return this;
    }

    remove(name: HookNameType, handler?: HookHandlerCallable): this {
        if (!this.hooks.has(name)) return this;
        if (!handler) {
            this.hooks.delete(name);
            return this;
        }
        const list = this.hooks.get(name)!;
        const idx = list.findIndex((entry) => entry.handler === handler);
        if (idx !== -1) list.splice(idx, 1);
        if (list.length === 0) this.hooks.delete(name);
        else this.hooks.set(name, list);
        return this;
    }

    replace(
        name: HookNameType,
        oldHandler: HookHandlerCallable,
        newHandler: HookHandlerCallable,
        options: LifecycleHookOptions = {},
    ): this {
        const list = this.hooks.get(name);
        if (!list) {
            return this.add(name, newHandler, options);
        }
        const idx = list.findIndex((entry) => entry.handler === oldHandler);
        if (idx === -1) return this.add(name, newHandler, options);

        const previous = list[idx];
        list.splice(idx, 1);
        return this.add(name, newHandler, {
            priority: options.priority ?? previous.priority,
            name: options.name ?? previous.name,
            origin: options.origin ?? previous.origin,
        });
    }

    /**
     * Remplace tous les handlers d'un hook. Utilisé par le HMR quand un
     * artefact exporte une nouvelle version de `onRequest` / `onResponse`.
     */
    replaceAll(name: HookNameType, handler: HookHandlerCallable, options: LifecycleHookOptions = {}): this {
        this.hooks.set(name, []);
        return this.add(name, handler, options);
    }

    has(name: HookNameType): boolean {
        return (this.hooks.get(name)?.length ?? 0) > 0;
    }

    /** True when at least one lifecycle phase has a handler. */
    hasAny(): boolean {
        for (const list of this.hooks.values()) {
            if (list.length > 0) return true;
        }
        return false;
    }

    /** True when a hook already contains this exact handler. */
    hasHandler(name: HookNameType, handler: HookHandlerCallable): boolean {
        return Boolean(this.hooks.get(name)?.some((entry) => entry.handler === handler));
    }

    /** Snapshot used by the manifest, CLI and diagnostics. */
    entries(): Array<LifecycleHookRegistration & { phase: HookNameType }> {
        const output: Array<LifecycleHookRegistration & { phase: HookNameType }> = [];
        for (const [phase, list] of this.hooks) {
            for (const registration of list) output.push({ phase, ...registration });
        }
        return output.sort((left, right) => left.order - right.order);
    }

    clear(): this {
        this.hooks.clear();
        this.sequence = 0;
        return this;
    }

    async run(name: HookNameType, ctx: any): Promise<void> {
        const list = this.hooks.get(name);
        if (!list || list.length === 0) return;

        for (const registration of list) {
            await registration.handler(ctx);
        }
    }
}

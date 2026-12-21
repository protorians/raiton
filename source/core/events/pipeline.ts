import type { EventContextInterface, EventMiddlewareType } from "../../types/events.ts";

/**
 * Deterministic middleware pipeline. Global middlewares run first, then
 * subscriber-specific middlewares, then the terminal handler.
 */
export class EventMiddlewarePipeline {
    private readonly stack: EventMiddlewareType[] = [];

    use(...middlewares: EventMiddlewareType[]): this {
        this.stack.push(...middlewares.filter((middleware) => typeof middleware === "function"));
        return this;
    }

    clear(): void {
        this.stack.length = 0;
    }

    get size(): number {
        return this.stack.length;
    }

    async run(
        context: EventContextInterface<any>,
        terminal: () => Promise<void>,
        extra: EventMiddlewareType[] = [],
    ): Promise<void> {
        const stack = [...this.stack, ...extra];
        let index = -1;
        const dispatch = async (position: number): Promise<void> => {
            if (position <= index) throw new Error("Event middleware called next() more than once");
            index = position;
            const middleware = stack[position];
            if (!middleware) return terminal();
            await middleware(context, () => dispatch(position + 1));
        };
        await dispatch(0);
    }
}

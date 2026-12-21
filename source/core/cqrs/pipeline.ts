import type { CqrsContextInterface, CqrsMiddleware } from "../../types/cqrs.ts";

/**
 * Ordered CQRS middleware pipeline (spec 009). Middlewares run in registration
 * order and may short-circuit by not calling `next`.
 */
export class CqrsPipeline {
    private middlewares: CqrsMiddleware[] = [];

    use(middleware: CqrsMiddleware): this {
        this.middlewares.push(middleware);
        return this;
    }

    replace(middleware: CqrsMiddleware): this {
        const index = this.middlewares.indexOf(middleware);
        if (index >= 0) this.middlewares[index] = middleware;
        return this;
    }

    list(): CqrsMiddleware[] {
        return [...this.middlewares];
    }

    clear(): void {
        this.middlewares = [];
    }

    async execute(context: CqrsContextInterface, handler: () => Promise<any>): Promise<any> {
        let index = -1;
        const stack = this.middlewares;

        const dispatch = async (position: number): Promise<void> => {
            if (position <= index) {
                throw new Error("next() called multiple times in the CQRS pipeline");
            }
            index = position;
            const middleware = stack[position];
            if (!middleware) {
                context.result = await handler();
                return;
            }
            await middleware(context, () => dispatch(position + 1));
        };

        await dispatch(0);
        return context.result;
    }
}

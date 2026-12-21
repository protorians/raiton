import { definePlugin } from "../../../core/plugins/index.ts";
import { ContextInterface, MiddlewareParametersInterface, MiddlewareNextCallable } from "../../../types/index.ts";

export const secureHeaders = definePlugin((scope) => {
    scope.use(async ({ context, next }: MiddlewareParametersInterface) => {
        context.reply.header("X-Content-Type-Options", "nosniff");
        context.reply.header("X-Frame-Options", "DENY");
        context.reply.header("Referrer-Policy", "no-referrer");
        context.reply.header("X-XSS-Protection", "1; mode=block");

        await next();
    });
}, "security-headers");

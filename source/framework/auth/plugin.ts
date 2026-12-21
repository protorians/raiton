import type { PluginInterface } from "../../types/index.ts";
import type { MiddlewareParametersInterface } from "../../types/middleware.ts";
import type { AuthPolicyInterface } from "../../types/auth.ts";
import { definePlugin } from "../../core/plugins/index.ts";
import { AuthManager, authErrorBody } from "../../core/auth/manager.ts";
import { errorPayload, hintFor } from "../errors/catalog.ts";
import { HttpStatus } from "../enums/http-status.enum.ts";
import { Logger } from "@protorians/logger";
import { enterCqrsActor } from "../../core/cqrs/actor.ts";

function challengeFor(challenge?: string | { scheme: string }): string {
    if (!challenge) return "Bearer";
    if (typeof challenge === "string") return challenge;
    return challenge.scheme;
}

/**
 * Apply a route auth policy. Returns `true` when the request may continue.
 * Failures are written through the stable error catalogue and never reach the
 * route handler.
 */
export async function enforceAuthPolicy(context: any, policy: AuthPolicyInterface | undefined): Promise<boolean> {
    if (!policy || policy.public) {
        if (policy?.public) {
            context.state.principal = null;
            enterCqrsActor(null);
        }
        return true;
    }

    const manager = AuthManager.current;
    try {
        await manager.configureFromProject();
        if (!manager.enabled) return true;

        if (manager.sessions && manager.config.session?.csrf) {
            const valid = await manager.sessions.validateCsrf(context);
            if (!valid) {
                context.reply.status(HttpStatus.FORBIDDEN);
                const requestId = context.state?.requestId;
                context.reply.send(
                    errorPayload("FORBIDDEN", {
                        message: "Invalid CSRF token",
                        requestId,
                        hint: "Send the CSRF token in the configured header for mutating requests.",
                    }),
                );
                return false;
            }
        }

        const result = await manager.ensure(context, policy);
        context.state.authResult = result;

        if (result.decision !== "failed") {
            enterCqrsActor(result.principal ?? null);
            return true;
        }

        const requestId = context.state?.requestId;
        if (result.error && (result.reason === "error" || result.reason === "store-unavailable")) {
            Logger.error(
                `[auth] strategy failure request_id=${requestId ?? ""}`,
                (result.error as any)?.message ?? result.error,
            );
            if (result.reason === "store-unavailable") {
                context.reply.status(401);
                context.reply.send(
                    errorPayload("AUTH_STORE_UNAVAILABLE", {
                        requestId,
                        hint: hintFor("AUTH_STORE_UNAVAILABLE"),
                    }),
                );
                return false;
            }
            context.reply.status(HttpStatus.INTERNAL_SERVER_ERROR);
            context.reply.send(
                errorPayload("INTERNAL_SERVER_ERROR", {
                    requestId,
                    hint: hintFor("INTERNAL_SERVER_ERROR"),
                }),
            );
            return false;
        }

        const body = authErrorBody(result);
        const status = body.statusCode;
        if (status === 401 && result.challenge) {
            try {
                context.reply.header("WWW-Authenticate", challengeFor(result.challenge));
            } catch {
                // Mock replies without headers.
            }
        }
        context.reply.status(status);
        context.reply.send(
            errorPayload(body.code, {
                statusCode: status,
                message: body.message,
                requestId,
            }),
        );
        return false;
    } catch (error: any) {
        Logger.error(
            `[auth] configuration or store failure request_id=${context.state?.requestId ?? ""}`,
            error?.message ?? error,
        );
        const requestId = context.state?.requestId;
        if (error?.code === "STRATEGY_INVALID") {
            context.reply.status(HttpStatus.INTERNAL_SERVER_ERROR);
            context.reply.send(
                errorPayload("STRATEGY_INVALID", {
                    requestId,
                    hint: hintFor("STRATEGY_INVALID"),
                }),
            );
            return false;
        }
        context.reply.status(HttpStatus.UNAUTHORIZED);
        context.reply.send(
            errorPayload("AUTH_STORE_UNAVAILABLE", {
                requestId,
                hint: hintFor("AUTH_STORE_UNAVAILABLE"),
            }),
        );
        return false;
    }
}

/**
 * Optional global middleware. The default Application enforces the policy at
 * route resolution (the policy is only known once the route is matched), so
 * this plugin is exposed for custom application implementations.
 */
export const authPlugin = (): PluginInterface =>
    definePlugin((scope) => {
        scope.use(async ({ context, next }: MiddlewareParametersInterface) => {
            const policy = (context.state?.authPolicy ?? context.state?.authMeta) as AuthPolicyInterface | undefined;
            if (!policy) return next();
            const allowed = await enforceAuthPolicy(context, policy);
            if (!allowed) return;
            return next();
        });
    }, "auth");

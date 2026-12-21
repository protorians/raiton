import "reflect-metadata";
import type { AuthPolicyInterface, AuthPrincipal } from "../../types/auth.ts";
import { AuthManager } from "../../core/auth/manager.ts";
import { markPublic, setClassAuthPolicy, setRouteAuthPolicy } from "../../core/auth/metadata.ts";
import { Parametrable } from "../enums/http-parameters.enum.ts";
import { createRouteParametrableDecorator } from "../decorators/parametrable.decorator.ts";
import { Injectable } from "../decorators/injection.decorator.ts";
import { LifetimeEnum } from "@protorians/core";
import { AuthRegistry } from "../../core/auth/registry.ts";
import { Injection } from "../../core/injection/index.ts";
import { extractBearer, extractCookie, extractCustomHeader, extractQuery } from "../../core/auth/passport.adapter.ts";
import type { AuthStrategyType } from "../../types/auth.ts";

export interface AuthenticateOptions {
    /** Strategies tried in order. */
    strategies?: string | string[];
    /** Allow an anonymous principal when no credential is provided. */
    optional?: boolean;
    /** OpenAPI scheme names. */
    schemes?: string[];
    realm?: string;
    schemeStrategy?: string;
}

function normalizeOptions(input?: string | string[] | AuthenticateOptions): Partial<AuthPolicyInterface> {
    if (input === undefined) return { strategies: [] };
    if (typeof input === "string") return { strategies: [input] };
    if (Array.isArray(input)) return { strategies: input };
    const strategies = typeof input.strategies === "string" ? [input.strategies] : (input.strategies ?? []);
    return {
        strategies,
        optional: input.optional,
        schemes: input.schemes,
        realm: input.realm,
        schemeStrategy: input.schemeStrategy,
    };
}

function applyPolicy(target: any, propertyKey: string | undefined, policy: Partial<AuthPolicyInterface>): void {
    if (propertyKey) setRouteAuthPolicy(target, propertyKey, policy);
    else setClassAuthPolicy(target, policy);
}

/**
 * Protect a controller or a route with one or more Passport-compatible
 * strategies. The decision itself runs once in the global auth middleware.
 *
 * @example
 * ```ts
 * @Controllable("/users")
 * @Authenticate("jwt")
 * class UsersController {}
 * ```
 */
export function Authenticate(
    strategiesOrOptions?: string | string[] | AuthenticateOptions,
    maybeOptions: Omit<AuthenticateOptions, "strategies"> = {},
) {
    const direct =
        typeof strategiesOrOptions === "object" && !Array.isArray(strategiesOrOptions)
            ? strategiesOrOptions
            : { ...maybeOptions, strategies: strategiesOrOptions as string | string[] | undefined };
    const policy = normalizeOptions(direct);
    return (target: any, propertyKey?: string) => applyPolicy(target, propertyKey, policy);
}

/** Alias that reads naturally on route methods. */
export function AuthGuard(strategiesOrOptions?: string | string[] | AuthenticateOptions) {
    return Authenticate(strategiesOrOptions);
}

/**
 * Mark a route (or a whole controller) as public. A public route inside a
 * protected controller never inherits the class security requirement.
 */
export function Public() {
    return (target: any, propertyKey?: string) => markPublic(target, propertyKey);
}

/** Require one or more roles. Authentication is implied. */
export function Roles(...roles: string[]) {
    return (target: any, propertyKey?: string) => {
        applyPolicy(target, propertyKey, { roles });
    };
}

/** Require one or more scopes. Authentication is implied. */
export function Scopes(...scopes: string[]) {
    return (target: any, propertyKey?: string) => {
        applyPolicy(target, propertyKey, { scopes });
    };
}

/**
 * Inject the authenticated principal (or `null` on a public/optional route)
 * into a handler argument.
 */
export function CurrentUser(): ParameterDecorator {
    return createRouteParametrableDecorator(Parametrable.CUSTOM, (context: any): AuthPrincipal | null => {
        const cached = context?.state?.auth?.result?.principal;
        if (cached !== undefined) return cached;
        return AuthManager.current.principal(context) ?? null;
    })() as ParameterDecorator;
}

/**
 * Run a callback on logout. Applications usually expose it on `POST /logout`.
 */
export async function logout(context: any): Promise<void> {
    const manager = AuthManager.current;
    await manager.configureFromProject();
    await manager.sessions?.logout(context);
    context.state.auth = undefined;
    context.state.principal = null;
}

export interface AuthStrategyArtifactOptions {
    enabled?: boolean;
    order?: number;
    header?: string;
    query?: string;
    cookie?: string;
    scheme?: string;
    challenge?: string;
}

/**
 * Register an artifact-declared strategy. The class is a DI singleton that may
 * implement `extract`/`authenticate`, or simply `verify(credential, context)`.
 * A redeclared name replaces the previous strategy without duplication (HMR).
 */
export function AuthStrategy(
    name: string,
    type: AuthStrategyType = "custom",
    options: AuthStrategyArtifactOptions = {},
) {
    return (target: any) => {
        Injectable(LifetimeEnum.SINGLETON, name)(target);

        const extract = (context: any) => {
            switch (type) {
                case "api-key":
                    return (
                        extractCustomHeader(context, options.header ?? "x-api-key") ??
                        (options.query ? extractQuery(context, options.query) : undefined)
                    );
                case "jwt":
                case "bearer":
                    return (
                        extractBearer(context, options.header ?? "authorization") ??
                        (options.query ? extractQuery(context, options.query) : undefined)
                    );
                case "session":
                    return options.cookie ? extractCookie(context, options.cookie) : undefined;
                case "local":
                    return undefined;
                default:
                    return options.header
                        ? extractCustomHeader(context, options.header)
                        : options.query
                          ? extractQuery(context, options.query)
                          : undefined;
            }
        };

        const strategy = {
            name,
            type,
            enabled: options.enabled !== false,
            order: options.order,
            challenge: () => options.challenge ?? (type === "api-key" ? "ApiKey" : "Bearer"),
            extract,
            async authenticate(context: any, credential: any) {
                const instance: any = Injection.get(name);
                if (!instance) return { success: false, reason: "error" as const };
                try {
                    if (typeof instance.authenticate === "function") {
                        return await instance.authenticate(context, credential);
                    }
                    if (typeof instance.verify === "function") {
                        const result = await instance.verify(credential.token ?? credential, context);
                        if (!result) return { success: false, reason: "invalid" as const };
                        if (typeof result === "object" && "success" in result) return result;
                        return { success: true, principal: { ...result, strategy: name } };
                    }
                    return { success: false, reason: "error" as const };
                } catch (error) {
                    return { success: false, reason: "error" as const, error };
                }
            },
        };

        if (AuthRegistry.has(name)) AuthRegistry.replace(strategy as any);
        else AuthRegistry.register(strategy as any);
    };
}

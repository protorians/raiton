import "reflect-metadata";
import type {AuthPolicyInterface} from "../../types/auth.ts";

/**
 * Route-level authentication policy metadata.
 *
 * Decorators only record intent; the decision is made once by the global
 * middleware. This keeps decorator order irrelevant and guarantees that the
 * handler is never executed before a principal exists.
 */
export const AUTH_POLICY_METADATA = Symbol.for("raiton:auth:policy");
export const AUTH_PUBLIC_METADATA = Symbol.for("raiton:auth:public");

export interface AuthPolicyMetadata extends AuthPolicyInterface {
    /** Decorator declared at class level. */
    scope?: "class";
}

function read(target: any, propertyKey?: string): AuthPolicyMetadata | undefined {
    if (!target) return undefined;
    return propertyKey
        ? Reflect.getMetadata(AUTH_POLICY_METADATA, target, propertyKey)
        : Reflect.getMetadata(AUTH_POLICY_METADATA, target);
}

function write(target: any, patch: Partial<AuthPolicyMetadata>, propertyKey?: string): AuthPolicyMetadata {
    const current = read(target, propertyKey) ?? {strategies: []};
    const merged: AuthPolicyMetadata = {
        ...current,
        ...patch,
        strategies: patch.strategies ?? current.strategies ?? [],
        roles: patch.roles ?? current.roles,
        scopes: patch.scopes ?? current.scopes,
        public: patch.public ?? current.public,
    };
    if (propertyKey) {
        Reflect.defineMetadata(AUTH_POLICY_METADATA, merged, target, propertyKey);
    } else {
        Reflect.defineMetadata(AUTH_POLICY_METADATA, merged, target);
    }
    return merged;
}

export function setClassAuthPolicy(target: any, policy: Partial<AuthPolicyMetadata>): void {
    write(target, {...policy, scope: "class"});
    if (target?.prototype) write(target.prototype, {...policy, scope: "class"});
}

export function setRouteAuthPolicy(target: any, propertyKey: string, policy: Partial<AuthPolicyMetadata>): void {
    write(target, policy, propertyKey);
}

export function markPublic(target: any, propertyKey?: string): void {
    if (propertyKey) {
        Reflect.defineMetadata(AUTH_PUBLIC_METADATA, true, target, propertyKey);
        write(target, {public: true}, propertyKey);
        return;
    }
    Reflect.defineMetadata(AUTH_PUBLIC_METADATA, true, target);
    write(target, {public: true});
    if (target?.prototype) {
        Reflect.defineMetadata(AUTH_PUBLIC_METADATA, true, target.prototype);
        write(target.prototype, {public: true});
    }
}

function unique(values: Array<string | undefined>): string[] {
    return [...new Set(values.filter((value): value is string => typeof value === "string" && value.length > 0))];
}

/**
 * Merge class and method policies. Method strategies replace class strategies;
 * an empty method list inherits the class list. Roles and scopes accumulate.
 */
export function resolveAuthPolicy(
    controllerClass: any,
    propertyKey?: string,
): AuthPolicyInterface | undefined {
    const classTarget = controllerClass?.prototype ?? controllerClass;
    const classPolicy = read(classTarget) ?? read(controllerClass);
    const methodTarget = controllerClass?.prototype;
    const methodPolicy = propertyKey && methodTarget ? read(methodTarget, propertyKey) : undefined;

    const publicRoute = Boolean(
        classPolicy?.public
        || methodPolicy?.public
        || (methodTarget && propertyKey && Reflect.getMetadata(AUTH_PUBLIC_METADATA, methodTarget, propertyKey))
        || read(classTarget)?.public
    );

    if (!classPolicy && !methodPolicy && !publicRoute) return undefined;

    const strategies = unique([
        ...(methodPolicy?.strategies ?? []),
        ...(classPolicy?.strategies ?? []),
    ]);
    const roles = unique([
        ...(classPolicy?.roles ?? []),
        ...(methodPolicy?.roles ?? []),
    ]);
    const scopes = unique([
        ...(classPolicy?.scopes ?? []),
        ...(methodPolicy?.scopes ?? []),
    ]);

    return {
        strategies,
        optional: Boolean(methodPolicy?.optional ?? classPolicy?.optional),
        public: publicRoute || undefined,
        roles: roles.length ? roles : undefined,
        scopes: scopes.length ? scopes : undefined,
        schemes: unique([
            ...(methodPolicy?.schemes ?? []),
            ...(classPolicy?.schemes ?? []),
        ]),
        realm: methodPolicy?.realm ?? classPolicy?.realm,
        schemeStrategy: methodPolicy?.schemeStrategy ?? classPolicy?.schemeStrategy,
    };
}

export function clearAuthMetadata(target: any, propertyKey?: string): void {
    if (propertyKey) {
        Reflect.deleteMetadata(AUTH_POLICY_METADATA, target, propertyKey);
        Reflect.deleteMetadata(AUTH_PUBLIC_METADATA, target, propertyKey);
        return;
    }
    Reflect.deleteMetadata(AUTH_POLICY_METADATA, target);
    Reflect.deleteMetadata(AUTH_PUBLIC_METADATA, target);
}

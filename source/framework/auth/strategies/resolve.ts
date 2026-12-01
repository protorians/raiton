import {Injection} from "../../../core/injection/index.ts";
import type {AuthVerifyCallable} from "../../../types/auth.ts";

/**
 * Resolve a verifier declared as an inline function or a container token.
 * Resolution is lazy: an application may register its verifier after the
 * strategy is created during configuration.
 */
export function resolveVerifier<T = any>(reference: string | AuthVerifyCallable | undefined): AuthVerifyCallable<T> | undefined {
    if (typeof reference === "function") return reference as AuthVerifyCallable<T>;
    if (typeof reference !== "string" || !reference.trim()) return undefined;

    return async (payload: T, context: any) => {
        if (!Injection.has(reference)) {
            throw new Error(
                `Authentication verifier "${reference}" is not registered. ` +
                `Register it with @Injectable() or provide an inline verify function.`,
            );
        }
        const instance: any = Injection.get(reference);
        if (!instance) {
            throw new Error(`Authentication verifier "${reference}" could not be resolved.`);
        }
        if (typeof instance === "function") return instance(payload, context);
        if (typeof instance.verify === "function") return instance.verify(payload, context);
        if (typeof instance.authenticate === "function") return instance.authenticate(payload, context);
        throw new Error(
            `Authentication verifier "${reference}" must expose verify(payload, context).`,
        );
    };
}

/** Read an environment secret, refusing an empty value. */
export function readSecret(envName: string | undefined, strategy: string, field: string): string {
    if (!envName) {
        throw new Error(`Authentication strategy "${strategy}" requires ${field} to name an environment variable.`);
    }
    const value = process.env[envName];
    if (!value || !value.trim()) {
        throw new Error(
            `Authentication strategy "${strategy}" requires the environment variable "${envName}" (${field}). ` +
            `Define it before starting the application.`,
        );
    }
    return value;
}

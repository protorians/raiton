import type {
    AuthCredential,
    AuthRequestContext,
    AuthStrategyDefinition,
    AuthStrategyInterface,
    AuthStrategyResult,
} from "../../../types/auth.ts";
import {resolveVerifier} from "./resolve.ts";

function readBody(context: AuthRequestContext): Record<string, any> {
    const body: any = context.req?.body;
    if (!body) return {};
    if (typeof body === "object") return body;
    if (typeof body === "string") {
        try {
            return JSON.parse(body);
        } catch {
            return {};
        }
    }
    return {};
}

/**
 * Local (username/password) strategy. The password verifier is pluggable: the
 * framework never imposes bcrypt, argon2 or any other hashing algorithm.
 */
export function createLocalStrategy(
    name: string,
    definition: AuthStrategyDefinition,
): AuthStrategyInterface {
    const usernameField = definition.usernameField ?? "username";
    const passwordField = definition.passwordField ?? "password";

    return {
        name,
        type: "local",
        enabled: definition.enabled !== false,
        order: definition.order,
        challenge: () => `Basic realm="${definition.header ?? "raiton"}"`,
        extract(context: AuthRequestContext): AuthCredential | undefined {
            const body = readBody(context);
            const username = body[usernameField];
            const password = body[passwordField];
            if (username === undefined || password === undefined) return undefined;
            return {
                kind: "header",
                scheme: "Basic",
                token: String(password),
                source: "body",
                data: {[usernameField]: String(username), [passwordField]: String(password)},
            };
        },
        async authenticate(context, credential): Promise<AuthStrategyResult> {
            const verifier = resolveVerifier(definition.verify);
            if (!verifier) {
                return {
                    success: false,
                    reason: "error",
                    error: new Error(
                        `Local strategy "${name}" requires a password verifier ` +
                        `(auth.strategies.${name}.verify).`,
                    ),
                };
            }
            try {
                const payload = {
                    username: (credential.data?.[usernameField] as string) ?? "",
                    password: (credential.data?.[passwordField] as string) ?? credential.token ?? "",
                };
                const result = await verifier(payload, context as any);
                if (!result) return {success: false, reason: "invalid"};
                if (typeof result === "object" && "success" in (result as any)) {
                    return result as AuthStrategyResult;
                }
                return {success: true, principal: {...(result as any), strategy: name}};
            } catch (error: any) {
                return {success: false, reason: "invalid", error};
            }
        },
    };
}

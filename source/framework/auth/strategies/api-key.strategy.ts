import type {
    AuthCredential,
    AuthRequestContext,
    AuthStrategyDefinition,
    AuthStrategyInterface,
    AuthStrategyResult,
} from "../../../types/auth.ts";
import {extractCustomHeader, extractQuery} from "../../../core/auth/passport.adapter.ts";
import {resolveVerifier} from "./resolve.ts";

/**
 * API key strategy. The key is read from a configurable header or an
 * explicitly allowed query parameter (never both by default).
 */
export function createApiKeyStrategy(
    name: string,
    definition: AuthStrategyDefinition,
): AuthStrategyInterface {
    const header = definition.header ?? "x-api-key";
    const verifier = resolveVerifier(definition.verify);
    const accepted = new Set(definition.keys ?? []);

    return {
        name,
        type: "api-key",
        enabled: definition.enabled !== false,
        order: definition.order,
        challenge: () => "ApiKey",
        extract: (context: AuthRequestContext): AuthCredential | undefined =>
            extractCustomHeader(context, header)
            ?? (definition.query ? extractQuery(context, definition.query) : undefined),
        async authenticate(context, credential): Promise<AuthStrategyResult> {
            if (!credential.token) return {success: false, reason: "missing"};
            try {
                if (verifier) {
                    const result = await verifier(credential.token, context as any);
                    if (!result) return {success: false, reason: "invalid"};
                    if (typeof result === "object" && "success" in (result as any)) {
                        return result as AuthStrategyResult;
                    }
                    return {success: true, principal: {...(result as any), strategy: name}};
                }
                if (!accepted.size) {
                    return {
                        success: false,
                        reason: "error",
                        error: new Error(
                            `API key strategy "${name}" declares no verifier and no accepted keys.`,
                        ),
                    };
                }
                if (!accepted.has(credential.token)) return {success: false, reason: "invalid"};
                return {
                    success: true,
                    principal: {
                        id: `api-key:${credential.token.slice(0, 8)}`,
                        strategy: name,
                        attributes: {},
                        roles: [],
                        scopes: [],
                    },
                };
            } catch (error: any) {
                return {success: false, reason: "error", error};
            }
        },
    };
}

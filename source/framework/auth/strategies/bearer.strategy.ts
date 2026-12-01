import type {
    AuthRequestContext,
    AuthStrategyDefinition,
    AuthStrategyInterface,
    AuthStrategyResult,
} from "../../../types/auth.ts";
import {extractBearer, extractQuery} from "../../../core/auth/passport.adapter.ts";
import {resolveVerifier} from "./resolve.ts";

/**
 * Opaque bearer token strategy. Verification is always delegated to the
 * application; the framework never implies a token format.
 */
export function createBearerStrategy(
    name: string,
    definition: AuthStrategyDefinition,
): AuthStrategyInterface {
    const verifier = resolveVerifier(definition.verify);
    const header = definition.header ?? "authorization";

    return {
        name,
        type: "bearer",
        enabled: definition.enabled !== false,
        order: definition.order,
        challenge: () => `Bearer realm="${definition.header ?? "raiton"}"`,
        extract: (context: AuthRequestContext) =>
            extractBearer(context, header)
            ?? (definition.query ? extractQuery(context, definition.query) : undefined),
        async authenticate(context, credential): Promise<AuthStrategyResult> {
            if (!credential.token) return {success: false, reason: "missing"};
            if (!verifier) {
                return {
                    success: false,
                    reason: "error",
                    error: new Error(
                        `Bearer strategy "${name}" requires an inline verify function ` +
                        `or a registered verifier token.`,
                    ),
                };
            }
            try {
                const result = await verifier(credential.token, context as any);
                if (!result) return {success: false, reason: "invalid"};
                if (typeof result === "object" && "success" in (result as any)) {
                    return result as AuthStrategyResult;
                }
                return {success: true, principal: {...(result as any), strategy: name}};
            } catch (error: any) {
                return {success: false, reason: "error", error};
            }
        },
    };
}

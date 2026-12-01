import type {AuthStrategyDefinition, AuthStrategyInterface} from "../../../types/auth.ts";
import {createJwtStrategy} from "./jwt.strategy.ts";
import {createBearerStrategy} from "./bearer.strategy.ts";
import {createApiKeyStrategy} from "./api-key.strategy.ts";
import {createLocalStrategy} from "./local.strategy.ts";
import {createOAuth2Strategy} from "./oauth2.strategy.ts";

export * from "./jwt.strategy.ts";
export * from "./bearer.strategy.ts";
export * from "./api-key.strategy.ts";
export * from "./local.strategy.ts";
export * from "./oauth2.strategy.ts";
export * from "./session.strategy.ts";
export {resolveVerifier, readSecret} from "./resolve.ts";

function requireField(name: string, definition: AuthStrategyDefinition, field: keyof AuthStrategyDefinition): void {
    const value = definition[field];
    if (value === undefined || value === null || value === "") {
        throw new Error(
            `Authentication strategy "${name}" (${definition.type}) requires "${String(field)}". ` +
            `See the authentication recipe in the documentation.`,
        );
    }
}

/**
 * Create a built-in strategy from a validated configuration entry. Optional
 * dependencies are loaded by the strategy itself, never by this factory.
 */
export async function createStrategy(
    name: string,
    definition: AuthStrategyDefinition,
): Promise<AuthStrategyInterface> {
    if (!definition.type) {
        throw new Error(`Authentication strategy "${name}" must declare a type.`);
    }

    switch (definition.type) {
        case "jwt": {
            if (!definition.verify) {
                const hasJwks = Boolean(definition.jwksUrl ?? definition.jwksUrlEnv);
                const secretEnv = definition.secretEnv ?? "AUTH_JWT_SECRET";
                if (!hasJwks && !process.env[secretEnv]) {
                    throw new Error(
                        `JWT strategy "${name}" requires either jwksUrl/jwksUrlEnv ` +
                        `or the environment variable "${secretEnv}".`,
                    );
                }
            }
            return createJwtStrategy(name, definition);
        }
        case "bearer": {
            if (!definition.verify) {
                throw new Error(`Bearer strategy "${name}" requires a verify function or token.`);
            }
            return createBearerStrategy(name, definition);
        }
        case "api-key": {
            if (!definition.verify && !definition.keys?.length) {
                throw new Error(
                    `API key strategy "${name}" requires a verifier or an explicit keys list.`,
                );
            }
            return createApiKeyStrategy(name, definition);
        }
        case "local": {
            if (!definition.verify) {
                throw new Error(`Local strategy "${name}" requires a password verifier.`);
            }
            return createLocalStrategy(name, definition);
        }
        case "oauth2":
        case "oidc": {
            if (!definition.verify) {
                throw new Error(`OAuth2/OIDC strategy "${name}" requires a verify function.`);
            }
            requireField(name, definition, "authorizationUrl");
            requireField(name, definition, "tokenUrl");
            requireField(name, definition, "clientIdEnv");
            requireField(name, definition, "clientSecretEnv");
            return createOAuth2Strategy(name, definition);
        }
        case "session":
            throw new Error(
                `Session strategy "${name}" is registered automatically by auth.session; ` +
                `remove it from auth.strategies.`,
            );
        default:
            throw new Error(
                `Unknown authentication strategy type "${(definition as any).type}" for "${name}". ` +
                `Use jwt, bearer, api-key, local, oauth2 or oidc.`,
            );
    }
}

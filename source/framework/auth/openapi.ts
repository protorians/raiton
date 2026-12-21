import type { AuthConfigInterface, AuthPolicyInterface } from "../../types/auth.ts";
import { AuthRegistry } from "../../core/auth/registry.ts";

export interface OpenApiSecurityScheme {
    type: "http" | "apiKey" | "oauth2" | "openIdConnect";
    description?: string;
    scheme?: string;
    bearerFormat?: string;
    in?: "header" | "query" | "cookie";
    name?: string;
    flows?: any;
    openIdConnectUrl?: string;
}

function schemeNameFor(strategyName: string, type: string): string {
    switch (type) {
        case "jwt":
            return "bearerAuth";
        case "bearer":
            return "bearerAuth";
        case "api-key":
            return "apiKey";
        case "local":
            return "basicAuth";
        case "oauth2":
            return "oauth2";
        case "oidc":
            return "openIdConnect";
        case "session":
            return "cookieAuth";
        default:
            return strategyName;
    }
}

/**
 * Derive OpenAPI security schemes from the configured strategies. Secrets are
 * never read here: only public scheme metadata is emitted.
 */
export function buildSecuritySchemes(config: AuthConfigInterface): Record<string, OpenApiSecurityScheme> {
    const schemes: Record<string, OpenApiSecurityScheme> = {};
    if (!config.enabled) return schemes;

    for (const [name, definition] of Object.entries(config.strategies ?? {})) {
        if (definition.enabled === false) continue;
        const schemeName = schemeNameFor(name, definition.type).replace(/[^A-Za-z0-9_.-]/g, "_");
        if (schemes[schemeName]) continue;

        switch (definition.type) {
            case "jwt":
            case "bearer":
                schemes[schemeName] = {
                    type: "http",
                    scheme: "bearer",
                    ...(definition.type === "jwt" ? { bearerFormat: "JWT" } : {}),
                    description: "Bearer token authentication",
                };
                break;
            case "api-key":
                schemes[schemeName] = {
                    type: "apiKey",
                    in: definition.query ? "query" : "header",
                    name: definition.query ?? definition.header ?? "x-api-key",
                };
                break;
            case "local":
                schemes[schemeName] = {
                    type: "http",
                    scheme: "basic",
                    description: "Username and password authentication",
                };
                break;
            case "oauth2":
            case "oidc":
                schemes[schemeName] =
                    definition.type === "oidc" && definition.authorizationUrl
                        ? {
                              type: "openIdConnect",
                              openIdConnectUrl: definition.authorizationUrl,
                          }
                        : {
                              type: "oauth2",
                              flows: {
                                  authorizationCode: {
                                      authorizationUrl: definition.authorizationUrl ?? "",
                                      tokenUrl: definition.tokenUrl ?? "",
                                      scopes: Object.fromEntries(
                                          (definition.scopes ?? []).map((scope) => [scope, scope]),
                                      ),
                                  },
                              },
                          };
                break;
            default:
                break;
        }
    }

    if (config.session?.enabled) {
        schemes.cookieAuth = {
            type: "apiKey",
            in: "cookie",
            name: config.session.cookie?.name ?? "raiton.sid",
        };
    }

    return schemes;
}

export function securitySchemeForStrategy(strategyName: string, config?: AuthConfigInterface): string {
    const strategy = AuthRegistry.get(strategyName);
    if (strategy) return schemeNameFor(strategyName, strategy.type);
    const definition = config?.strategies?.[strategyName];
    if (definition) return schemeNameFor(strategyName, definition.type);
    return schemeNameFor(strategyName, "custom");
}

/**
 * Convert a route policy into OpenAPI security requirements. A public
 * operation returns an empty list and must not inherit class requirements.
 */
export function authSecurityRequirements(
    policy: AuthPolicyInterface | undefined,
    config: AuthConfigInterface,
): Array<Record<string, string[]>> {
    if (!policy || policy.public) return [];
    const names = policy.schemes?.length
        ? policy.schemes
        : (policy.strategies.length
              ? policy.strategies
              : config.defaultStrategy
                ? [config.defaultStrategy]
                : Object.keys(config.strategies ?? {})
          ).map((strategy) => securitySchemeForStrategy(strategy, config));

    if (!names.length) return [];
    const scheme = names[0];
    return [{ [scheme]: policy.scopes ?? [] }];
}

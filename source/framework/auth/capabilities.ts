/** Authentication runtime capability matrix (spec 006 FR-032). */
export const AUTH_CAPABILITIES = {
    jwt: true,
    jwks: true,
    bearer: true,
    apiKey: true,
    local: true,
    oauth2: true,
    oidc: true,
    sessionMemoryStore: true,
    sessionRedisStore: true,
    csrf: true,
    /** Passport is an optional application dependency, never bundled here. */
    passportStrategies: true,
} as const;

export type AuthCapability = keyof typeof AUTH_CAPABILITIES;

export function authSupports(capability: AuthCapability): boolean {
    return AUTH_CAPABILITIES[capability] === true;
}

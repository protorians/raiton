import type {
    AuthCredential,
    AuthRequestContext,
    AuthStrategyDefinition,
    AuthStrategyInterface,
    AuthStrategyResult,
} from "../../../types/auth.ts";
import { extractBearer } from "../../../core/auth/passport.adapter.ts";
import { base64UrlDecodeBytes, decodeJson, verifyHmac, verifyJwkSignature } from "../crypto.ts";
import { readSecret, resolveVerifier } from "./resolve.ts";
import { httpFetch } from "../../http/session.ts";

interface JwkSet {
    keys: JsonWebKey[];
}

interface JwtPayload {
    sub?: string;
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    iat?: number;
    roles?: string[];
    scopes?: string | string[];
    [key: string]: any;
}

function headerValue(value: string | string[] | undefined, name: string): string | undefined {
    if (value === undefined) return undefined;
    return Array.isArray(value) ? value[0] : value;
}

function audienceMatches(audience: string | string[] | undefined, expected: string | string[] | undefined): boolean {
    if (!expected) return true;
    if (!audience) return false;
    const expectedList = Array.isArray(expected) ? expected : [expected];
    const audienceList = Array.isArray(audience) ? audience : [audience];
    return expectedList.some((value) => audienceList.includes(value));
}

/**
 * JWT / JWKS strategy. Supports HMAC secrets and asymmetric JWKS keys without
 * a hard dependency on `jsonwebtoken` or `jose`.
 */
export function createJwtStrategy(name: string, definition: AuthStrategyDefinition): AuthStrategyInterface {
    let jwksCache: { keys: JsonWebKey[]; fetchedAt: number } | undefined;
    let jwksLoading: Promise<JsonWebKey[]> | undefined;
    const verifier = resolveVerifier(definition.verify);
    const header = definition.header ?? "authorization";

    const jwksUrl = () =>
        definition.jwksUrl ?? (definition.jwksUrlEnv ? process.env[definition.jwksUrlEnv] : undefined);

    async function loadJwks(): Promise<JsonWebKey[]> {
        const url = jwksUrl();
        if (!url) return [];
        const ttl = Math.max(1_000, (definition.clockToleranceSec ?? 60) * 1000 * 5);
        if (jwksCache && Date.now() - jwksCache.fetchedAt < ttl) return jwksCache.keys;
        if (jwksLoading) return jwksLoading;

        jwksLoading = (async () => {
            try {
                const response = await httpFetch(url, { headers: { accept: "application/json" } });
                if (!response.ok) {
                    throw new Error(`JWKS endpoint responded ${response.status}`);
                }
                const body = (await response.json()) as JwkSet;
                const keys = Array.isArray(body?.keys) ? body.keys : [];
                jwksCache = { keys, fetchedAt: Date.now() };
                return keys;
            } finally {
                jwksLoading = undefined;
            }
        })();

        return jwksLoading;
    }

    async function verifyToken(token: string): Promise<AuthStrategyResult> {
        const parts = token.split(".");
        if (parts.length !== 3) return { success: false, reason: "malformed" };

        let headerJson: any;
        let payload: JwtPayload;
        try {
            headerJson = decodeJson(parts[0]);
            payload = decodeJson<JwtPayload>(parts[1]);
        } catch {
            return { success: false, reason: "malformed" };
        }

        const algorithm = headerJson?.alg;
        if (!algorithm || algorithm === "none") {
            return { success: false, reason: "invalid" };
        }
        const allowed = definition.algorithms ?? [algorithm];
        if (!allowed.includes(algorithm)) {
            return { success: false, reason: "invalid" };
        }

        const signature = base64UrlDecodeBytes(parts[2]);
        const signedData = `${parts[0]}.${parts[1]}`;
        let valid = false;

        if (algorithm.startsWith("HS")) {
            const secret = readSecret(definition.secretEnv ?? "AUTH_JWT_SECRET", name, "secretEnv");
            valid = await verifyHmac(algorithm as any, secret, signedData, signature);
        } else {
            const keys = await loadJwks();
            const kid = headerJson?.kid;
            const candidates = kid ? keys.filter((key) => (key as any).kid === kid) : keys;
            for (const key of candidates) {
                try {
                    if (await verifyJwkSignature(algorithm, key, signedData, signature)) {
                        valid = true;
                        break;
                    }
                } catch {
                    // Try the next candidate key (rotation).
                }
            }
        }

        if (!valid) return { success: false, reason: "signature" };

        const now = Math.floor(Date.now() / 1000);
        const tolerance = definition.clockToleranceSec ?? 0;
        if (typeof payload.exp === "number" && now - tolerance >= payload.exp) {
            return { success: false, reason: "expired" };
        }
        if (typeof payload.nbf === "number" && now + tolerance < payload.nbf) {
            return { success: false, reason: "invalid" };
        }
        if (definition.issuer && payload.iss !== definition.issuer) {
            return { success: false, reason: "issuer" };
        }
        if (!audienceMatches(payload.aud, definition.audience)) {
            return { success: false, reason: "audience" };
        }

        const principal = {
            id: String(payload.sub ?? payload.id ?? payload.email ?? ""),
            strategy: name,
            attributes: payload,
            roles: Array.isArray(payload.roles) ? payload.roles : undefined,
            scopes: Array.isArray(payload.scopes)
                ? payload.scopes
                : typeof payload.scopes === "string"
                  ? payload.scopes.split(" ")
                  : undefined,
            raw: payload,
        };

        if (!principal.id) return { success: false, reason: "invalid" };
        return { success: true, principal };
    }

    return {
        name,
        type: definition.type === "jwt" ? "jwt" : "bearer",
        enabled: definition.enabled !== false,
        order: definition.order,
        challenge: () => `Bearer realm="${definition.header ?? "raiton"}"`,
        extract: (context: AuthRequestContext): AuthCredential | undefined => extractBearer(context, header),
        async authenticate(context, credential) {
            if (!credential.token) return { success: false, reason: "missing" };
            try {
                if (verifier) {
                    const result = await verifier(credential.token, context as any);
                    if (!result) return { success: false, reason: "invalid" };
                    if (typeof result === "object" && "success" in (result as any)) {
                        return result as AuthStrategyResult;
                    }
                    return {
                        success: true,
                        principal: { ...(result as any), strategy: name },
                    };
                }
                return verifyToken(credential.token);
            } catch (error: any) {
                return {
                    success: false,
                    reason: error?.message?.includes("environment variable") ? "error" : "invalid",
                    error,
                };
            }
        },
    };
}

export { headerValue };

import type {
    AuthCredential,
    AuthRequestContext,
    AuthStrategyDefinition,
    AuthStrategyInterface,
    AuthStrategyResult,
} from "../../../types/auth.ts";
import { readQuery } from "../../../core/auth/passport.adapter.ts";
import { pkceChallenge, randomToken } from "../crypto.ts";
import { httpFetch } from "../../http/session.ts";

interface OAuthStateRecord {
    state: string;
    verifier: string;
    createdAt: number;
    redirectUrl?: string;
}

const states = new Map<string, OAuthStateRecord>();

function pruneStates(ttlMs: number): void {
    const now = Date.now();
    for (const [key, record] of states) {
        if (now - record.createdAt > ttlMs) states.delete(key);
    }
}

/**
 * OAuth2/OIDC strategy (spec 006 FR-005/FR-006, US2).
 *
 * The authorization URL is explicit: the application calls `redirect(ctx)`
 * from its login route. The callback is verified here (state + PKCE), then the
 * application verifier turns the provider profile into a principal.
 */
export function createOAuth2Strategy(name: string, definition: AuthStrategyDefinition): AuthStrategyInterface {
    const stateTtlMs = Math.max(1_000, (definition.stateTtlSec ?? 600) * 1000);
    const usePkce = definition.pkce !== false;

    function baseUrl(context: AuthRequestContext): string {
        const configured = definition.redirectUrl;
        if (configured) return configured;
        try {
            return new URL(context.req?.url ?? "/", "http://localhost").toString();
        } catch {
            return "/";
        }
    }

    function authorizationUrlFor(context: AuthRequestContext): { url: string; state: string; verifier: string } {
        const clientId = definition.clientIdEnv ? process.env[definition.clientIdEnv] : undefined;
        if (!definition.authorizationUrl || !clientId) {
            throw new Error(
                `OAuth2 strategy "${name}" requires authorizationUrl and ` +
                    `clientIdEnv pointing to a defined environment variable.`,
            );
        }
        const state = randomToken(24);
        const verifier = randomToken(48);
        states.set(state, {
            state,
            verifier,
            createdAt: Date.now(),
            redirectUrl: definition.redirectUrl,
        });
        pruneStates(stateTtlMs);

        const url = new URL(definition.authorizationUrl);
        url.searchParams.set("response_type", "code");
        url.searchParams.set("client_id", clientId);
        url.searchParams.set("redirect_uri", baseUrl(context));
        url.searchParams.set("state", state);
        if (definition.scopes?.length) url.searchParams.set("scope", definition.scopes.join(" "));
        if (usePkce) {
            // The challenge is derived asynchronously; callers use redirect().
            (url as any).__verifier = verifier;
        }
        return { url: url.toString(), state, verifier };
    }

    async function exchange(code: string, redirectUri: string, verifier?: string): Promise<any> {
        if (!definition.tokenUrl) {
            throw new Error(`OAuth2 strategy "${name}" requires tokenUrl.`);
        }
        const clientId = definition.clientIdEnv ? process.env[definition.clientIdEnv] : undefined;
        const clientSecret = definition.clientSecretEnv ? process.env[definition.clientSecretEnv] : undefined;
        if (!clientId || !clientSecret) {
            throw new Error(`OAuth2 strategy "${name}" requires clientIdEnv and clientSecretEnv.`);
        }
        const body = new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: redirectUri,
            client_id: clientId,
            client_secret: clientSecret,
        });
        if (usePkce && verifier) body.set("code_verifier", verifier);
        const response = await httpFetch(definition.tokenUrl, {
            method: "POST",
            headers: {
                "content-type": "application/x-www-form-urlencoded",
                accept: "application/json",
            },
            body,
        });
        if (!response.ok) {
            throw new Error(`OAuth2 token endpoint responded ${response.status}`);
        }
        return response.json();
    }

    async function fetchProfile(accessToken: string): Promise<any> {
        if (!definition.userInfoUrl) return {};
        const response = await httpFetch(definition.userInfoUrl, {
            headers: {
                authorization: `Bearer ${accessToken}`,
                accept: "application/json",
            },
        });
        if (!response.ok) {
            throw new Error(`OAuth2 userinfo endpoint responded ${response.status}`);
        }
        return response.json();
    }

    return {
        name,
        type: definition.type === "oidc" ? "oidc" : "oauth2",
        enabled: definition.enabled !== false,
        order: definition.order,
        challenge: () => `Bearer realm="raiton"`,

        extract(context: AuthRequestContext): AuthCredential | undefined {
            const code = readQuery(context, "code");
            const state = readQuery(context, "state");
            if (!code) return undefined;
            return {
                kind: "oauth2-redirect",
                token: code,
                source: "query",
                data: { state, ...(readQuery(context, "error") ? { error: readQuery(context, "error") } : {}) },
            };
        },

        async redirect(context: AuthRequestContext): Promise<{ url: string; state: string }> {
            const generated = authorizationUrlFor(context);
            if (usePkce) {
                const url = new URL(generated.url);
                const challenge = await pkceChallenge(generated.verifier);
                url.searchParams.set("code_challenge", challenge);
                url.searchParams.set("code_challenge_method", "S256");
                return { url: url.toString(), state: generated.state };
            }
            return { url: generated.url, state: generated.state };
        },

        async authenticate(context, credential): Promise<AuthStrategyResult> {
            if (!credential.data?.state) {
                return { success: false, reason: "invalid", message: "Missing OAuth state" };
            }
            if (credential.data.error) {
                return { success: false, reason: "invalid", message: String(credential.data.error) };
            }
            const state = String(credential.data.state);
            const record = states.get(state);
            if (!record || Date.now() - record.createdAt > stateTtlMs) {
                states.delete(state);
                return { success: false, reason: "invalid", message: "Expired or unknown OAuth state" };
            }
            // Single use: a replayed callback can never succeed.
            states.delete(state);

            try {
                const token = await exchange(
                    credential.token!,
                    record.redirectUrl ?? baseUrl(context),
                    record.verifier,
                );
                const profile = await fetchProfile(token.access_token);
                const verifier = typeof definition.verify === "function" ? definition.verify : undefined;
                if (!verifier) {
                    return {
                        success: false,
                        reason: "error",
                        error: new Error(`OAuth2 strategy "${name}" requires a verify function.`),
                    };
                }
                const principal = await verifier({ ...profile, tokens: token, provider: name }, context as any);
                if (!principal) return { success: false, reason: "invalid" };
                if (typeof principal === "object" && "success" in (principal as any)) {
                    return principal as AuthStrategyResult;
                }
                return { success: true, principal: { ...(principal as any), strategy: name } };
            } catch (error: any) {
                return { success: false, reason: "invalid", error };
            }
        },
    };
}

export function clearOAuthStates(): void {
    states.clear();
}

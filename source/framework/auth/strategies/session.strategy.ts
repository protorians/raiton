import type {
    AuthCredential,
    AuthRequestContext,
    AuthStrategyInterface,
    AuthStrategyResult,
} from "../../../types/auth.ts";
import { readCookie } from "../../../core/auth/passport.adapter.ts";
import type { AuthSessionManager } from "../session.ts";

/**
 * Session strategy (spec 006 FR-016..FR-021). It is registered automatically
 * when `auth.session.enabled` is true and restores the principal from the
 * signed cookie before any other bearer strategy is tried.
 */
export function createSessionStrategy(sessions: AuthSessionManager): AuthStrategyInterface {
    const name = "session";

    return {
        name,
        type: "session",
        enabled: true,
        order: -1000,
        challenge: () => `Cookie realm="raiton"`,
        extract(context: AuthRequestContext): AuthCredential | undefined {
            const raw = readCookie(context, sessions.cookie.name);
            return raw ? { kind: "session", token: raw, source: sessions.cookie.name } : undefined;
        },
        async authenticate(context): Promise<AuthStrategyResult> {
            try {
                const session = await sessions.restore(context);
                if (!session) {
                    return { success: false, reason: "expired" };
                }
                context.state.authSessionId = session.id;
                context.state.csrfToken = session.csrfToken;
                return {
                    success: true,
                    principal: {
                        ...session.principal,
                        strategy: name,
                        sessionId: session.id,
                    },
                };
            } catch (error: any) {
                return { success: false, reason: "store-unavailable", error };
            }
        },
    };
}

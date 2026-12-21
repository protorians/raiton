import { Logger } from "@protorians/logger";
import type {
    AuthConfigInterface,
    AuthContextInterface,
    AuthDecision,
    AuthEventPayloadInterface,
    AuthFailureReason,
    AuthMetricsInterface,
    AuthPolicyInterface,
    AuthPrincipal,
    AuthRequestContext,
    AuthStrategyDefinition,
    AuthStrategyInterface,
    AuthStrategyResult,
} from "../../types/auth.ts";
import { AuthRegistry } from "./registry.ts";
import { authFailureMessage, AUTH_ERROR_CODES, AuthError } from "./errors.ts";
import { formatChallenge, onceDone } from "./passport.adapter.ts";
import { metrics } from "../../framework/observability/metrics.ts";
import { RaitonConfig } from "../config/config.ts";

export interface AuthResult extends AuthContextInterface {
    /** HTTP status the middleware should use when the decision failed. */
    statusCode?: number;
    /** Stable public error code. */
    code?: string;
}

type AuthEventListener = (event: AuthEventPayloadInterface) => void;

function policyKey(policy: AuthPolicyInterface): string {
    return [
        policy.strategies.join(","),
        policy.optional ? "optional" : "required",
        policy.public ? "public" : "protected",
    ].join("|");
}

function normalizeResult(
    result: AuthStrategyResult | AuthPrincipal | null | false | undefined,
    strategy: string,
): AuthStrategyResult {
    if (result === undefined || result === null || result === false) {
        return { success: false, reason: "invalid" };
    }
    if (typeof result === "object" && "success" in (result as any)) {
        const candidate = result as AuthStrategyResult;
        if (!candidate.success) return candidate;
        return {
            ...candidate,
            principal: {
                ...(candidate.principal as any),
                strategy: (candidate.principal as any)?.strategy ?? strategy,
            },
        };
    }
    const principal = result as AuthPrincipal;
    return {
        success: true,
        principal: { ...principal, strategy: principal.strategy ?? strategy },
    };
}

export class AuthManager {
    private static _instance: AuthManager | null = null;

    private _config: AuthConfigInterface = { enabled: false };
    private _configured = false;
    private _configuring?: Promise<void>;
    private _sessions?: import("../../framework/auth/session.ts").AuthSessionManager;
    private _listeners = new Set<AuthEventListener>();
    private _metrics: AuthMetricsInterface = { attempts: 0, successes: 0, failures: 0, byStrategy: {} };
    private _now: () => number = () => Date.now();

    static get current(): AuthManager {
        if (!this._instance) this._instance = new AuthManager();
        return this._instance;
    }

    static reset(): void {
        AuthRegistry.clear();
        AuthManager._instance = null;
    }

    get config(): AuthConfigInterface {
        return this._config;
    }

    get enabled(): boolean {
        return this._config.enabled === true;
    }

    get sessions(): import("../../framework/auth/session.ts").AuthSessionManager | undefined {
        return this._sessions;
    }

    get metrics(): AuthMetricsInterface {
        return this._metrics;
    }

    /** Injectable clock for deterministic tests. */
    setClock(now: () => number): this {
        this._now = now;
        return this;
    }

    now(): number {
        return this._now();
    }

    configure(config: AuthConfigInterface): this {
        this._config = { ...this._config, ...config };
        this._configured = true;
        return this;
    }

    async configureFromProject(force = false): Promise<void> {
        if (this._configured && !force) return;
        if (this._configuring) return this._configuring;

        this._configuring = (async () => {
            const config = (RaitonConfig.get("auth") ?? {}) as AuthConfigInterface;
            this._config = {
                enabled: false,
                challenge: "bearer",
                ...config,
            };

            if (!this._config.enabled) {
                this._configured = true;
                return;
            }

            const { createStrategy } = await import("../../framework/auth/strategies/index.ts");
            const definitions = config.strategies ?? {};
            const ordered = Object.entries(definitions).sort(
                ([, left], [, right]) => (left.order ?? 0) - (right.order ?? 0),
            );

            for (const [name, definition] of ordered) {
                if (!definition || typeof definition !== "object") {
                    throw new AuthError(
                        AUTH_ERROR_CODES.STRATEGY_INVALID,
                        `Authentication strategy "${name}" must be an object.`,
                        500,
                        { strategy: name, field: "strategies" },
                    );
                }
                const strategy = await createStrategy(name, definition);
                if (AuthRegistry.has(strategy.name)) AuthRegistry.replace(strategy);
                else AuthRegistry.register(strategy);
            }

            if (config.session?.enabled) {
                const { createSessionManager } = await import("../../framework/auth/session.ts");
                this._sessions = await createSessionManager(config.session, this._now);
                const sessionStrategy = await (
                    await import("../../framework/auth/strategies/session.strategy.ts")
                ).createSessionStrategy(this._sessions);
                if (!AuthRegistry.has(sessionStrategy.name)) {
                    AuthRegistry.register(sessionStrategy);
                }
            }

            this._configured = true;
            this.validateConfiguration();
        })();

        try {
            await this._configuring;
        } finally {
            this._configuring = undefined;
        }
    }

    /** Fail fast with a stable code, field and corrective action. */
    validateConfiguration(): void {
        if (!this.enabled) return;
        const defaultStrategy = this._config.defaultStrategy;
        if (defaultStrategy && !AuthRegistry.has(defaultStrategy)) {
            throw new AuthError(
                AUTH_ERROR_CODES.STRATEGY_INVALID,
                `Default authentication strategy "${defaultStrategy}" is not registered. ` +
                    `Add it to auth.strategies or remove auth.defaultStrategy.`,
                500,
                { strategy: defaultStrategy, field: "auth.defaultStrategy" },
            );
        }
        for (const [name, definition] of Object.entries(this._config.strategies ?? {})) {
            if (definition.enabled === false) continue;
            if (!AuthRegistry.has(name)) {
                throw new AuthError(
                    AUTH_ERROR_CODES.STRATEGY_INVALID,
                    `Authentication strategy "${name}" could not be created.`,
                    500,
                    { strategy: name, field: `auth.strategies.${name}` },
                );
            }
        }
    }

    register(strategy: AuthStrategyInterface): this {
        if (AuthRegistry.has(strategy.name)) AuthRegistry.replace(strategy);
        else AuthRegistry.register(strategy);
        return this;
    }

    attachSessions(sessions: import("../../framework/auth/session.ts").AuthSessionManager | undefined): this {
        this._sessions = sessions;
        return this;
    }

    /** Test/HMR helper: drop every strategy, configuration and cached session. */
    reset(): this {
        AuthRegistry.clear();
        this._configured = false;
        this._config = { enabled: false };
        this._sessions = undefined;
        this._metrics = { attempts: 0, successes: 0, failures: 0, byStrategy: {} };
        return this;
    }

    async reloadFromProject(): Promise<void> {
        this.reset();
        await this.configureFromProject(true);
    }

    unregister(name: string): this {
        AuthRegistry.remove(name);
        return this;
    }

    onEvent(listener: AuthEventListener): () => void {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    resolveStrategyNames(policy: AuthPolicyInterface): string[] {
        const declared = policy.strategies.length ? policy.strategies : [];
        if (declared.length) return declared;
        if (this._config.defaultStrategy) return [this._config.defaultStrategy];
        return AuthRegistry.list().map((strategy) => strategy.name);
    }

    challengeFor(names: string[], fallback: string = "Bearer"): string {
        const challenges = names.map((name) => AuthRegistry.get(name)?.challenge() ?? fallback);
        return formatChallenge(challenges, fallback);
    }

    /**
     * Run the authentication decision at most once per request. The result is
     * cached in `ctx.state.auth` and never recomputed for the same policy.
     */
    async authenticate(context: AuthRequestContext, policy: AuthPolicyInterface): Promise<AuthResult> {
        if (!this.enabled) {
            return this.anonymous(context, policy);
        }

        const key = policyKey(policy);
        const cached = context.state?.auth;
        if (cached && cached.resolved && cached.policyKey === key) {
            return cached.result;
        }

        if (policy.public) {
            const result = this.anonymous(context, policy);
            contactCache(context, key, result);
            return result;
        }

        const names = this.resolveStrategyNames(policy);
        if (this._sessions && !names.includes("session")) names.unshift("session");
        const challenges: Array<string | import("../../types/auth.ts").AuthChallenge | undefined> = [];
        let lastReason: AuthFailureReason = "missing";
        let sawCredential = false;
        let unexpected: unknown;

        for (const name of names) {
            const strategy = AuthRegistry.get(name);
            if (!strategy || !strategy.enabled) continue;
            challenges.push(strategy.challenge());

            let credential;
            try {
                credential = await strategy.extract(context);
            } catch (error) {
                unexpected = error;
                continue;
            }
            if (!credential) continue;
            sawCredential = true;

            const started = performance.now();
            try {
                const raw = await strategy.authenticate(context, credential);
                const result = normalizeResult(raw, strategy.name);
                this.record(strategy.name, result.success);
                if (result.success && result.principal) {
                    const principal = await this.finalizePrincipal(result.principal, context, policy);
                    const auth = this.authenticated(context, policy, principal, strategy.name, result.challenge);
                    contactCache(context, key, auth);
                    return auth;
                }
                lastReason = result.reason ?? "invalid";
                if (result.challenge) challenges.push(result.challenge);
            } catch (error: any) {
                this.record(strategy.name, false);
                unexpected = error;
                lastReason =
                    error instanceof AuthError
                        ? ((error.details?.reason as AuthFailureReason) ?? "invalid")
                        : "invalid";
                if (error instanceof AuthError && error.code === AUTH_ERROR_CODES.AUTH_STORE_UNAVAILABLE) {
                    lastReason = "store-unavailable";
                }
            } finally {
                this.recordDuration(strategy.name, performance.now() - started);
            }
        }

        if (!sawCredential && policy.optional) {
            const result = this.anonymous(context, policy);
            contactCache(context, key, result);
            return result;
        }

        if (unexpected && !(unexpected instanceof AuthError)) {
            Logger.error(
                `[auth] strategy failure request_id=${context.state?.requestId ?? ""}`,
                (unexpected as any)?.message ?? unexpected,
            );
        }

        const failed: AuthResult = {
            decision: "failed",
            principal: null,
            strategy: null,
            reason: lastReason,
            challenge: formatChallenge(challenges, this.defaultChallenge()),
            optional: Boolean(policy.optional),
            request: context,
            resolved: true,
            statusCode: 401,
            code:
                lastReason === "store-unavailable"
                    ? AUTH_ERROR_CODES.AUTH_STORE_UNAVAILABLE
                    : AUTH_ERROR_CODES.UNAUTHENTICATED,
            error: unexpected,
        };
        this.emit(context, {
            strategy: names[0] ?? "anonymous",
            decision: "failed",
            reason: lastReason,
        });
        contactCache(context, key, failed);
        return failed;
    }

    /**
     * Perform a role/scope check after authentication. A missing principal is a
     * `401`; an authenticated principal without the required attribute is a
     * `403` whose message never reveals other principals' attributes.
     */
    async authorize(context: AuthRequestContext, policy: AuthPolicyInterface, result: AuthResult): Promise<AuthResult> {
        if (policy.public) return result;
        const roles = policy.roles ?? [];
        const scopes = policy.scopes ?? [];
        if (!roles.length && !scopes.length) return result;

        if (!result.principal) {
            if (result.decision === "failed") return result;
            return {
                ...result,
                decision: "failed",
                reason: "missing",
                statusCode: 401,
                code: AUTH_ERROR_CODES.UNAUTHENTICATED,
                challenge: result.challenge ?? this.defaultChallenge(),
            };
        }

        const rolesSource = this._config.roles?.source ?? "roles";
        const scopesSource = this._config.scopes?.source ?? "scopes";
        const principalRoles = this.readList(result.principal, rolesSource, this._config.roles?.match);
        const principalScopes = this.readList(result.principal, scopesSource, this._config.scopes?.match);

        const roleOkay = roles.every((role) =>
            principalRoles.includes(this.normalize(role, this._config.roles?.match)),
        );
        const scopeOkay = scopes.every((scope) =>
            principalScopes.includes(this.normalize(scope, this._config.scopes?.match)),
        );

        if (roleOkay && scopeOkay) return result;

        this.emit(context, {
            strategy: result.strategy ?? "principal",
            decision: "failed",
            reason: "insufficient",
            principalId: result.principal.id,
        });
        return {
            ...result,
            decision: "failed",
            reason: "insufficient",
            statusCode: 403,
            code: AUTH_ERROR_CODES.FORBIDDEN,
            challenge: undefined,
        };
    }

    /** Ensure a principal exists for role/scope checks on a route. */
    async ensure(context: AuthRequestContext, policy: AuthPolicyInterface): Promise<AuthResult> {
        const result = await this.authenticate(context, policy);
        return this.authorize(context, policy, result);
    }

    principal(context: AuthRequestContext): AuthPrincipal | null {
        return (context.state?.auth?.result?.principal ?? context.state?.principal ?? null) as AuthPrincipal | null;
    }

    private anonymous(context: AuthRequestContext, policy: AuthPolicyInterface): AuthResult {
        return {
            decision: policy.optional ? "optional" : "anonymous",
            principal: null,
            strategy: null,
            optional: Boolean(policy.optional || policy.public),
            request: context,
            resolved: true,
        };
    }

    private authenticated(
        context: AuthRequestContext,
        policy: AuthPolicyInterface,
        principal: AuthPrincipal,
        strategy: string,
        challenge?: string | import("../../types/auth.ts").AuthChallenge,
    ): AuthResult {
        this.emit(context, {
            strategy,
            decision: "authenticated",
            principalId: principal.id,
            sessionId: principal.sessionId,
        });
        context.state.principal = principal;
        return {
            decision: "authenticated",
            principal,
            strategy,
            challenge,
            optional: Boolean(policy.optional),
            request: context,
            resolved: true,
            sessionId: principal.sessionId,
        };
    }

    private async finalizePrincipal(
        principal: AuthPrincipal,
        context: AuthRequestContext,
        policy: AuthPolicyInterface,
    ): Promise<AuthPrincipal> {
        if (!this._sessions || policy.public) return principal;
        const existing = context.state?.authSessionId as string | undefined;
        const session = await this._sessions.ensure(existing, principal, context);
        if (!session) return principal;
        return { ...principal, sessionId: session.id };
    }

    private readList(
        principal: AuthPrincipal,
        source: string,
        match: "exact" | "case-insensitive" = "exact",
    ): string[] {
        const raw = source in principal ? (principal as any)[source] : principal.attributes?.[source];
        const values = Array.isArray(raw)
            ? raw
            : typeof raw === "string"
              ? raw.split(this._config.scopes?.separator ?? " ")
              : [];
        return values
            .filter((value): value is string => typeof value === "string" && value.length > 0)
            .map((value) => this.normalize(value, match));
    }

    private normalize(value: string, match: "exact" | "case-insensitive" = "exact"): string {
        return match === "case-insensitive" ? value.toLowerCase() : value;
    }

    private defaultChallenge(): string {
        const mode = this._config.challenge ?? "bearer";
        if (mode === "none") return "";
        if (mode === "basic") return `Basic realm="${this._config.realm ?? "raiton"}"`;
        return formatChallenge([
            {
                scheme: "Bearer",
                realm: this._config.realm ?? "raiton",
            },
        ]);
    }

    private record(strategy: string, success: boolean): void {
        this._metrics.attempts += 1;
        if (success) this._metrics.successes += 1;
        else this._metrics.failures += 1;
        const bucket = this._metrics.byStrategy[strategy] ?? { success: 0, failure: 0 };
        if (success) bucket.success += 1;
        else bucket.failure += 1;
        this._metrics.byStrategy[strategy] = bucket;

        if (RaitonConfig.getObservability().mode !== "off") {
            metrics.increment("auth_attempts_total", {
                strategy,
                result: success ? "success" : "failure",
            });
        }
    }

    private recordDuration(strategy: string, durationMs: number): void {
        if (RaitonConfig.getObservability().mode === "off") return;
        metrics.observe("auth_duration_seconds", durationMs / 1000, { strategy });
    }

    private emit(context: AuthRequestContext, event: Omit<AuthEventPayloadInterface, "requestId">): void {
        const payload: AuthEventPayloadInterface = {
            ...event,
            requestId: context.state?.requestId,
        };
        for (const listener of this._listeners) {
            try {
                listener(payload);
            } catch {
                // Observers never break an authentication decision.
            }
        }
    }
}

function contactCache(context: AuthRequestContext, key: string, result: AuthResult): void {
    if (!context.state) context.state = {};
    context.state.auth = { policyKey: key, resolved: true, result };
    context.state.principal = result.principal ?? null;
}

/** Build a stable, public explanation for a failed result. */
export function authErrorBody(result: AuthResult) {
    if (result.reason === "insufficient") {
        return {
            code: AUTH_ERROR_CODES.FORBIDDEN,
            statusCode: 403,
            message: authFailureMessage(result.reason),
        };
    }
    return {
        code: result.code ?? AUTH_ERROR_CODES.UNAUTHENTICATED,
        statusCode: result.statusCode ?? 401,
        message: authFailureMessage(result.reason),
    };
}

export const authManager = AuthManager.current;

/** Passport-style `done` helper kept exported for custom strategies. */
export { onceDone };

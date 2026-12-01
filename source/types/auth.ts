/**
 * Authentication primitives (spec 006).
 *
 * Every type here is opt-in: importing this module does not load Passport,
 * a JWT library, a session store or a network client. Strategies are resolved
 * lazily by the authentication manager.
 */
import type {ContextInterface} from "./core.ts";
import type {MiddlewareCallable} from "./middleware.ts";
import type {ConstructorType} from "./contruct.ts";

export type AuthStrategyType =
    | "jwt"
    | "bearer"
    | "local"
    | "api-key"
    | "oauth2"
    | "oidc"
    | "session"
    | "custom";

export type AuthCredentialKind =
    | "bearer"
    | "cookie"
    | "header"
    | "query"
    | "session"
    | "oauth2-redirect"
    | "none";

export type AuthFailureReason =
    | "missing"
    | "invalid"
    | "expired"
    | "malformed"
    | "audience"
    | "signature"
    | "issuer"
    | "store-unavailable"
    | "insufficient"
    | "error";

export type AuthDecision =
    | "anonymous"
    | "authenticated"
    | "optional"
    | "failed";

export interface AuthCredential {
    /** Stable extractor that produced the credential. */
    kind: AuthCredentialKind;
    /** Raw token, password, cookie value or API key. Never logged. */
    token?: string;
    /** Authorization scheme (`Bearer`, `Basic`, custom). */
    scheme?: string;
    /** Header or cookie name that carried the credential. */
    source?: string;
    /** Extra extractor data (OAuth callback parameters, local username). */
    data?: Record<string, unknown>;
}

export interface AuthPrincipal<TAttributes = Record<string, any>> {
    /** Stable, public identity. */
    id: string;
    /** Name of the strategy that produced the principal. */
    strategy: string;
    /** Public attributes safe to expose to the application. */
    attributes?: TAttributes;
    roles?: string[];
    scopes?: string[];
    /** Session id, when the principal was restored from a session. */
    sessionId?: string;
    /** Raw verifier output kept out of documentation and logs. */
    raw?: unknown;
}

export interface AuthChallenge {
    scheme: string;
    realm?: string;
    error?: string;
    description?: string;
    parameters?: Record<string, string>;
}

export interface AuthStrategyResult<TPrincipal = any> {
    success: boolean;
    principal?: TPrincipal;
    reason?: AuthFailureReason;
    message?: string;
    challenge?: string | AuthChallenge;
    /** Original error, kept for correlation and logs, never public. */
    error?: unknown;
}

export type AuthVerifyCallable<TPayload = any, TPrincipal = any> = ((
    payload: TPayload,
    context: AuthRequestContext,
) => Promise<TPrincipal | null | false | AuthStrategyResult<TPrincipal>> | TPrincipal | null | false | AuthStrategyResult<TPrincipal>);

export type AuthCredentialExtractor = (
    context: AuthRequestContext,
) => AuthCredential | undefined | Promise<AuthCredential | undefined>;

export interface AuthStrategyInterface<TPayload = any, TPrincipal = any> {
    readonly name: string;
    readonly type: AuthStrategyType;
    readonly enabled: boolean;
    /** Ordering hint; lower runs first. */
    readonly order?: number;
    /** Return the challenge advertised in `WWW-Authenticate`. */
    challenge(context?: AuthRequestContext): string | AuthChallenge | undefined;
    /** Extract the credential from the request, without side effects. */
    extract(context: AuthRequestContext): AuthCredential | undefined | Promise<AuthCredential | undefined>;
    /** Verify the credential and return a principal. */
    authenticate(
        context: AuthRequestContext,
        credential: AuthCredential,
    ): Promise<AuthStrategyResult<TPrincipal>>;
    /** Optional hook used by OAuth2/OIDC redirects. */
    redirect?(context: AuthRequestContext): Promise<unknown> | unknown;
    /** Optional callback hook used by OAuth2/OIDC. */
    callback?(context: AuthRequestContext): Promise<AuthStrategyResult<TPrincipal>> | AuthStrategyResult<TPrincipal>;
}

export interface AuthStrategyDefinition {
    type: AuthStrategyType;
    enabled?: boolean;
    order?: number;
    /** Header, cookie or query parameter used by the extractor. */
    header?: string;
    query?: string;
    /** Environment variable holding a signing secret. */
    secretEnv?: string;
    /** Environment variable holding a JWKS URL. */
    jwksUrlEnv?: string;
    jwksUrl?: string;
    issuer?: string;
    audience?: string | string[];
    algorithms?: string[];
    clockToleranceSec?: number;
    cookie?: {name?: string; secretEnv?: string};
    /**
     * Container token or callable verifying the credential. Built-in strategies
     * accept either an inline function or a registered verifier name.
     */
    verify?: string | AuthVerifyCallable;
    /** Local strategy credentials fields. */
    usernameField?: string;
    passwordField?: string;
    /** OAuth2/OIDC. */
    authorizationUrl?: string;
    tokenUrl?: string;
    userInfoUrl?: string;
    clientIdEnv?: string;
    clientSecretEnv?: string;
    redirectUrl?: string;
    scopes?: string[];
    pkce?: boolean;
    stateTtlSec?: number;
    /** API key accepted values (development only; prefer a verifier). */
    keys?: string[];
    /** Session strategy id, when restored from the session store. */
    sessionStrategy?: string;
}

export interface AuthConfigInterface {
    /** Defaults to `false`: nothing is allocated on the hot path. */
    enabled?: boolean;
    /** Strategy tried first when a route does not declare one. */
    defaultStrategy?: string;
    /** Ordered fallback list for routes that do not declare strategies. */
    strategies?: Record<string, AuthStrategyDefinition>;
    /** Default challenge mode. @default 'bearer' */
    challenge?: "bearer" | "basic" | "none";
    session?: AuthSessionConfigInterface;
    roles?: {
        /** Principal field holding roles. @default 'roles' */
        source?: string;
        /** Role comparison. @default 'exact' */
        match?: "exact" | "case-insensitive";
    };
    scopes?: {
        /** Principal field holding scopes. @default 'scopes' */
        source?: string;
        /** Separator used when scopes are encoded as a string. @default ' ' */
        separator?: string;
        match?: "exact" | "case-insensitive";
    };
    /** Password verifier token for the local strategy. */
    passwordVerifier?: string;
    /** Advertised in OpenAPI and `WWW-Authenticate`. */
    realm?: string;
}

export interface AuthCookieConfigInterface {
    name?: string;
    /** Environment variable holding the signing secret. */
    secretEnv?: string;
    httpOnly?: boolean;
    secure?: boolean | "auto";
    sameSite?: "lax" | "strict" | "none" | boolean;
    path?: string;
    domain?: string;
    maxAgeSec?: number;
}

export interface AuthSessionConfigInterface {
    enabled?: boolean;
    /** @default 'memory' */
    store?: "memory" | "redis" | "custom" | string | AuthSessionStoreInterface;
    /** Container token or store instance. */
    storeToken?: string;
    cookie?: AuthCookieConfigInterface;
    /** Rotate the session id on every request or privilege elevation. @default true */
    rotate?: boolean;
    rotateEverySec?: number;
    ttlSec?: number;
    /** Bind the session to the CSRF mechanism. @default true */
    csrf?: boolean;
    csrfHeader?: string;
    csrfCookie?: string;
}

export interface AuthPolicyInterface {
    /** Strategies tried in order. */
    strategies: string[];
    /** Optional authentication: missing credentials are allowed. */
    optional?: boolean;
    /** Route is public: no credential is required. */
    public?: boolean;
    roles?: string[];
    scopes?: string[];
    /** OpenAPI security scheme names; derived from strategies when omitted. */
    schemes?: string[];
    /** Realm override for this route. */
    realm?: string;
    /** Strategy used for the OpenAPI requirement. */
    schemeStrategy?: string;
}

export interface AuthContextInterface {
    /** Decision for the current request. */
    decision: AuthDecision;
    principal: AuthPrincipal | null;
    strategy: string | null;
    reason?: AuthFailureReason;
    challenge?: string | AuthChallenge;
    optional: boolean;
    /** Original request context. */
    request: AuthRequestContext;
    /** Error used for the 500 path; never serialized. */
    error?: unknown;
    /** Set once the decision ran, so a request never authenticates twice. */
    resolved: boolean;
    /** Session id when sessions are enabled. */
    sessionId?: string;
    /** CSRF token paired with the session. */
    csrfToken?: string;
}

export type AuthRequestContext = ContextInterface & {
    params?: Record<string, any>;
    state: Record<string, any>;
};

export interface AuthSessionInterface {
    id: string;
    principal: AuthPrincipal;
    createdAt: number;
    lastUsedAt: number;
    rotatedAt: number;
    expiresAt: number;
    csrfToken?: string;
    data?: Record<string, unknown>;
}

export interface AuthSessionStoreInterface {
    readonly name: string;
    get(id: string): Promise<AuthSessionInterface | undefined>;
    set(session: AuthSessionInterface): Promise<void>;
    delete(id: string): Promise<void>;
    touch?(session: AuthSessionInterface): Promise<void>;
    clear?(): Promise<void>;
    available?(): Promise<boolean>;
}

export interface AuthEventPayloadInterface {
    requestId?: string;
    strategy: string;
    decision: AuthDecision;
    reason?: AuthFailureReason;
    principalId?: string;
    sessionId?: string;
}

export interface AuthMetricsInterface {
    attempts: number;
    successes: number;
    failures: number;
    byStrategy: Record<string, {success: number; failure: number}>;
}

export interface AuthStrategyMetadataInterface {
    /** Stable name declared by the strategy. */
    name: string;
    type: AuthStrategyType;
    options?: Partial<AuthStrategyDefinition>;
}

export interface AuthRegistryEntryInterface {
    strategy: AuthStrategyInterface;
    construct?: ConstructorType;
    file?: string;
    order: number;
    enabled: boolean;
}

export interface AuthHarnessOptionsInterface {
    strategies?: Array<AuthStrategyInterface | ConstructorType>;
    config?: Partial<AuthConfigInterface>;
    /** Injected clock for deterministic expiration tests. */
    now?: () => number;
}

export interface AuthHarnessInterface {
    manager: import("../core/auth/manager.ts").AuthManager;
    session: import("../framework/auth/session.ts").AuthSessionManager;
    register(strategy: AuthStrategyInterface): void;
    request(headers?: Record<string, string>, url?: string): AuthRequestContext;
    authenticate(
        policy?: AuthPolicyInterface,
        headers?: Record<string, string>,
    ): Promise<AuthContextInterface>;
    reset(): Promise<void>;
}

/** Middleware factory used by the global auth plugin. */
export type AuthMiddlewareFactory = () => MiddlewareCallable;

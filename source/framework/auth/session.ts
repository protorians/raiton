import type {
    AuthCookieConfigInterface,
    AuthPrincipal,
    AuthRequestContext,
    AuthSessionConfigInterface,
    AuthSessionInterface,
    AuthSessionStoreInterface,
} from "../../types/auth.ts";
import { CsrfUtil } from "../utilities/csrf.util.ts";
import { hmacSign, randomToken, constantTimeEqual, base64UrlEncode } from "./crypto.ts";
import { readCookie } from "../../core/auth/passport.adapter.ts";
import { Injection } from "../../core/injection/index.ts";

export interface SessionCookieOptions {
    name: string;
    secret: string;
    httpOnly: boolean;
    secure: boolean;
    sameSite: "lax" | "strict" | "none";
    path: string;
    domain?: string;
    maxAgeSec: number;
}

function readEnv(name: string | undefined, label: string): string {
    if (!name) {
        throw new Error(
            `Session configuration requires ${label}. ` +
                `Set auth.session.cookie.secretEnv to an environment variable name.`,
        );
    }
    const value = process.env[name];
    if (!value || !value.trim()) {
        throw new Error(`Session cookie signing requires the environment variable "${name}" (${label}).`);
    }
    return value;
}

export class MemorySessionStore implements AuthSessionStoreInterface {
    readonly name = "memory";
    private sessions = new Map<string, AuthSessionInterface>();
    private readonly now: () => number;

    constructor(now: () => number = () => Date.now()) {
        this.now = now;
    }

    async get(id: string): Promise<AuthSessionInterface | undefined> {
        const session = this.sessions.get(id);
        if (!session) return undefined;
        if (session.expiresAt <= this.now()) {
            this.sessions.delete(id);
            return undefined;
        }
        return session;
    }

    async set(session: AuthSessionInterface): Promise<void> {
        this.sessions.set(session.id, session);
    }

    async delete(id: string): Promise<void> {
        this.sessions.delete(id);
    }

    async touch(session: AuthSessionInterface): Promise<void> {
        this.sessions.set(session.id, session);
    }

    async clear(): Promise<void> {
        this.sessions.clear();
    }

    async available(): Promise<boolean> {
        return true;
    }
}

/**
 * Redis-backed session store. The Redis client is loaded lazily from the
 * application's optional dependency, so an application without sessions (or
 * using the memory store) never opens a connection.
 */
export class RedisSessionStore implements AuthSessionStoreInterface {
    readonly name = "redis";
    private client: any;
    private connecting?: Promise<void>;
    private readonly urlEnv: string;
    private readonly prefix: string;

    constructor(options: { urlEnv?: string; prefix?: string } = {}) {
        this.urlEnv = options.urlEnv ?? "REDIS_URL";
        this.prefix = options.prefix ?? "raiton:auth:session:";
    }

    private async connect(): Promise<void> {
        if (this.client) return;
        if (this.connecting) return this.connecting;
        this.connecting = (async () => {
            const url = process.env[this.urlEnv];
            if (!url) {
                throw new Error(`Session store "redis" requires the environment variable "${this.urlEnv}".`);
            }
            let module: any;
            try {
                const ioredis = "ioredis";
                const redis = "redis";
                module = await import(ioredis).catch(() => import(redis));
            } catch {
                throw new Error(
                    `Session store "redis" requires the optional "ioredis" or "redis" package. ` +
                        `Install one, or use auth.session.store "memory" in development.`,
                );
            }
            const Redis = module?.default ?? module?.createClient ?? module;
            if (typeof module?.createClient === "function") {
                this.client = module.createClient({ url });
                await this.client.connect();
            } else {
                this.client = new Redis(url);
            }
        })();

        try {
            await this.connecting;
        } finally {
            this.connecting = undefined;
        }
    }

    async get(id: string): Promise<AuthSessionInterface | undefined> {
        await this.connect();
        const raw = await this.client.get(`${this.prefix}${id}`);
        if (!raw) return undefined;
        try {
            return JSON.parse(raw) as AuthSessionInterface;
        } catch {
            return undefined;
        }
    }

    async set(session: AuthSessionInterface): Promise<void> {
        await this.connect();
        const ttl = Math.max(1, Math.ceil((session.expiresAt - Date.now()) / 1000));
        await this.client.set(`${this.prefix}${session.id}`, JSON.stringify(session), "EX", ttl);
    }

    async delete(id: string): Promise<void> {
        await this.connect();
        await this.client.del(`${this.prefix}${id}`);
    }

    async available(): Promise<boolean> {
        try {
            await this.connect();
            return true;
        } catch {
            return false;
        }
    }
}

export class AuthSessionManager {
    readonly store: AuthSessionStoreInterface;
    readonly cookie: SessionCookieOptions;
    readonly config: AuthSessionConfigInterface & {
        ttlSec: number;
        rotate: boolean;
        rotateEverySec: number;
        csrf: boolean;
        csrfHeader: string;
        csrfCookie: string;
    };
    private readonly now: () => number;

    constructor(
        config: AuthSessionConfigInterface,
        store: AuthSessionStoreInterface,
        now: () => number = () => Date.now(),
    ) {
        const cookie = config.cookie ?? {};
        this.now = now;
        this.store = store;
        this.cookie = {
            name: cookie.name ?? "raiton.sid",
            secret: readEnv(cookie.secretEnv ?? "AUTH_SESSION_SECRET", "auth.session.cookie.secretEnv"),
            httpOnly: cookie.httpOnly !== false,
            secure:
                cookie.secure === "auto" || cookie.secure === undefined
                    ? process.env.NODE_ENV === "production"
                    : cookie.secure === true,
            sameSite: typeof cookie.sameSite === "string" ? cookie.sameSite : "lax",
            path: cookie.path ?? "/",
            ...(cookie.domain ? { domain: cookie.domain } : {}),
            maxAgeSec: cookie.maxAgeSec ?? config.ttlSec ?? 86_400,
        };
        this.config = {
            ...config,
            ttlSec: config.ttlSec ?? this.cookie.maxAgeSec,
            rotate: config.rotate !== false,
            rotateEverySec: config.rotateEverySec ?? 300,
            csrf: config.csrf !== false,
            csrfHeader: config.csrfHeader ?? "x-csrf-token",
            csrfCookie: config.csrfCookie ?? "_auth_csrf",
        };
    }

    async sign(id: string): Promise<string> {
        const signature = await hmacSign("HS256", this.cookie.secret, id);
        return base64UrlEncode(signature);
    }

    async verify(value: string): Promise<string | undefined> {
        const index = value.lastIndexOf(".");
        if (index <= 0) return undefined;
        const id = value.slice(0, index);
        const signature = value.slice(index + 1);
        const expected = await this.sign(id);
        if (expected.length !== signature.length) return undefined;
        const left = new TextEncoder().encode(expected);
        const right = new TextEncoder().encode(signature);
        return constantTimeEqual(left, right) ? id : undefined;
    }

    async restore(context: AuthRequestContext): Promise<AuthSessionInterface | undefined> {
        const raw = readCookie(context, this.cookie.name);
        if (!raw) return undefined;
        const id = await this.verify(raw);
        if (!id) return undefined;
        try {
            const session = await this.store.get(id);
            if (!session) return undefined;
            if (session.expiresAt <= this.now()) {
                await this.store.delete(id);
                return undefined;
            }
            if (session.csrfToken) {
                try {
                    context.reply.header("X-CSRF-Token", session.csrfToken);
                } catch {
                    // Mock replies without headers.
                }
            }
            return session;
        } catch (error: any) {
            throw new Error(
                `Authentication session store "${this.store.name}" is unavailable: ${error?.message ?? error}`,
            );
        }
    }

    async ensure(
        existingId: string | undefined,
        principal: AuthPrincipal,
        context: AuthRequestContext,
    ): Promise<AuthSessionInterface | undefined> {
        const now = this.now();
        let session: AuthSessionInterface | undefined;

        if (existingId) {
            try {
                session = await this.store.get(existingId);
            } catch (error: any) {
                throw new Error(
                    `Authentication session store "${this.store.name}" is unavailable: ${error?.message ?? error}`,
                );
            }
        }

        if (session && session.principal.id === principal.id && session.expiresAt > now) {
            let rotated = session;
            if (this.config.rotate && now - session.rotatedAt >= this.config.rotateEverySec * 1000) {
                rotated = await this.rotate(session);
            }
            rotated.lastUsedAt = now;
            rotated.expiresAt = now + this.config.ttlSec * 1000;
            rotated.principal = { ...principal, sessionId: rotated.id };
            await this.store.set(rotated);
            await this.writeCookie(context, rotated);
            context.state.authSessionId = rotated.id;
            return rotated;
        }

        if (session) await this.store.delete(session.id);
        const created: AuthSessionInterface = {
            id: randomToken(32),
            principal: { ...principal },
            createdAt: now,
            lastUsedAt: now,
            rotatedAt: now,
            expiresAt: now + this.config.ttlSec * 1000,
            ...(this.config.csrf ? { csrfToken: randomToken(24) } : {}),
        };
        created.principal = { ...principal, sessionId: created.id };
        await this.store.set(created);
        await this.writeCookie(context, created);
        context.state.authSessionId = created.id;
        return created;
    }

    async rotate(session: AuthSessionInterface): Promise<AuthSessionInterface> {
        const now = this.now();
        const rotated: AuthSessionInterface = {
            ...session,
            id: randomToken(32),
            rotatedAt: now,
            lastUsedAt: now,
            expiresAt: now + this.config.ttlSec * 1000,
            ...(this.config.csrf ? { csrfToken: randomToken(24) } : {}),
        };
        rotated.principal = { ...rotated.principal, sessionId: rotated.id };
        await this.store.set(rotated);
        await this.store.delete(session.id);
        return rotated;
    }

    async logout(context: AuthRequestContext): Promise<void> {
        const raw = readCookie(context, this.cookie.name);
        if (raw) {
            const id = await this.verify(raw);
            if (id) await this.store.delete(id).catch(() => undefined);
        }
        context.state.authSessionId = undefined;
        context.reply.header("Set-Cookie", this.serialize("", 0));
        if (this.config.csrf) {
            context.reply.header("X-CSRF-Token", "");
        }
    }

    async validateCsrf(context: AuthRequestContext): Promise<boolean> {
        if (!this.config.csrf) return true;
        const method = String(context.req?.method ?? "GET").toUpperCase();
        if (["GET", "HEAD", "OPTIONS", "TRACE"].includes(method)) return true;

        const raw = readCookie(context, this.cookie.name);
        if (!raw) return true; // stateless route or no session yet
        const id = await this.verify(raw);
        if (!id) return true;
        const session = await this.store.get(id).catch(() => undefined);
        if (!session) return true;

        const provided = (() => {
            const headers: any = context.req?.headers;
            try {
                if (typeof headers?.get === "function") {
                    return (
                        headers.get(this.config.csrfHeader) ??
                        headers.get("x-csrf-token") ??
                        headers.get(this.config.csrfHeader.toLowerCase())
                    );
                }
            } catch {
                // Fallback to object access.
            }
            return (
                headers?.[this.config.csrfHeader] ??
                headers?.["x-csrf-token"] ??
                headers?.[this.config.csrfHeader.toLowerCase()]
            );
        })();

        if (!provided || !session.csrfToken) return false;
        return CsrfUtil.timingSafeEqual(String(provided), session.csrfToken);
    }

    private async writeCookie(context: AuthRequestContext, session: AuthSessionInterface): Promise<void> {
        const value = `${session.id}.${await this.sign(session.id)}`;
        context.reply.header("Set-Cookie", this.serialize(value, this.cookie.maxAgeSec));
        if (this.config.csrf && session.csrfToken) {
            // The token is exposed through a dedicated header (readable by the
            // client) rather than a second Set-Cookie, which some runtimes
            // cannot append through the minimal reply interface.
            context.reply.header("X-CSRF-Token", session.csrfToken);
        }
        context.state.csrfToken = session.csrfToken;
    }

    serialize(value: string, maxAgeSec: number): string {
        const parts = [
            `${this.cookie.name}=${encodeURIComponent(value)}`,
            `Path=${this.cookie.path}`,
            `Max-Age=${maxAgeSec}`,
            `SameSite=${this.cookie.sameSite.charAt(0).toUpperCase() + this.cookie.sameSite.slice(1)}`,
        ];
        if (this.cookie.httpOnly) parts.push("HttpOnly");
        if (this.cookie.secure) parts.push("Secure");
        if (this.cookie.domain) parts.push(`Domain=${this.cookie.domain}`);
        return parts.join("; ");
    }
}

export async function createSessionManager(
    config: AuthSessionConfigInterface,
    now: () => number = () => Date.now(),
): Promise<AuthSessionManager> {
    let store: AuthSessionStoreInterface | undefined;
    const type = config.store ?? "memory";

    if (typeof config.store === "object" && config.store !== null) {
        store = config.store as AuthSessionStoreInterface;
    } else if (type === "memory") {
        store = new MemorySessionStore(now);
    } else if (type === "redis") {
        store = new RedisSessionStore({
            urlEnv: (config as any).urlEnv ?? "REDIS_URL",
            prefix: (config as any).prefix,
        });
    } else if (config.storeToken) {
        if (!Injection.has(config.storeToken)) {
            throw new Error(
                `Session store token "${config.storeToken}" is not registered. ` +
                    `Register it with @Injectable() or use auth.session.store "memory".`,
            );
        }
        store = Injection.get<AuthSessionStoreInterface>(config.storeToken);
    } else {
        throw new Error(`Unknown session store "${type}". Use "memory", "redis" or auth.session.storeToken.`);
    }

    if (!store) {
        throw new Error(`Session store "${type}" could not be resolved.`);
    }
    return new AuthSessionManager(config, store, now);
}

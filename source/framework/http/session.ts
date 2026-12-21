import { RaitonConfig } from "../../core/config/config.ts";
import type {
    HttpKeepAliveConfigInterface,
    HttpProxyConfigInterface,
    HttpSessionConfigInterface,
    HttpTlsConfigInterface,
} from "../../types/config.ts";

export type ProxyConfig = string | false | HttpProxyConfigInterface | undefined;
export type TlsConfig = HttpTlsConfigInterface;
export type KeepAliveConfig = boolean | HttpKeepAliveConfigInterface;

export interface HttpSessionConfig extends HttpSessionConfigInterface {
    proxy?: ProxyConfig;
    tls?: TlsConfig;
    keepAlive?: KeepAliveConfig;
    unix?: string;
    /** Additional NO_PROXY patterns (comma-separated string or array). */
    noProxy?: string | string[];
    /** Set to false to always use the configured proxy even for NO_PROXY hosts. */
    respectNoProxy?: boolean;
}

export interface HttpSessionOptions {
    /** Explicit fetch implementation (tests / custom runtimes). */
    fetch?: typeof fetch;
    /** Disable environment proxy resolution. @default false */
    ignoreEnv?: boolean;
    /** Override runtime detection (tests / embedded runtimes). Defaults to Bun.FetchSession availability. */
    nativeSession?: boolean;
}

export class HttpSessionUnsupportedError extends Error {
    public readonly code = "HTTP_SESSION_UNSUPPORTED_RUNTIME";

    constructor(
        message = "Bun.FetchSession is required for proxy, TLS or Unix-socket HTTP sessions. Run on Bun >= 1.5 or remove the custom HTTP session options.",
    ) {
        super(message);
        this.name = "HttpSessionUnsupportedError";
    }
}

export class HttpSessionError extends Error {
    public readonly code: string;

    constructor(code: string, message: string, cause?: unknown) {
        super(message);
        this.name = "HttpSessionError";
        this.code = code;
        if (cause !== undefined) (this as any).cause = cause;
    }
}

function parseIpv4(value: string): number[] | undefined {
    const parts = value.split(".");
    if (parts.length !== 4) return undefined;
    const numbers = parts.map((part) => Number(part));
    if (numbers.some((number) => !Number.isInteger(number) || number < 0 || number > 255)) return undefined;
    return numbers;
}

function ipv4ToInt(parts: number[]): number {
    return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function matchesCidr(hostname: string, pattern: string): boolean {
    const [network, bitsRaw] = pattern.split("/");
    if (bitsRaw === undefined) return false;
    const host = parseIpv4(hostname);
    const base = parseIpv4(network);
    if (!host || !base) return false;
    const bits = Number(bitsRaw);
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (ipv4ToInt(host) & mask) >>> 0 === (ipv4ToInt(base) & mask) >>> 0;
}

function normalizeHost(hostname: string): string {
    let host = hostname.trim().toLowerCase();
    if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
    if (host.endsWith(".")) host = host.slice(0, -1);
    return host;
}

function splitHostPort(entry: string): { host: string; port?: string } {
    const trimmed = entry.trim();
    if (!trimmed) return { host: "" };
    // Bracketed IPv6 with optional port: [::1]:8080
    const bracket = trimmed.match(/^\[([^\]]+)\](?::(\d+))?$/);
    if (bracket) return { host: bracket[1], port: bracket[2] };
    const colonCount = (trimmed.match(/:/g) ?? []).length;
    if (colonCount === 1) {
        const [host, port] = trimmed.split(":");
        if (/^\d+$/.test(port)) return { host, port };
    }
    return { host: trimmed };
}

/**
 * Evaluate a single NO_PROXY entry against a URL.
 * Supports `*`, domain suffix `.example.com` / `example.com`,
 * wildcard `*.example.com`, IPv4 CIDR `10.0.0.0/8` and `host:port`.
 */
export function matchesNoProxyEntry(url: URL, rawEntry: string): boolean {
    const entry = rawEntry.trim().toLowerCase();
    if (!entry) return false;
    if (entry === "*") return true;

    if (entry.includes("/") && parseIpv4(entry.split("/")[0])) {
        return matchesCidr(normalizeHost(url.hostname), entry);
    }

    const { host, port } = splitHostPort(entry);
    if (port && url.port !== port) {
        const defaultPort = url.protocol === "https:" ? "443" : "80";
        if ((url.port || defaultPort) !== port) return false;
    }

    let pattern = normalizeHost(host);
    if (!pattern) return false;
    const hostname = normalizeHost(url.hostname);

    if (pattern.startsWith("*.")) {
        pattern = pattern.slice(2);
        if (!pattern) return true;
        return hostname.endsWith(`.${pattern}`) && hostname !== pattern;
    }
    if (pattern.startsWith(".")) {
        pattern = pattern.slice(1);
        return hostname === pattern || hostname.endsWith(`.${pattern}`);
    }
    if (pattern === hostname) return true;
    // Bare domains conventionally match subdomains as well.
    if (!parseIpv4(pattern) && hostname.endsWith(`.${pattern}`)) return true;
    return false;
}

export function shouldBypassProxy(target: string | URL, noProxy?: string | string[] | null): boolean {
    let url: URL;
    try {
        url = target instanceof URL ? target : new URL(String(target));
    } catch {
        return false;
    }
    const raw = Array.isArray(noProxy)
        ? noProxy.join(",")
        : (noProxy ?? process.env.NO_PROXY ?? process.env.no_proxy ?? "");
    if (!raw) return false;
    for (const entry of String(raw).split(",")) {
        if (matchesNoProxyEntry(url, entry)) return true;
    }
    return false;
}

export const isNoProxyMatch = shouldBypassProxy;

function normalizeProxyOption(proxy: ProxyConfig, avoid: boolean): any {
    if (proxy === false) return false;
    if (proxy === undefined || proxy === null || proxy === "") return undefined;
    if (avoid) return false;
    if (typeof proxy === "string") return proxy;
    if (proxy instanceof URL) return proxy;
    if (typeof proxy === "object") {
        if (proxy.url === false) return false;
        if (!proxy.url) return undefined;
        return {
            url: proxy.url,
            ...(proxy.headers ? { headers: proxy.headers } : {}),
            respectNoProxy: proxy.respectNoProxy,
        };
    }
    return undefined;
}

function envProxyFor(url: URL | undefined, ignoreEnv: boolean): ProxyConfig {
    if (ignoreEnv) return undefined;
    const env = process.env;
    if (url?.protocol === "https:") {
        const value = env.HTTPS_PROXY ?? env.https_proxy ?? env.ALL_PROXY ?? env.all_proxy;
        if (value) return value;
    } else if (url) {
        const value = env.HTTP_PROXY ?? env.http_proxy ?? env.ALL_PROXY ?? env.all_proxy;
        if (value) return value;
    }
    return env.ALL_PROXY ?? env.all_proxy ?? env.HTTPS_PROXY ?? env.https_proxy ?? env.HTTP_PROXY ?? env.http_proxy;
}

function normalizeTls(tls?: TlsConfig): any {
    if (!tls) return undefined;
    const output: Record<string, any> = {};
    for (const [key, value] of Object.entries(tls)) {
        if (value !== undefined && key !== "dangerAcceptInvalidCerts") output[key] = value;
    }
    if (tls.dangerAcceptInvalidCerts === true && output.rejectUnauthorized === undefined) {
        output.rejectUnauthorized = false;
    }
    if (output.rejectUnauthorized === false) {
        // Bun 1.5 uses rejectUnauthorized; keep the explicit value for clarity.
        output.rejectUnauthorized = false;
    }
    return Object.keys(output).length ? output : undefined;
}

function normalizeKeepAlive(value: KeepAliveConfig | undefined): any {
    if (value === false) return false;
    if (value === undefined) return { idleTimeout: 30, maxIdleSockets: 8 };
    if (value === true) return { idleTimeout: 30, maxIdleSockets: 8 };
    if (typeof value === "object") {
        if (value.enabled === false) return false;
        const output: Record<string, any> = {};
        if (value.idleTimeout !== undefined) output.idleTimeout = value.idleTimeout;
        if (value.maxIdleSockets !== undefined) output.maxIdleSockets = value.maxIdleSockets;
        return Object.keys(output).length ? output : { idleTimeout: 30, maxIdleSockets: 8 };
    }
    return true;
}

function isBunSessionAvailable(): boolean {
    const Bun = (globalThis as any).Bun;
    return typeof Bun?.FetchSession === "function";
}

function hasCustomNetworkConfig(config: HttpSessionConfig): boolean {
    return Boolean(
        (config.proxy !== undefined && config.proxy !== false) || config.tls !== undefined || config.unix !== undefined,
    );
}

function proxyKey(option: any): string {
    if (option && typeof option === "object" && !(option instanceof URL)) {
        // Session keys cover the full session config (proxy, TLS, keep-alive,
        // Unix socket), not only the proxy URL.
        const tls = option.tls ? JSON.stringify(option.tls) : "";
        const keepAlive = option.keepAlive !== undefined ? JSON.stringify(option.keepAlive) : "";
        const unix = option.unix ?? "";
        let proxy = "default";
        if (option.proxy === false) proxy = "direct";
        else if (option.proxy !== undefined) {
            try {
                proxy = JSON.stringify(option.proxy);
            } catch {
                proxy = String(option.proxy);
            }
        }
        return `${proxy}|${tls}|${keepAlive}|${unix}`;
    }
    if (option === false) return "direct";
    if (option === undefined) return "default";
    if (typeof option === "string") return `url:${option}`;
    if (option instanceof URL) return `url:${option.href}`;
    try {
        return `obj:${JSON.stringify(option)}`;
    } catch {
        return "obj";
    }
}

/**
 * Outbound HTTP session backed by `Bun.FetchSession` when available.
 *
 * The Bun session is created lazily on the first request and shared across
 * requests with the same proxy configuration. On Node.js/Deno, plain requests
 * fall back to global `fetch()`, while custom proxy/TLS/Unix configurations
 * fail explicitly with `HTTP_SESSION_UNSUPPORTED_RUNTIME`.
 */
export class HttpSession {
    public readonly fetch: typeof fetch;
    private readonly sessions = new Map<string, any>();
    private readonly bunSessions = new Set<any>();
    private disposed = false;
    private readonly ignoreEnv: boolean;
    private readonly customFetch?: typeof fetch;
    private readonly nativeSession?: boolean;

    constructor(
        public readonly config: HttpSessionConfig = {},
        options: HttpSessionOptions = {},
    ) {
        this.ignoreEnv = options.ignoreEnv === true;
        this.customFetch = options.fetch;
        this.nativeSession = options.nativeSession;
        this.fetch = ((input: any, init?: any) => this.request(input, init)) as typeof fetch;
    }

    get supportsNativeSession(): boolean {
        return this.nativeSession ?? isBunSessionAvailable();
    }

    private resolveProxy(url: URL | undefined): any {
        const config = this.config;
        if (config.proxy === false) return false;
        const explicit = config.proxy;
        const respectNoProxy =
            config.respectNoProxy ??
            (typeof explicit === "object" && explicit !== null ? explicit.respectNoProxy : undefined) ??
            true;
        const noProxy = config.noProxy ?? process.env.NO_PROXY ?? process.env.no_proxy;
        const bypass = Boolean(url && respectNoProxy && shouldBypassProxy(url, noProxy));
        if (explicit !== undefined) {
            return normalizeProxyOption(explicit, bypass);
        }
        if (this.ignoreEnv) return undefined;
        const envProxy = envProxyFor(url, this.ignoreEnv);
        if (envProxy === undefined && url === undefined) return undefined;
        return normalizeProxyOption(envProxy, bypass);
    }

    private buildSessionConfig(url: URL | undefined): Record<string, any> {
        const config: Record<string, any> = {};
        const proxy = this.resolveProxy(url);
        if (proxy !== undefined) config.proxy = proxy;
        else if (this.ignoreEnv && this.config.proxy === undefined) config.proxy = false;
        const tls = normalizeTls(this.config.tls);
        if (tls !== undefined) config.tls = tls;
        config.keepAlive = normalizeKeepAlive(this.config.keepAlive);
        if (this.config.unix !== undefined) config.unix = this.config.unix;
        return config;
    }

    private getSession(url: URL | undefined): any {
        if (this.customFetch) return this.customFetch;
        if (this.disposed) this.disposed = false;
        const config = this.buildSessionConfig(url);
        const key = proxyKey(config);
        let session = this.sessions.get(key);
        if (!session) {
            if (!(this.nativeSession ?? isBunSessionAvailable())) {
                // Direct/no-proxy requests are safe to run with the global
                // fetch on Node/Deno. Any proxy URL, TLS override or Unix
                // socket must fail explicitly instead of being ignored.
                const proxy = config.proxy;
                const unsupported =
                    config.tls !== undefined || config.unix !== undefined || (proxy !== undefined && proxy !== false);
                if (unsupported) {
                    throw new HttpSessionUnsupportedError();
                }
                session = globalThis.fetch;
            } else {
                const Bun = (globalThis as any).Bun;
                try {
                    session = new Bun.FetchSession(config);
                } catch (error: any) {
                    throw new HttpSessionError(
                        "HTTP_SESSION_INVALID_CONFIG",
                        `Invalid HTTP session configuration: ${error?.message ?? error}`,
                        error,
                    );
                }
                this.bunSessions.add(session);
            }
            this.sessions.set(key, session);
        }
        return session;
    }

    async request(input: any, init: any = {}): Promise<Response> {
        let url: URL | undefined;
        try {
            const raw = typeof input === "string" || input instanceof URL ? String(input) : (input?.url ?? undefined);
            if (raw) url = new URL(raw, "http://localhost");
        } catch {
            url = undefined;
        }

        const { session: _ignored, ...requestInit } = init ?? {};
        const session = this.getSession(url);
        if (this.customFetch && session === this.customFetch) {
            return this.customFetch(input, requestInit);
        }
        if (typeof session === "function") {
            return (session as typeof fetch)(input, requestInit);
        }
        if (typeof session?.fetch === "function") {
            return session.fetch(input, requestInit);
        }
        return globalThis.fetch(input, requestInit);
    }

    /** Close idle connections. The session stays usable and reconnects lazily. */
    dispose(): void {
        for (const session of this.bunSessions) {
            try {
                session.close?.();
            } catch {
                // Ignore already closed sessions.
            }
        }
        this.bunSessions.clear();
        this.sessions.clear();
        this.disposed = true;
    }

    close(): void {
        this.dispose();
    }

    [Symbol.dispose](): void {
        this.dispose();
    }
}

const sessions = new Set<HttpSession>();
let defaultSession: HttpSession | undefined;
let defaultSessionSignature: string | undefined;

export function createHttpSession(config: HttpSessionConfig = {}, options: HttpSessionOptions = {}): HttpSession {
    // Validate custom options eagerly on runtimes without Bun.FetchSession so
    // configuration is never silently ignored.
    const native = options.nativeSession ?? isBunSessionAvailable();
    if (!native && !options.fetch && hasCustomNetworkConfig(config)) {
        throw new HttpSessionUnsupportedError();
    }
    const session = new HttpSession(config, options);
    sessions.add(session);
    return session;
}

export function registerHttpSession(session: HttpSession): HttpSession {
    sessions.add(session);
    return session;
}

export function getConfiguredHttpSession(): HttpSession | undefined {
    if (defaultSession && !defaultSessionSignature) return defaultSession;
    // Lazily read configuration without importing heavy framework modules at
    // startup. Only an explicit `http.session` configuration creates a session.
    const Bun = (globalThis as any).Bun;
    if (!Bun?.FetchSession) return defaultSession;
    try {
        const configured = RaitonConfig.get("http")?.session;
        if (!configured) return defaultSession;
        const signature = JSON.stringify(configured);
        if (defaultSession && defaultSessionSignature === signature) return defaultSession;
        defaultSession = createHttpSession(configured as HttpSessionConfig);
        defaultSessionSignature = signature;
        return defaultSession;
    } catch {
        return defaultSession;
    }
}

export function setDefaultHttpSession(session: HttpSession | undefined): void {
    if (session) sessions.add(session);
    defaultSession = session;
    defaultSessionSignature = undefined;
}

/** Fetch using the configured session when present, otherwise global fetch. */
export async function httpFetch(input: any, init: any = {}): Promise<Response> {
    const explicit = init?.session;
    if (explicit) {
        if (typeof explicit.fetch === "function") return explicit.fetch(input, init);
        if (typeof explicit === "function") return explicit(input, init);
    }
    const session = getConfiguredHttpSession();
    if (session) return session.fetch(input, init);
    return globalThis.fetch(input, init);
}

/** Close every tracked session. Called on shutdown and before HMR reloads. */
export async function disposeHttpSessions(): Promise<void> {
    for (const session of sessions) {
        try {
            session.dispose();
        } catch {
            // Never let cleanup break shutdown.
        }
    }
    sessions.clear();
    defaultSession = undefined;
    defaultSessionSignature = undefined;
}

/**
 * Optional `Bun.redis` adapter (spec 012 FR-060 / T117).
 *
 * Disabled by default: Raiton's Redis integrations keep using the npm
 * `ioredis`/`redis` clients. This module is only reached when a caller opts in
 * explicitly and resolves Bun's native client lazily from `globalThis`.
 */

export interface BunRedisClientLike {
    readonly connected?: boolean;
    connect?(): Promise<any>;
    close?(): Promise<any> | void;
    get?(key: string, ...args: any[]): Promise<any>;
    getBuffer?(key: string): Promise<Uint8Array | null>;
    set?(key: string, value: any, ...args: any[]): Promise<any>;
    del?(...keys: string[]): Promise<number>;
    ping?(): Promise<string>;
    [command: string]: any;
}

export interface BunRedisAdapterOptions {
    /** Binary-safe reads (`GET` as bytes) for sessions/transports. */
    buffer?: boolean;
    /** TLS connection (rediss:// is also auto-detected). */
    tls?: boolean;
    /** Automatically reconnect after a dropped connection. */
    reconnect?: boolean;
    /** Maximum reconnect attempts when `reconnect` is enabled. */
    maxRetries?: number;
    /** Delay between reconnect attempts in milliseconds. */
    retryDelayMs?: number;
    /** Connect immediately instead of lazily on the first command. */
    autoConnect?: boolean;
}

export class BunRedisUnsupportedError extends Error {
    public readonly code = "BUN_REDIS_UNSUPPORTED_RUNTIME";

    constructor(
        message = "Bun.redis requires the Bun runtime (Bun >= 1.5). Install `ioredis`/`redis` or run with Bun.",
    ) {
        super(message);
        this.name = "BunRedisUnsupportedError";
    }
}

function bunRedisConstructor(): (new (url?: string, options?: Record<string, any>) => BunRedisClientLike) | undefined {
    const BunObject = (globalThis as any).Bun;
    if (!BunObject) return undefined;
    if (typeof BunObject.RedisClient === "function") return BunObject.RedisClient;
    const defaultClient = BunObject.redis;
    if (typeof defaultClient?.constructor === "function" && defaultClient.constructor.name === "RedisClient") {
        return defaultClient.constructor;
    }
    return undefined;
}

/** True when Bun's native Redis client can be constructed. */
export function isBunRedisAvailable(): boolean {
    return typeof bunRedisConstructor() === "function";
}

/**
 * Create a Bun.redis client lazily. Never imported on the default Raiton path;
 * callers opt in explicitly (for example an adapter flag).
 */
export function createBunRedisClient(url: string, options: BunRedisAdapterOptions = {}): BunRedisClientLike {
    const RedisClient = bunRedisConstructor();
    if (!RedisClient) throw new BunRedisUnsupportedError();

    const tls = options.tls === true || /^rediss:\/\//i.test(url);
    const normalizedUrl = tls && /^redis:\/\//i.test(url) ? url.replace(/^redis:/i, "rediss:") : url;
    const clientOptions: Record<string, any> = {
        ...(options.autoConnect !== undefined ? { autoConnect: options.autoConnect } : {}),
        ...(options.reconnect === false ? { autoReconnect: false } : {}),
        ...(options.reconnect === true ? { autoReconnect: true } : {}),
        ...(tls ? { tls: true } : {}),
    };
    let client: BunRedisClientLike;
    try {
        client = new RedisClient(normalizedUrl, clientOptions);
    } catch (error: any) {
        throw new BunRedisUnsupportedError(
            `Unable to configure Bun.redis client for ${redactRedisUrl(normalizedUrl)}: ${error?.message ?? error}`,
        );
    }
    return wrapBunRedisClient(client, options);
}

/** Hide credentials from logs and error messages. */
export function redactRedisUrl(url: string): string {
    try {
        const parsed = new URL(url);
        if (parsed.password) parsed.password = "***";
        if (parsed.username) parsed.username = "***";
        return parsed.toString();
    } catch {
        return String(url ?? "").replace(/\/\/[^@/]+@/, "//***@");
    }
}

function wrapBunRedisClient(client: BunRedisClientLike, options: BunRedisAdapterOptions): BunRedisClientLike {
    let closed = false;
    const maxRetries = Math.max(0, Math.trunc(options.maxRetries ?? 5));
    const retryDelay = Math.max(0, Math.trunc(options.retryDelayMs ?? 100));

    const connect = async () => {
        if (client.connected) return;
        let attempt = 0;
        while (!closed) {
            try {
                await client.connect?.();
                return;
            } catch (error: any) {
                attempt += 1;
                if (options.reconnect === false || attempt > maxRetries) {
                    throw new Error(`Bun.redis connection failed: ${error?.message ?? error}`);
                }
                if (retryDelay > 0) {
                    await new Promise((resolve) => setTimeout(resolve, retryDelay));
                }
            }
        }
    };

    const adapter: BunRedisClientLike = {
        get connected() {
            return client.connected === true;
        },
        connect,
        async close() {
            closed = true;
            await client.close?.();
        },
        async ping() {
            await connect();
            return client.ping ? client.ping() : "PONG";
        },
        async getBinary(key: string) {
            await connect();
            if (typeof client.getBuffer === "function") return client.getBuffer(key);
            if (typeof client.get === "function") {
                if (options.buffer) {
                    const value = await client.get(key, { buffer: true });
                    return value instanceof Uint8Array ? value : value == null ? null : new Uint8Array(value);
                }
                return client.get(key);
            }
            return null;
        },
        async set(key: string, value: any, ...rest: any[]) {
            await connect();
            return client.set?.(key, value, ...rest);
        },
        async del(...keys: string[]) {
            await connect();
            return (await client.del?.(...keys)) ?? 0;
        },
    };

    return new Proxy(adapter, {
        get(target, property, receiver) {
            if (property in target) return Reflect.get(target, property, receiver);
            const native = (client as any)[property];
            if (typeof native !== "function") return native;
            return (...args: any[]) => {
                if (!client.connected && typeof client.connect === "function") {
                    return Promise.resolve(connect()).then(() => native.apply(client, args));
                }
                return native.apply(client, args);
            };
        },
    });
}

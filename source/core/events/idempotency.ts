import type {IdempotencyStoreInterface} from "../../types/events.ts";

interface IdempotencyEntry {
    status: "in-progress" | "completed";
    expiresAt: number;
}

/**
 * Bounded in-memory idempotency store. Suitable for tests and single-process
 * deployments; durable deployments should use the Redis store or a SQL
 * adapter implementing `IdempotencyStoreInterface`.
 */
export class MemoryIdempotencyStore implements IdempotencyStoreInterface {
    private readonly entries = new Map<string, IdempotencyEntry>();

    constructor(private readonly maxEntries = 10_000) {
    }

    private purge(now = Date.now()): void {
        for (const [key, entry] of this.entries) {
            if (entry.expiresAt <= now) this.entries.delete(key);
        }
        if (this.entries.size > this.maxEntries) {
            const overflow = this.entries.size - this.maxEntries;
            let removed = 0;
            for (const key of this.entries.keys()) {
                this.entries.delete(key);
                if (++removed >= overflow) break;
            }
        }
    }

    async begin(key: string, ttlMs: number): Promise<"acquired" | "duplicate" | "in-progress"> {
        const now = Date.now();
        this.purge(now);
        const existing = this.entries.get(key);
        if (existing) {
            return existing.status === "completed" ? "duplicate" : "in-progress";
        }
        this.entries.set(key, {status: "in-progress", expiresAt: now + Math.max(1, ttlMs)});
        return "acquired";
    }

    async complete(key: string, ttlMs = 86_400_000): Promise<void> {
        this.entries.set(key, {status: "completed", expiresAt: Date.now() + Math.max(1, ttlMs)});
    }

    async release(key: string): Promise<void> {
        const entry = this.entries.get(key);
        if (entry?.status === "in-progress") this.entries.delete(key);
    }

    async has(key: string): Promise<boolean> {
        const entry = this.entries.get(key);
        if (!entry) return false;
        if (entry.expiresAt <= Date.now()) {
            this.entries.delete(key);
            return false;
        }
        return true;
    }

    clear(): void {
        this.entries.clear();
    }
}

interface RedisLikeClient {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, options?: Record<string, any>): Promise<unknown>;
    del(key: string): Promise<unknown>;
}

/**
 * Redis-backed idempotency store using `SET NX PX`. The `redis` package is
 * imported lazily so it is never a hard dependency of the framework.
 */
export class RedisIdempotencyStore implements IdempotencyStoreInterface {
    private client?: RedisLikeClient;
    private connecting?: Promise<RedisLikeClient>;

    constructor(
        private readonly options: {
            url?: string;
            client?: RedisLikeClient;
            prefix?: string;
        } = {},
    ) {
        this.client = options.client;
    }

    private key(key: string): string {
        return `${this.options.prefix ?? "raiton:events:idempotency:"}${key}`;
    }

    private async connection(): Promise<RedisLikeClient> {
        if (this.client) return this.client;
        if (this.connecting) return this.connecting;
        const url = this.options.url
            ?? process.env.RAITON_REDIS_URL
            ?? process.env.REDIS_URL;
        if (!url) {
            throw new Error("Redis idempotency store requires a URL (RAITON_REDIS_URL)");
        }
        this.connecting = (async () => {
            let module: any;
            try {
                const moduleName: string = "redis";
                module = await import(moduleName);
            } catch (error: any) {
                throw new Error(
                    "Redis idempotency store requires the optional `redis` package. " +
                    "Install it or configure a custom IdempotencyStoreInterface.",
                    {cause: error},
                );
            }
            const client = module.createClient({url});
            if (typeof client.connect === "function") await client.connect();
            this.client = client as RedisLikeClient;
            return this.client;
        })();
        return this.connecting;
    }

    async begin(key: string, ttlMs: number): Promise<"acquired" | "duplicate" | "in-progress"> {
        const client = await this.connection();
        const existing = await client.get(this.key(key));
        if (existing) return existing === "completed" ? "duplicate" : "in-progress";
        const result = await client.set(this.key(key), "in-progress", {NX: true, PX: Math.max(1, ttlMs)});
        return result ? "acquired" : "in-progress";
    }

    async complete(key: string, ttlMs = 86_400_000): Promise<void> {
        const client = await this.connection();
        await client.set(this.key(key), "completed", {PX: Math.max(1, ttlMs)});
    }

    async release(key: string): Promise<void> {
        const client = await this.connection();
        const current = await client.get(this.key(key));
        if (current === "in-progress") await client.del(this.key(key));
    }

    async has(key: string): Promise<boolean> {
        const client = await this.connection();
        return Boolean(await client.get(this.key(key)));
    }

    async disconnect(): Promise<void> {
        const client: any = this.client;
        if (client && typeof client.quit === "function") await client.quit();
        this.client = undefined;
    }
}

export function idempotencyKey(eventName: string, eventId: string, subscriber: string): string {
    return `${eventName}:${eventId}:${subscriber}`;
}

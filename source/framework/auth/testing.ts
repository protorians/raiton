import type {
    AuthConfigInterface,
    AuthContextInterface,
    AuthHarnessInterface,
    AuthHarnessOptionsInterface,
    AuthPolicyInterface,
    AuthRequestContext,
    AuthSessionConfigInterface,
    AuthStrategyInterface,
} from "../../types/auth.ts";
import { AuthManager } from "../../core/auth/manager.ts";
import { AuthRegistry } from "../../core/auth/registry.ts";
import { createSessionManager, type AuthSessionManager } from "./session.ts";

class HarnessReply {
    statusCode = 200;
    headers = new Headers();
    body: any;
    status(code: number): void {
        this.statusCode = code;
    }
    header(name: string, value: string): void {
        this.headers.set(name, value);
    }
    send(body: any): void {
        this.body = body;
    }
    text(text: string): void {
        this.body = text;
    }
    json(data: any): void {
        this.body = data;
    }
    type(): void {
        // No content type in tests.
    }
}

/**
 * Authentication test harness (spec 006 FR-031). It exercises the exact
 * manager and session code used in production, without a listening server or
 * an external identity provider.
 */
export async function createAuthHarness(options: AuthHarnessOptionsInterface = {}): Promise<AuthHarnessInterface> {
    const now = options.now ?? (() => Date.now());
    const manager = AuthManager.current;
    manager.reset();
    manager.setClock(now);
    manager.configure({
        enabled: true,
        challenge: "bearer",
        ...(options.config ?? {}),
    });

    let session: AuthSessionManager | undefined;
    const sessionConfig = options.config?.session;
    if (sessionConfig?.enabled) {
        const config: AuthSessionConfigInterface = {
            ...sessionConfig,
            cookie: {
                name: "raiton.sid",
                secretEnv: "AUTH_HARNESS_SECRET",
                secure: false,
                ...(sessionConfig.cookie ?? {}),
            },
        };
        if (!process.env.AUTH_HARNESS_SECRET) {
            process.env.AUTH_HARNESS_SECRET = "raiton-harness-secret";
        }
        session = await createSessionManager(config, now);
        manager.attachSessions(session);
        const { createSessionStrategy } = await import("./strategies/session.strategy.ts");
        manager.register(createSessionStrategy(session));
    }

    for (const strategy of options.strategies ?? []) {
        if (typeof strategy === "function") {
            const instance = new (strategy as any)();
            if (!instance?.authenticate) {
                throw new Error("A harness strategy class must implement authenticate().");
            }
            manager.register(instance);
        } else {
            manager.register(strategy as AuthStrategyInterface);
        }
    }

    const request = (headers: Record<string, string> = {}, url = "/"): AuthRequestContext => {
        const reply = new HarnessReply();
        const req: any = {
            method: "GET",
            url,
            headers: new Headers(headers),
            query: Object.fromEntries(new URL(url, "http://localhost").searchParams),
            body: undefined,
        };
        const context = {
            req,
            reply,
            state: { requestId: "harness", url: new URL(url, "http://localhost") },
            decorate() {},
            get(key: string) {
                return (this as any).state[key];
            },
            send(body: any) {
                reply.send(body);
            },
        } as unknown as AuthRequestContext;
        return context;
    };

    return {
        manager,
        get session() {
            return session!;
        },
        register(strategy: AuthStrategyInterface) {
            manager.register(strategy);
        },
        request,
        async authenticate(
            policy: AuthPolicyInterface = { strategies: [] },
            headers: Record<string, string> = {},
        ): Promise<AuthContextInterface> {
            const context = request(headers);
            return manager.ensure(context, policy);
        },
        async reset() {
            await session?.store.clear?.();
            manager.reset();
        },
    };
}

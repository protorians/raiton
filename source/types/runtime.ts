import { RuntimeType } from "../framework/enums/runtime.enum.ts";
import { HttpsCertificateConfig, HttpsEnvironment } from "../framework/utilities/https.util.ts";

export interface RuntimeServerInterface {
    listen(port: number, hostname?: string): Promise<void>;

    close(): Promise<void>;

    handle?(request: Request): Promise<Response>;
}

export interface RuntimeServerHttpsInterface {
    enabled: boolean;
    environment?: HttpsEnvironment;
    certificate: HttpsCertificateConfig;
}

export interface RuntimeServerWebSocketOptionsInterface {
    /** Maximum pending messages per socket before pausing. @default 64 */
    highWaterMark?: number;
    /** Maximum pending bytes per socket before pausing. */
    maxBytes?: number;
    /** Enable bounded per-socket queues. @default true */
    enabled?: boolean;
}

export interface RuntimeServerOptionsInterface {
    prefix?: string;
    https?: RuntimeServerHttpsInterface;
    /**
     * Explicit Bun.serve() development mode. `true` enables Bun's dev error
     * pages; `false` forces production mode regardless of NODE_ENV.
     */
    development?: boolean;
    /** Enable HTTP/2 on Bun (requires TLS). Disabled by default. */
    http2?: boolean;
    /** Reuse the listening port. Never inferred from `development: false`. */
    reusePort?: boolean;
    /** Idle connection timeout in seconds. */
    idleTimeout?: number;
    /** WebSocket backpressure policy. */
    websocket?: RuntimeServerWebSocketOptionsInterface;
    /** Block eval/new Function in the runtime when supported. */
    disallowCodeGeneration?: boolean | "strict";
    /** Hostnames accepted by Bun's dev server. */
    allowedHosts?: string[];
}

export interface RuntimeRequestInterface {
    method: string;
    url: string;
    headers: Headers;
    body?: ReadableStream<Uint8Array> | Uint8Array | Record<string, any> | null;
    query?: Record<string, any>;
    params?: Record<string, any>;
    file?: any;
    files?: any;
    remoteAddress?: string;
    ip?: string;
}

export type RuntimeHandlerCallable = (req: RuntimeRequestInterface, reply: RuntimeReplyInterface) => Promise<void>;

export interface RuntimeReplyInterface {
    status(code: number): void;

    header(name: string, value: string): void;

    send(body: any): void;

    text(text: string | Buffer): void;

    json(data: any): void;

    type(contentType: string): void;
}

export interface RuntimeAdapterInterface {
    createServer(handler: RuntimeHandlerCallable, options?: RuntimeServerOptionsInterface): RuntimeServerInterface;
}

export interface RuntimeInterface {
    readonly type: RuntimeType;

    get isNode(): boolean;

    get isDeno(): boolean;

    get isBun(): boolean;

    adapter(): RuntimeAdapterInterface;

    createServer(handler: RuntimeHandlerCallable, options?: RuntimeServerOptionsInterface): RuntimeServerInterface;
}

/**
 * Application service ports.
 *
 * These interfaces are the stable seams between a Raiton application and the
 * optional ecosystem modules (`@raiton/notify`, `@raiton/storage`, …). Modules
 * implement the port and register it in the module service locator; application
 * code depends on the port, never on a provider.
 */

export const PORT_TOKENS = {
    notifier: "raiton:port:notifier",
    storage: "raiton:port:storage",
    search: "raiton:port:search",
    payments: "raiton:port:payments",
    workflow: "raiton:port:workflow",
    webhooks: "raiton:port:webhooks",
    flags: "raiton:port:flags",
    translator: "raiton:port:translator",
    analytics: "raiton:port:analytics",
    integrations: "raiton:port:integrations",
} as const;

export type PortToken = (typeof PORT_TOKENS)[keyof typeof PORT_TOKENS];

export interface NotificationMessage {
    to: string | string[];
    channel: "email" | "sms" | "push" | "in-app" | string;
    subject?: string;
    body: string;
    template?: string;
    data?: Record<string, unknown>;
    locale?: string;
    metadata?: Record<string, unknown>;
}

export interface NotificationReceipt {
    id: string;
    channel: string;
    status: "queued" | "sent" | "failed" | "suppressed";
    provider?: string;
    error?: string;
}

export interface NotifierPort {
    send(message: NotificationMessage): Promise<NotificationReceipt>;
    sendMany(messages: NotificationMessage[]): Promise<NotificationReceipt[]>;
}

export interface StoredObject {
    key: string;
    url?: string;
    size?: number;
    contentType?: string;
    metadata?: Record<string, unknown>;
}

export interface StoragePort {
    put(
        key: string,
        body: Uint8Array | string,
        options?: { contentType?: string; metadata?: Record<string, unknown> },
    ): Promise<StoredObject>;
    get(key: string): Promise<Uint8Array>;
    delete(key: string): Promise<boolean>;
    url(key: string, options?: { expiresIn?: number }): Promise<string>;
    list(prefix?: string): Promise<StoredObject[]>;
}

export interface SearchDocument {
    id: string;
    [key: string]: unknown;
}

export interface SearchHit<T = SearchDocument> {
    document: T;
    score?: number;
    highlights?: Record<string, string[]>;
}

export interface SearchPort {
    index(name: string, documents: SearchDocument[]): Promise<void>;
    delete(name: string, ids: string[]): Promise<void>;
    search<T = SearchDocument>(
        name: string,
        query: string,
        options?: { filter?: Record<string, unknown>; limit?: number },
    ): Promise<SearchHit<T>[]>;
}

export interface PaymentIntent {
    id: string;
    amount: number;
    currency: string;
    status: "requires-payment" | "processing" | "succeeded" | "failed" | "refunded" | string;
    customerId?: string;
    metadata?: Record<string, unknown>;
}

export interface PaymentsPort {
    createIntent(input: {
        amount: number;
        currency: string;
        customerId?: string;
        metadata?: Record<string, unknown>;
    }): Promise<PaymentIntent>;
    refund(intentId: string, amount?: number): Promise<PaymentIntent>;
    getIntent(intentId: string): Promise<PaymentIntent | undefined>;
}

export interface WorkflowRun {
    id: string;
    workflow: string;
    status: "pending" | "running" | "succeeded" | "failed" | "compensated" | string;
    input?: unknown;
    output?: unknown;
    error?: string;
}

export interface WorkflowPort {
    start(workflow: string, input?: unknown): Promise<WorkflowRun>;
    signal(runId: string, name: string, payload?: unknown): Promise<WorkflowRun>;
    cancel(runId: string): Promise<WorkflowRun>;
    get(runId: string): Promise<WorkflowRun | undefined>;
}

export interface WebhookDelivery {
    id: string;
    endpoint: string;
    event: string;
    status: "pending" | "delivered" | "failed" | "replayed" | string;
    attempts: number;
    lastError?: string;
}

export interface WebhooksPort {
    deliver(event: string, payload: unknown, options?: { endpoint?: string }): Promise<WebhookDelivery>;
    replay(deliveryId: string): Promise<WebhookDelivery>;
    list(event?: string): Promise<WebhookDelivery[]>;
}

export interface FlagContext {
    userId?: string;
    organizationId?: string;
    tenantId?: string;
    attributes?: Record<string, unknown>;
}

export interface FlagsPort {
    isEnabled(flag: string, context?: FlagContext): boolean | Promise<boolean>;
    value<T = unknown>(flag: string, fallback: T, context?: FlagContext): T | Promise<T>;
    list(): Promise<string[]>;
}

export interface TranslatorPort {
    translate(key: string, params?: Record<string, unknown>, locale?: string): string;
    has(key: string, locale?: string): boolean;
    locale(): string;
    withLocale<T>(locale: string, callback: () => T): T;
}

export interface AnalyticsPort {
    track(event: string, properties?: Record<string, unknown>, context?: FlagContext): void | Promise<void>;
    identify(userId: string, traits?: Record<string, unknown>): void | Promise<void>;
    flush(): void | Promise<void>;
}

export interface IntegrationConnector {
    readonly name: string;
    readonly provider: string;
    authorize?(input: { redirectUri?: string; scopes?: string[] }): Promise<{ url: string; state?: string }>;
    request<T = unknown>(input: {
        method: string;
        path: string;
        body?: unknown;
        headers?: Record<string, string>;
        query?: Record<string, unknown>;
    }): Promise<T>;
    health?(): Promise<{ status: "ok" | "degraded" | "down"; message?: string }>;
}

export interface IntegrationsPort {
    get(name: string): IntegrationConnector | undefined;
    list(): IntegrationConnector[];
}

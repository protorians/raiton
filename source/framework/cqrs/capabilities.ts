/** CQRS runtime capability matrix (spec 009 FR-032). */
export const CQRS_CAPABILITIES = {
    commands: true,
    queries: true,
    middleware: true,
    idempotency: true,
    authorization: true,
    outbox: true,
    asyncInline: true,
    /** A Bull transport requires the optional Bull queue runtime. */
    asyncBull: false,
} as const;

export type CqrsCapability = keyof typeof CQRS_CAPABILITIES;

export function cqrsSupports(capability: CqrsCapability): boolean {
    return CQRS_CAPABILITIES[capability] === true;
}

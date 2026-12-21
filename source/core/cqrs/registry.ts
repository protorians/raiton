import type { CqrsContract, CqrsHandlerRegistrationInterface, CqrsKind } from "../../types/cqrs.ts";
import { CqrsError, CQRS_ERROR_CODES } from "./errors.ts";

/**
 * CQRS registry (spec 009). Commands and queries are resolved in constant time
 * by `kind:name@version`; the latest version is also indexed for unversioned
 * dispatches.
 */
export class CqrsRegistry {
    private static _contracts = new Map<string, CqrsContract>();
    private static _handlers = new Map<string, CqrsHandlerRegistrationInterface>();
    private static _latest = new Map<string, string>();

    static registerContract(contract: CqrsContract): void {
        this._contracts.set(contract.key, contract);
    }

    static contract(key: string): CqrsContract | undefined {
        return this._contracts.get(key);
    }

    static contracts(): CqrsContract[] {
        return [...this._contracts.values()].sort((left, right) => left.key.localeCompare(right.key));
    }

    static registerHandler(registration: CqrsHandlerRegistrationInterface): void {
        const key = `${registration.kind}:${registration.name}@${registration.version}`;
        const existing = this._handlers.get(key);
        if (existing && existing.construct.name !== registration.construct.name) {
            throw new CqrsError(
                registration.kind === "command"
                    ? CQRS_ERROR_CODES.DUPLICATE_COMMAND_HANDLER
                    : CQRS_ERROR_CODES.DUPLICATE_QUERY_HANDLER,
                `Duplicate ${registration.kind} handler for "${registration.name}@${registration.version}". ` +
                    `Each ${registration.kind} must have exactly one handler.`,
                500,
                {
                    name: registration.name,
                    version: registration.version,
                    existing: existing.construct.name,
                    duplicate: registration.construct.name,
                },
            );
        }
        this._handlers.set(key, registration);

        const latestKey = `${registration.kind}:${registration.name}`;
        const currentLatest = this._latest.get(latestKey);
        if (!currentLatest || registration.version >= Number(currentLatest.split("@")[1])) {
            this._latest.set(latestKey, key);
        }
    }

    static handler(kind: CqrsKind, name: string, version?: number): CqrsHandlerRegistrationInterface | undefined {
        if (version !== undefined) return this._handlers.get(`${kind}:${name}@${version}`);
        const key = this._latest.get(`${kind}:${name}`);
        return key ? this._handlers.get(key) : undefined;
    }

    static handlers(kind?: CqrsKind): CqrsHandlerRegistrationInterface[] {
        return [...this._handlers.values()]
            .filter((registration) => !kind || registration.kind === kind)
            .sort((left, right) =>
                `${left.kind}:${left.name}@${left.version}`.localeCompare(
                    `${right.kind}:${right.name}@${right.version}`,
                ),
            );
    }

    static versions(kind: CqrsKind, name: string): number[] {
        return [...this._handlers.values()]
            .filter((registration) => registration.kind === kind && registration.name === name)
            .map((registration) => registration.version)
            .sort((left, right) => left - right);
    }

    /** Drop cached handler instances after a hot reload. */
    static invalidateInstance(constructName: string): void {
        for (const registration of this._handlers.values()) {
            if (registration.construct.name === constructName) registration.instance = undefined;
        }
    }

    static clear(): void {
        this._contracts.clear();
        this._handlers.clear();
        this._latest.clear();
    }
}

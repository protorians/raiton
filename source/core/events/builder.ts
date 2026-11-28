import fs from "node:fs";
import {Injection} from "../injection/index.ts";
import {
    getEventSubscriber,
    getEventSubscriberMetadata,
    registerEventSubscriber,
    unregisterEventSubscriber,
} from "./metadata.ts";
import {EventBusManager} from "./manager.ts";
import {attachEventSource, getEventEntry, isEventDefinition} from "./registry.ts";
import {EventError} from "./errors.ts";
import type {EventSubscriberRegistrationInterface} from "../../types/events.ts";

export interface CompileEventSubscriberOptions {
    file?: string;
    origin?: "scan" | "bridge" | "package";
    package?: string;
}

/**
 * Compile a decorated subscriber: validate metadata, register it in the DI,
 * resolve its singleton instance and hand it to the runtime. Recompiling a
 * class replaces the previous subscription (HMR-safe).
 */
export async function compileEventSubscriber(
    SubscriberClass: any,
    options: CompileEventSubscriberOptions = {},
): Promise<EventSubscriberRegistrationInterface | undefined> {
    const metadata = getEventSubscriberMetadata(SubscriberClass.prototype ?? SubscriberClass);
    const name = metadata.name || SubscriberClass?.name;
    if (!name) return undefined;

    const existing = getEventSubscriber(name);
    if (existing
        && existing.construct !== SubscriberClass
        && existing.file
        && options.file
        && existing.file !== options.file) {
        throw new EventError("EVENT_SUBSCRIBER_DUPLICATE", {
            message: `Subscriber "${name}" is declared by two different files`,
            subscriber: name,
            location: options.file,
        });
    }

    unregisterEventSubscriber(name);
    Injection.invalidateCascade(name);

    const entry = registerEventSubscriber(SubscriberClass, options);
    const manager = EventBusManager.current;
    try {
        await manager.registerSubscriber(entry);
    } catch (error) {
        unregisterEventSubscriber(name);
        throw error;
    }
    return entry;
}

/**
 * Import every `defineEvent()` exported by a contract module and attach its
 * source location for the manifest. `defineEvent()` itself registers the
 * contract, so this is intentionally idempotent.
 */
export function discoverEventContracts(
    imported: any,
    filename?: string,
    origin: "scan" | "bridge" | "package" = "scan",
    packageName?: string,
): number {
    if (!imported) return 0;
    const candidates = [
        ...Object.values(imported),
        ...(imported.default !== undefined ? [imported.default] : []),
    ];
    let count = 0;
    for (const candidate of candidates) {
        if (!isEventDefinition(candidate)) continue;
        const existing = getEventEntry(candidate.name, candidate.version);
        if (existing
            && existing.definition !== candidate
            && existing.file
            && filename
            && existing.file !== filename) {
            throw new EventError("EVENT_CONTRACT_INVALID", {
                message: `Event contract ${candidate.name}@${candidate.version} is declared by two different files`,
                event: `${candidate.name}@${candidate.version}`,
                location: filename,
            });
        }
        attachEventSource(candidate, {
            ...(filename ? {file: filename, line: contractLine(filename, candidate.name)} : {}),
            origin,
            ...(packageName ? {package: packageName} : {}),
        });
        count++;
    }
    return count;
}

function contractLine(filename: string, name: string): number {
    try {
        if (!fs.existsSync(filename)) return 0;
        const lines = fs.readFileSync(filename, "utf-8").split(/\r?\n/);
        const needle = `"${name}"`;
        const single = `'${name}'`;
        const index = lines.findIndex(line => line.includes(needle) || line.includes(single) || line.includes("defineEvent"));
        return index >= 0 ? index + 1 : 0;
    } catch {
        return 0;
    }
}

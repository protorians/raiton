import type { PqcEnvelope } from "../../types/pqc.ts";
import type { PqcService } from "../../core/pqc/service.ts";
import type { VaultEnvelope, VaultService } from "../../types/vault.ts";
import { canonicalAad } from "../../core/pqc/aad.ts";
import { getEncryptedFields, type EncryptedFieldMetadata } from "./decorators.ts";

const FIELDS = Symbol.for("raiton:vault:encrypted-fields");

export interface FieldCryptoOptions {
    /** Optional PQC service. Falls back to the configured runtime. */
    pqc?: PqcService;
    /** Plain field-list scheme. Decorated fields carry their own option. */
    scheme?: "vault" | "pqc";
    pqcScheme?: EncryptedFieldMetadata["pqcScheme"];
}

function rememberFields<T extends object>(value: T, fields: EncryptedFieldMetadata[]): T {
    Object.defineProperty(value, FIELDS, {
        value: fields,
        enumerable: false,
        configurable: true,
    });
    return value;
}

function fieldsOf(value: any): EncryptedFieldMetadata[] {
    const decorated = getEncryptedFields(value);
    if (decorated.length) return decorated;
    return (value?.[FIELDS] as EncryptedFieldMetadata[] | undefined) ?? [];
}

function serialize(value: unknown): string {
    return typeof value === "string" ? `s:${value}` : `j:${JSON.stringify(value)}`;
}

function deserialize(plaintext: string): unknown {
    if (plaintext.startsWith("s:")) return plaintext.slice(2);
    if (plaintext.startsWith("j:")) return JSON.parse(plaintext.slice(2));
    try {
        return JSON.parse(plaintext);
    } catch {
        return plaintext;
    }
}

function parseEnvelope(value: unknown): VaultEnvelope | PqcEnvelope | undefined {
    if (!value) return undefined;
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === "object" ? parsed : undefined;
        } catch {
            return undefined;
        }
    }
    if (typeof value === "object" && "ciphertext" in (value as any)) {
        return value as VaultEnvelope | PqcEnvelope;
    }
    return undefined;
}

function isPqcEnvelope(value: VaultEnvelope | PqcEnvelope): value is PqcEnvelope {
    return (value as any).kind === "pqc-envelope";
}

function fieldAad(options: { aad?: string; aadContext?: Record<string, unknown> }): string | undefined {
    if (options.aad) return options.aad;
    if (options.aadContext) return canonicalAad(options.aadContext);
    return undefined;
}

async function resolvePqc(options: FieldCryptoOptions): Promise<PqcService> {
    if (options.pqc) return options.pqc;
    const module = await import("../../core/pqc/runtime.ts");
    return module.PqcRuntime.get();
}

/** Encrypt the listed fields of a plain object, returning a shallow copy. */
export async function encryptFields<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
    fields: string[],
    options: { keyId?: string; aad?: string } & FieldCryptoOptions = {},
): Promise<T> {
    const output: Record<string, any> = { ...value };
    for (const field of fields) {
        if (output[field] === undefined || output[field] === null) continue;
        if (options.scheme === "pqc") {
            const pqc = await resolvePqc(options);
            output[field] = await pqc.encrypt(serialize(output[field]), {
                keyId: options.keyId,
                aad: options.aad,
                scheme: options.pqcScheme,
            });
        } else {
            output[field] = await vault.encrypt(serialize(output[field]), options);
        }
    }
    return output as T;
}

/** Decrypt the listed fields of a plain object, returning a shallow copy. */
export async function decryptFields<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
    fields: string[],
    options: { aad?: string } & FieldCryptoOptions = {},
): Promise<T> {
    const output: Record<string, any> = { ...value };
    for (const field of fields) {
        const envelope = parseEnvelope(output[field]);
        if (!envelope) continue;
        if (isPqcEnvelope(envelope) || options.scheme === "pqc") {
            const pqc = await resolvePqc(options);
            const plaintext = await pqc.decryptText(envelope, { aad: options.aad });
            output[field] = deserialize(plaintext);
        } else {
            const plaintext = await vault.decryptText(envelope as VaultEnvelope, options);
            output[field] = deserialize(plaintext);
        }
    }
    return output as T;
}

/**
 * Encrypt every property decorated with `@Encrypted()` on the value's class.
 *
 * Fields using `scheme: "pqc"` are routed to `PqcService`; all other fields
 * keep the historical Vault AES-GCM behavior.
 */
export async function encryptEntity<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
    options: FieldCryptoOptions = {},
): Promise<T> {
    const fields = fieldsOf(value);
    if (!fields.length) return value;
    const output: Record<string, any> = { ...value };
    for (const field of fields) {
        if (output[field.propertyKey] === undefined || output[field.propertyKey] === null) continue;
        const aad = fieldAad(field);
        if (field.scheme === "pqc") {
            const pqc = await resolvePqc(options);
            output[field.propertyKey] = await pqc.encrypt(serialize(output[field.propertyKey]), {
                keyId: field.keyId,
                aad,
                scheme: field.pqcScheme,
            });
        } else {
            output[field.propertyKey] = await vault.encrypt(serialize(output[field.propertyKey]), {
                keyId: field.keyId,
                aad,
            });
        }
    }
    return rememberFields(output as T, fields);
}

/** Decrypt every property decorated with `@Encrypted()` on the value's class. */
export async function decryptEntity<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
    options: FieldCryptoOptions = {},
): Promise<T> {
    const fields = fieldsOf(value);
    if (!fields.length) return value;
    const output: Record<string, any> = { ...value };
    for (const field of fields) {
        const envelope = parseEnvelope(output[field.propertyKey]);
        if (!envelope) continue;
        if (isPqcEnvelope(envelope) || field.scheme === "pqc") {
            const pqc = await resolvePqc(options);
            const plaintext = await pqc.decryptText(envelope, { aad: fieldAad(field) });
            output[field.propertyKey] = deserialize(plaintext);
        } else {
            const plaintext = await vault.decryptText(envelope as VaultEnvelope, { aad: fieldAad(field) });
            output[field.propertyKey] = deserialize(plaintext);
        }
    }
    return output as T;
}

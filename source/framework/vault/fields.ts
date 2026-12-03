import type {VaultEnvelope, VaultService} from "../../types/vault.ts";
import {getEncryptedFields, type EncryptedFieldMetadata} from "./decorators.ts";

const FIELDS = Symbol.for("raiton:vault:encrypted-fields");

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

function parseEnvelope(value: unknown): VaultEnvelope | undefined {
    if (!value) return undefined;
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === "object" ? parsed as VaultEnvelope : undefined;
        } catch {
            return undefined;
        }
    }
    if (typeof value === "object" && "ciphertext" in (value as any)) {
        return value as VaultEnvelope;
    }
    return undefined;
}

/** Encrypt the listed fields of a plain object, returning a shallow copy. */
export async function encryptFields<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
    fields: string[],
    options: {keyId?: string; aad?: string} = {},
): Promise<T> {
    const output: Record<string, any> = {...value};
    for (const field of fields) {
        if (output[field] === undefined || output[field] === null) continue;
        output[field] = await vault.encrypt(serialize(output[field]), options);
    }
    return output as T;
}

/** Decrypt the listed fields of a plain object, returning a shallow copy. */
export async function decryptFields<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
    fields: string[],
    options: {aad?: string} = {},
): Promise<T> {
    const output: Record<string, any> = {...value};
    for (const field of fields) {
        const envelope = parseEnvelope(output[field]);
        if (!envelope) continue;
        const plaintext = await vault.decryptText(envelope, options);
        output[field] = deserialize(plaintext);
    }
    return output as T;
}

/** Encrypt every property decorated with `@Encrypted()` on the value's class. */
export async function encryptEntity<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
): Promise<T> {
    const fields = fieldsOf(value);
    if (!fields.length) return value;
    const output: Record<string, any> = {...value};
    for (const field of fields) {
        if (output[field.propertyKey] === undefined || output[field.propertyKey] === null) continue;
        output[field.propertyKey] = await vault.encrypt(
            serialize(output[field.propertyKey]),
            {keyId: field.keyId, aad: field.aad},
        );
    }
    return rememberFields(output as T, fields);
}

/** Decrypt every property decorated with `@Encrypted()` on the value's class. */
export async function decryptEntity<T extends Record<string, any>>(
    vault: VaultService,
    value: T,
): Promise<T> {
    const fields = fieldsOf(value);
    if (!fields.length) return value;
    const output: Record<string, any> = {...value};
    for (const field of fields) {
        const envelope = parseEnvelope(output[field.propertyKey]);
        if (!envelope) continue;
        const plaintext = await vault.decryptText(envelope, {aad: field.aad});
        output[field.propertyKey] = deserialize(plaintext);
    }
    return output as T;
}

import "reflect-metadata";
import { METADATA_KEYS } from "../constants/decorators.constant.ts";
import type { EncryptedFieldOptions } from "../../types/vault.ts";

export interface EncryptedFieldMetadata extends EncryptedFieldOptions {
    propertyKey: string;
}

/**
 * Mark an entity or DTO property as vault-encrypted.
 *
 * The decorator is metadata-only: `encryptEntity()` / `decryptEntity()` apply
 * the transformation at the persistence boundary, so the domain object stays
 * readable in memory.
 */
export function Encrypted(options: EncryptedFieldOptions = {}) {
    return (target: any, propertyKey: string) => {
        const holder = target?.constructor ?? target;
        const fields: EncryptedFieldMetadata[] = Reflect.getMetadata(METADATA_KEYS.ENCRYPTED, holder) ?? [];
        if (!fields.some((field) => field.propertyKey === propertyKey)) {
            fields.push({ propertyKey, ...options });
            Reflect.defineMetadata(METADATA_KEYS.ENCRYPTED, fields, holder);
        }
    };
}

export function getEncryptedFields(target: any): EncryptedFieldMetadata[] {
    const holder = target?.constructor ?? target;
    return Reflect.getMetadata(METADATA_KEYS.ENCRYPTED, holder) ?? [];
}

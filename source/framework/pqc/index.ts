/**
 * Reusable post-quantum encryption surface (`raiton/pqc`).
 *
 * Nothing in this entry point imports an optional dependency: the noble
 * provider loads `@noble/post-quantum` lazily on `ready()`.
 */
export * from "./public.ts";
export {
    decryptEntity,
    decryptFields,
    encryptEntity,
    encryptFields,
} from "../vault/fields.ts";
export {
    Encrypted,
    getEncryptedFields,
    type EncryptedFieldMetadata,
} from "../vault/decorators.ts";

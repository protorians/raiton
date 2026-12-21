import { PqcError, throwIfAborted } from "./errors.ts";
import { concatBytes } from "./bytes.ts";

/** TS 5.9+ made `Uint8Array` generic; WebCrypto still takes `BufferSource`. */
function source(value: Uint8Array): BufferSource {
    return value as unknown as BufferSource;
}

function subtleCrypto(): SubtleCrypto {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) {
        throw new PqcError(
            "PQC_RNG_FAILED",
            "WebCrypto is unavailable on this runtime; PQC cannot operate without a CSPRNG",
        );
    }
    return subtle;
}

/** CSPRNG helper. Throws instead of ever returning predictable bytes. */
export function randomBytes(length: number): Uint8Array {
    const crypto = globalThis.crypto;
    if (!crypto?.getRandomValues) {
        throw new PqcError("PQC_RNG_FAILED", "No CSPRNG is available on this runtime");
    }
    const output = new Uint8Array(length);
    crypto.getRandomValues(output);
    return output;
}

export interface X25519KeyPair {
    publicKey: Uint8Array;
    secretKey: Uint8Array;
}

export async function x25519Generate(options: { signal?: AbortSignal } = {}): Promise<X25519KeyPair> {
    throwIfAborted(options.signal);
    const subtle = subtleCrypto();
    let pair: CryptoKeyPair;
    try {
        pair = (await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
    } catch (error) {
        throw new PqcError("PQC_ALGORITHM_UNAVAILABLE", "X25519 is not supported by this runtime", { cause: error });
    }
    throwIfAborted(options.signal);
    const publicKey = new Uint8Array(await subtle.exportKey("raw", pair.publicKey));
    const secretKey = new Uint8Array(await subtle.exportKey("pkcs8", pair.privateKey));
    return { publicKey, secretKey };
}

export async function x25519Shared(
    secretKey: Uint8Array,
    publicKey: Uint8Array,
    options: { signal?: AbortSignal } = {},
): Promise<Uint8Array> {
    throwIfAborted(options.signal);
    const subtle = subtleCrypto();
    try {
        const privateKey = await subtle.importKey("pkcs8", source(secretKey), { name: "X25519" }, false, [
            "deriveBits",
        ]);
        const publicCryptoKey = await subtle.importKey("raw", source(publicKey), { name: "X25519" }, false, []);
        throwIfAborted(options.signal);
        const bits = await subtle.deriveBits({ name: "X25519", public: publicCryptoKey }, privateKey, 256);
        return new Uint8Array(bits);
    } catch (error) {
        if (error instanceof PqcError) throw error;
        throw new PqcError("PQC_DECRYPT_FAILED", "X25519 key agreement failed", { cause: error });
    }
}

export async function hkdfSha256(
    inputKey: Uint8Array,
    salt: Uint8Array,
    info: Uint8Array,
    length: number,
    options: { signal?: AbortSignal } = {},
): Promise<Uint8Array> {
    throwIfAborted(options.signal);
    const subtle = subtleCrypto();
    try {
        const key = await subtle.importKey("raw", source(inputKey), "HKDF", false, ["deriveBits"]);
        throwIfAborted(options.signal);
        const bits = await subtle.deriveBits(
            { name: "HKDF", hash: "SHA-256", salt: source(salt), info: source(info) },
            key,
            length * 8,
        );
        return new Uint8Array(bits);
    } catch (error) {
        if (error instanceof PqcError) throw error;
        throw new PqcError("PQC_OPERATION_FAILED", "HKDF derivation failed", { cause: error });
    }
}

export async function hmacSha256(
    keyBytes: Uint8Array,
    data: Uint8Array,
    options: { signal?: AbortSignal } = {},
): Promise<Uint8Array> {
    throwIfAborted(options.signal);
    const subtle = subtleCrypto();
    try {
        const key = await subtle.importKey("raw", source(keyBytes), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
        const signature = await subtle.sign("HMAC", key, source(data));
        return new Uint8Array(signature);
    } catch (error) {
        if (error instanceof PqcError) throw error;
        throw new PqcError("PQC_OPERATION_FAILED", "HMAC computation failed", { cause: error });
    }
}

export interface AeadResult {
    ciphertext: Uint8Array;
    tag: Uint8Array;
}

export async function aesGcmEncrypt(
    keyBytes: Uint8Array,
    nonce: Uint8Array,
    plaintext: Uint8Array,
    options: { signal?: AbortSignal } = {},
): Promise<AeadResult> {
    throwIfAborted(options.signal);
    const subtle = subtleCrypto();
    try {
        const key = await subtle.importKey("raw", source(keyBytes), "AES-GCM", false, ["encrypt"]);
        throwIfAborted(options.signal);
        const sealed = new Uint8Array(
            await subtle.encrypt({ name: "AES-GCM", iv: source(nonce), tagLength: 128 }, key, source(plaintext)),
        );
        return {
            ciphertext: sealed.slice(0, sealed.length - 16),
            tag: sealed.slice(sealed.length - 16),
        };
    } catch (error) {
        if (error instanceof PqcError) throw error;
        throw new PqcError("PQC_OPERATION_FAILED", "AES-256-GCM encryption failed", { cause: error });
    }
}

export async function aesGcmDecrypt(
    keyBytes: Uint8Array,
    nonce: Uint8Array,
    ciphertext: Uint8Array,
    tag: Uint8Array,
    options: { signal?: AbortSignal } = {},
): Promise<Uint8Array> {
    throwIfAborted(options.signal);
    const subtle = subtleCrypto();
    try {
        const key = await subtle.importKey("raw", source(keyBytes), "AES-GCM", false, ["decrypt"]);
        throwIfAborted(options.signal);
        const sealed = concatBytes([ciphertext, tag]);
        return new Uint8Array(
            await subtle.decrypt({ name: "AES-GCM", iv: source(nonce), tagLength: 128 }, key, source(sealed)),
        );
    } catch (error) {
        if (error instanceof PqcError) throw error;
        throw new PqcError("PQC_DECRYPT_FAILED", "AES-256-GCM decryption failed", { cause: error });
    }
}

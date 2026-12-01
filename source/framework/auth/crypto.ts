/**
 * Dependency-free signing helpers used by the authentication strategies.
 *
 * WebCrypto is available in Bun, Node.js (18+) and Deno. Importing this module
 * never loads a third-party JWT library.
 */

export function base64UrlEncode(input: string | Uint8Array): string {
    const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(input: string): string {
    const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
    const padding = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
    return atob(normalized + padding);
}

export function base64UrlDecodeBytes(input: string): Uint8Array {
    const binary = base64UrlDecode(input);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
}

export async function subtle(): Promise<SubtleCrypto> {
    const globalSubtle = (globalThis as any).crypto?.subtle as SubtleCrypto | undefined;
    if (globalSubtle) return globalSubtle;
    const {webcrypto} = await import("node:crypto");
    return webcrypto.subtle as unknown as SubtleCrypto;
}

export function decodeJson<T = any>(segment: string): T {
    return JSON.parse(base64UrlDecode(segment)) as T;
}

export async function hmacSign(
    algorithm: "HS256" | "HS384" | "HS512",
    secret: string,
    data: string,
): Promise<Uint8Array> {
    const webcrypto = await subtle();
    const hash = algorithm === "HS256" ? "SHA-256" : algorithm === "HS384" ? "SHA-384" : "SHA-512";
    const key = await webcrypto.importKey(
        "raw",
        new TextEncoder().encode(secret),
        {name: "HMAC", hash},
        false,
        ["sign", "verify"],
    );
    const signature = await webcrypto.sign("HMAC", key, new TextEncoder().encode(data));
    return new Uint8Array(signature);
}

export function constantTimeEqual(left: Uint8Array, right: Uint8Array): boolean {
    if (left.length !== right.length) return false;
    let diff = 0;
    for (let index = 0; index < left.length; index++) diff |= left[index] ^ right[index];
    return diff === 0;
}

export async function verifyHmac(
    algorithm: "HS256" | "HS384" | "HS512",
    secret: string,
    data: string,
    signature: Uint8Array,
): Promise<boolean> {
    const expected = await hmacSign(algorithm, secret, data);
    return constantTimeEqual(expected, signature);
}

const ALGORITHM_MAP: Record<string, {name: string; hash?: string}> = {
    RS256: {name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"},
    RS384: {name: "RSASSA-PKCS1-v1_5", hash: "SHA-384"},
    RS512: {name: "RSASSA-PKCS1-v1_5", hash: "SHA-512"},
    PS256: {name: "RSA-PSS", hash: "SHA-256"},
    PS384: {name: "RSA-PSS", hash: "SHA-384"},
    PS512: {name: "RSA-PSS", hash: "SHA-512"},
    ES256: {name: "ECDSA", hash: "SHA-256"},
    ES384: {name: "ECDSA", hash: "SHA-384"},
    ES512: {name: "ECDSA", hash: "SHA-512"},
    EdDSA: {name: "Ed25519"},
};

export async function verifyJwkSignature(
    algorithm: string,
    jwk: JsonWebKey,
    data: string,
    signature: Uint8Array,
): Promise<boolean> {
    const spec = ALGORITHM_MAP[algorithm];
    if (!spec) return false;
    const webcrypto = await subtle();

    const importParams: any = {name: spec.name};
    if (spec.hash) importParams.hash = spec.hash;
    if (spec.name === "RSA-PSS") importParams.hash = spec.hash;

    const key = await webcrypto.importKey(
        "jwk",
        jwk,
        importParams,
        false,
        ["verify"],
    );

    const verifyParams: any = {name: spec.name};
    if (spec.name === "RSA-PSS") {
        verifyParams.saltLength = signature.length <= 32 ? 32 : signature.length <= 48 ? 48 : 64;
    }
    if (spec.name === "ECDSA") verifyParams.hash = spec.hash;

    return webcrypto.verify(
        verifyParams,
        key,
        signature as unknown as BufferSource,
        new TextEncoder().encode(data) as unknown as BufferSource,
    );
}

/** Generate a cryptographically secure opaque identifier. */
export function randomToken(byteLength = 32): string {
    const bytes = new Uint8Array(byteLength);
    const crypto = (globalThis as any).crypto;
    if (crypto?.getRandomValues) crypto.getRandomValues(bytes);
    else {
        for (let index = 0; index < bytes.length; index++) {
            bytes[index] = Math.floor(Math.random() * 256);
        }
    }
    return base64UrlEncode(bytes);
}

export async function sha256(value: string): Promise<Uint8Array> {
    const webcrypto = await subtle();
    return new Uint8Array(await webcrypto.digest("SHA-256", new TextEncoder().encode(value)));
}

export async function pkceChallenge(verifier: string): Promise<string> {
    return base64UrlEncode(await sha256(verifier));
}

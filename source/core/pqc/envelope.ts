import type {
    PqcAlgorithm,
    PqcEnvelope,
    PqcKeyUsage,
    PqcScheme,
} from "../../types/pqc.ts";
import {
    PQC_AAD_CHECK_BYTES,
    PQC_AAD_DOMAIN,
    PQC_AAD_KEY_BYTES,
    PQC_ALGORITHM_META,
    PQC_DEM_KEY_BYTES,
    PQC_ENVELOPE_VERSION,
    PQC_KDF_DOMAIN,
    PQC_NONCE_BYTES,
    PQC_SALT_BYTES,
    PQC_SCHEMES,
    PQC_TAG_BYTES,
    isPqcScheme,
    schemeInfo,
} from "./constants.ts";
import {PqcError, throwIfAborted} from "./errors.ts";
import {
    asBytes,
    concatBytes,
    decodeBase64Url,
    encodeBase64Url,
    equalBytes,
    isBase64Url,
    utf8,
    wipe,
} from "./bytes.ts";
import {aesGcmDecrypt, aesGcmEncrypt, hkdfSha256, hmacSha256, randomBytes} from "./crypto.ts";
import type {PqcProvider} from "./provider.ts";

export interface PqcResolvedKey {
    id: string;
    version: number;
    algorithm: PqcAlgorithm;
    usage: PqcKeyUsage;
    secretKey?: Uint8Array;
    publicKey?: Uint8Array;
}

export interface PqcBuildEnvelopeOptions {
    provider: PqcProvider;
    scheme: PqcScheme;
    key: PqcResolvedKey;
    plaintext: Uint8Array;
    aad?: string;
    signal?: AbortSignal;
}

export interface PqcOpenEnvelopeOptions {
    provider: PqcProvider;
    envelope: PqcEnvelope;
    key: PqcResolvedKey;
    aad?: string;
    signal?: AbortSignal;
}

export interface PqcParseOptions {
    maxBytes?: number;
}

export function kdfInfo(
    scheme: PqcScheme,
    keyId: string,
    keyVersion: number,
): Uint8Array {
    const info = PQC_SCHEMES[scheme];
    return concatBytes([
        utf8(PQC_KDF_DOMAIN),
        utf8(JSON.stringify([
            PQC_ENVELOPE_VERSION,
            info.id,
            info.kem,
            info.dem,
            keyId,
            keyVersion,
            "kem",
        ])),
    ]);
}

function aadInput(aad?: string): Uint8Array {
    return concatBytes([utf8(PQC_AAD_DOMAIN), utf8(aad ?? "")]);
}

/**
 * Build a self-describing envelope.
 *
 * The AAD is authenticated by storing a keyed verifier inside the AEAD
 * plaintext. That lets decryption distinguish "wrong AAD" (`PQC_AAD_MISMATCH`)
 * from tampered ciphertext/tag (`PQC_DECRYPT_FAILED`) without storing the AAD.
 */
export async function buildEnvelope(options: PqcBuildEnvelopeOptions): Promise<PqcEnvelope> {
    const {provider, scheme, key, plaintext, aad, signal} = options;
    if (key.usage !== "kem") {
        throw new PqcError("PQC_KEY_USAGE_MISMATCH", "The resolved key is not a KEM key", {
            details: {keyId: key.id, usage: key.usage, expected: "kem"},
        });
    }
    if (!key.publicKey?.length) {
        throw new PqcError("PQC_KEY_PUBLIC_MISSING", `Key "${key.id}" version ${key.version} has no public key`);
    }
    throwIfAborted(signal);

    const info = schemeInfo(scheme);
    const encapsulated = await provider.encapsulate(info.kem, key.publicKey, {signal});
    const salt = randomBytes(PQC_SALT_BYTES);
    const nonce = randomBytes(PQC_NONCE_BYTES);
    let derived: Uint8Array | undefined;
    let demKey: Uint8Array | undefined;
    let aadKey: Uint8Array | undefined;
    let verifier: Uint8Array | undefined;
    try {
        derived = await hkdfSha256(
            encapsulated.sharedSecret,
            salt,
            kdfInfo(scheme, key.id, key.version),
            PQC_DEM_KEY_BYTES + PQC_AAD_KEY_BYTES,
            {signal},
        );
        demKey = derived.slice(0, PQC_DEM_KEY_BYTES);
        aadKey = derived.slice(PQC_DEM_KEY_BYTES);
        verifier = await hmacSha256(aadKey, aadInput(aad), {signal});
        throwIfAborted(signal);
        const sealed = await aesGcmEncrypt(
            demKey,
            nonce,
            concatBytes([verifier, plaintext]),
            {signal},
        );
        return {
            v: PQC_ENVELOPE_VERSION,
            kind: "pqc-envelope",
            scheme,
            kem: info.kem,
            dem: info.dem,
            keyId: key.id,
            keyVersion: key.version,
            encapsulation: encodeBase64Url(encapsulated.ciphertext),
            salt: encodeBase64Url(salt),
            nonce: encodeBase64Url(nonce),
            tag: encodeBase64Url(sealed.tag),
            ciphertext: encodeBase64Url(sealed.ciphertext),
            createdAt: new Date().toISOString(),
        };
    } finally {
        wipe(encapsulated.sharedSecret);
        wipe(derived);
        wipe(demKey);
        wipe(aadKey);
        wipe(verifier);
    }
}

/** Decrypt an envelope. Any authentication failure returns no partial output. */
export async function openEnvelope(options: PqcOpenEnvelopeOptions): Promise<Uint8Array> {
    const {provider, envelope, key, aad, signal} = options;
    if (key.usage !== "kem") {
        throw new PqcError("PQC_KEY_USAGE_MISMATCH", "The resolved key is not a KEM key", {
            details: {keyId: key.id, usage: key.usage, expected: "kem"},
        });
    }
    if (!key.secretKey?.length) {
        throw new PqcError("PQC_KEY_DESTROYED", `Key "${key.id}" version ${key.version} has no secret material`);
    }
    throwIfAborted(signal);

    const info = schemeInfo(envelope.scheme);
    let encapsulation: Uint8Array;
    let salt: Uint8Array;
    let nonce: Uint8Array;
    let tag: Uint8Array;
    let ciphertext: Uint8Array;
    try {
        encapsulation = decodeBase64Url(envelope.encapsulation);
        salt = decodeBase64Url(envelope.salt);
        nonce = decodeBase64Url(envelope.nonce);
        tag = decodeBase64Url(envelope.tag);
        ciphertext = decodeBase64Url(envelope.ciphertext);
    } catch (error) {
        throw new PqcError("PQC_ENVELOPE_INVALID", "The envelope contains invalid base64url material", {cause: error});
    }

    const sharedSecret = await provider.decapsulate(info.kem, key.secretKey, encapsulation, {signal});
    let derived: Uint8Array | undefined;
    let demKey: Uint8Array | undefined;
    let aadKey: Uint8Array | undefined;
    let body: Uint8Array | undefined;
    try {
        derived = await hkdfSha256(
            sharedSecret,
            salt,
            kdfInfo(envelope.scheme, envelope.keyId, envelope.keyVersion),
            PQC_DEM_KEY_BYTES + PQC_AAD_KEY_BYTES,
            {signal},
        );
        demKey = derived.slice(0, PQC_DEM_KEY_BYTES);
        aadKey = derived.slice(PQC_DEM_KEY_BYTES);
        body = await aesGcmDecrypt(demKey, nonce, ciphertext, tag, {signal});
        if (body.length < PQC_AAD_CHECK_BYTES) {
            throw new PqcError("PQC_ENVELOPE_INVALID", "The envelope plaintext is truncated");
        }
        const verifier = body.slice(0, PQC_AAD_CHECK_BYTES);
        const expected = await hmacSha256(aadKey, aadInput(aad), {signal});
        if (!equalBytes(verifier, expected)) {
            throw new PqcError("PQC_AAD_MISMATCH", "The authenticated additional data does not match");
        }
        return body.slice(PQC_AAD_CHECK_BYTES);
    } finally {
        wipe(sharedSecret);
        wipe(derived);
        wipe(demKey);
        wipe(aadKey);
        wipe(body);
        wipe(key.secretKey);
    }
}

function assertNonEmptyString(value: unknown, field: string): asserts value is string {
    if (typeof value !== "string" || !value.length) {
        throw new PqcError("PQC_ENVELOPE_INVALID", `Envelope field "${field}" must be a non-empty string`);
    }
}

function assertBase64(value: unknown, field: string): asserts value is string {
    if (!isBase64Url(value)) {
        throw new PqcError("PQC_ENVELOPE_INVALID", `Envelope field "${field}" must be base64url`);
    }
}

function decodeMaterial(value: string, field: string): Uint8Array {
    try {
        return decodeBase64Url(value);
    } catch (error) {
        throw new PqcError("PQC_ENVELOPE_INVALID", `Envelope field "${field}" is not valid base64url`, {cause: error});
    }
}

export function parsePqcEnvelope(value: unknown, options: PqcParseOptions = {}): PqcEnvelope {
    let input: any = value;
    if (typeof input === "string") {
        const maxBytes = options.maxBytes ?? 64 * 1024 * 1024;
        // The serialized envelope is base64url plus fixed metadata. Keep a
        // generous safety cap so tiny payload limits do not reject every
        // envelope, while still refusing an obviously huge document.
        const safetyLimit = Math.max(maxBytes * 4 + 64 * 1024, 128 * 1024);
        if (input.length > safetyLimit) {
            throw new PqcError("PQC_PAYLOAD_TOO_LARGE", "The serialized envelope exceeds the configured payload limit");
        }
        try {
            input = JSON.parse(input);
        } catch (error) {
            throw new PqcError("PQC_ENVELOPE_INVALID", "The envelope is not valid JSON", {cause: error});
        }
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new PqcError("PQC_ENVELOPE_INVALID", "The envelope must be an object");
    }
    if (input.v !== PQC_ENVELOPE_VERSION) {
        throw new PqcError(
            "PQC_ENVELOPE_VERSION_UNSUPPORTED",
            `Envelope version "${String(input.v)}" is not supported`,
            {details: {supported: [PQC_ENVELOPE_VERSION]}},
        );
    }
    if (input.kind !== "pqc-envelope") {
        throw new PqcError("PQC_ENVELOPE_INVALID", "The object is not a PQC envelope");
    }
    if (!isPqcScheme(input.scheme)) {
        throw new PqcError("PQC_UNKNOWN_SCHEME", `Unknown PQC scheme "${String(input.scheme)}"`, {
            details: {supported: Object.keys(PQC_SCHEMES)},
        });
    }
    const scheme = input.scheme as PqcScheme;
    const info = PQC_SCHEMES[scheme];
    if (input.kem !== info.kem || input.dem !== info.dem) {
        throw new PqcError("PQC_ENVELOPE_INVALID", "Envelope algorithms do not match its scheme", {
            details: {scheme: info.id, expectedKem: info.kem, expectedDem: info.dem},
        });
    }
    assertNonEmptyString(input.keyId, "keyId");
    if (!Number.isInteger(input.keyVersion) || input.keyVersion < 1) {
        throw new PqcError("PQC_ENVELOPE_INVALID", 'Envelope field "keyVersion" must be a positive integer');
    }
    for (const field of ["encapsulation", "salt", "nonce", "tag", "ciphertext"]) {
        assertBase64(input[field], field);
    }
    assertNonEmptyString(input.createdAt, "createdAt");

    const nonce = decodeMaterial(input.nonce, "nonce");
    if (nonce.length !== PQC_NONCE_BYTES) {
        throw new PqcError("PQC_ENVELOPE_INVALID", `Envelope nonce must be ${PQC_NONCE_BYTES} bytes`);
    }
    const salt = decodeMaterial(input.salt, "salt");
    if (salt.length !== PQC_SALT_BYTES) {
        throw new PqcError("PQC_ENVELOPE_INVALID", `Envelope salt must be ${PQC_SALT_BYTES} bytes`);
    }
    const tag = decodeMaterial(input.tag, "tag");
    if (tag.length !== PQC_TAG_BYTES) {
        throw new PqcError("PQC_ENVELOPE_INVALID", `Envelope tag must be ${PQC_TAG_BYTES} bytes`);
    }
    const encapsulation = decodeMaterial(input.encapsulation, "encapsulation");
    const expectedEncapsulation = PQC_ALGORITHM_META[info.kem].ciphertextBytes!;
    if (encapsulation.length !== expectedEncapsulation) {
        throw new PqcError(
            "PQC_ENVELOPE_INVALID",
            `Envelope encapsulation for "${info.kem}" must be ${expectedEncapsulation} bytes`,
            {details: {algorithm: info.kem, length: encapsulation.length, expected: expectedEncapsulation}},
        );
    }

    return {
        v: PQC_ENVELOPE_VERSION,
        kind: "pqc-envelope",
        scheme,
        kem: info.kem,
        dem: info.dem,
        keyId: input.keyId,
        keyVersion: input.keyVersion,
        encapsulation: input.encapsulation,
        salt: input.salt,
        nonce: input.nonce,
        tag: input.tag,
        ciphertext: input.ciphertext,
        createdAt: input.createdAt,
    };
}

/** Cheap format detection that never decrypts and never touches a key. */
export function envelopeFormat(value: unknown): "pqc-envelope" | "vault-aes-256-gcm" | "unknown" {
    let input: any = value;
    if (typeof input === "string") {
        try {
            input = JSON.parse(input);
        } catch {
            return "unknown";
        }
    }
    if (!input || typeof input !== "object") return "unknown";
    if (input.kind === "pqc-envelope") return "pqc-envelope";
    if (input.v === 1 && input.algorithm === "aes-256-gcm" && typeof input.ciphertext === "string") {
        return "vault-aes-256-gcm";
    }
    return "unknown";
}

export function isPqcEnvelope(value: unknown): value is PqcEnvelope {
    return typeof value === "object"
        && value !== null
        && (value as any).kind === "pqc-envelope"
        && (value as any).v === PQC_ENVELOPE_VERSION;
}

export function payloadBytes(plaintext: string | Uint8Array): number {
    return asBytes(plaintext).length;
}

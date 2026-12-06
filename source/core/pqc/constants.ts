import type {
    PqcAlgorithm,
    PqcAlgorithmInfo,
    PqcDemAlgorithm,
    PqcKemAlgorithm,
    PqcScheme,
    PqcSchemeInfo,
    PqcSignatureAlgorithm,
} from "../../types/pqc.ts";

/** Envelope and signature format version. Unknown versions fail closed. */
export const PQC_ENVELOPE_VERSION = 1;
export const PQC_SIGNATURE_VERSION = 1;

/** Domain separation prefixes. Never rename an existing value. */
export const PQC_SIGNATURE_DOMAIN = "raiton.pqc.signature.v1";
export const PQC_AAD_DOMAIN = "raiton.pqc.aad.v1";
export const PQC_KDF_DOMAIN = "raiton.pqc.kdf.v1";

export const PQC_DEFAULT_SCHEME: PqcScheme = "hybrid-x25519-ml-kem-768";
export const PQC_DEFAULT_SIGNATURE: PqcSignatureAlgorithm = "ml-dsa-65";
export const PQC_DEFAULT_PAYLOAD_BYTES = 16 * 1024 * 1024;

export const PQC_DEM_ALGORITHM: PqcDemAlgorithm = "aes-256-gcm";
export const PQC_NONCE_BYTES = 12;
export const PQC_SALT_BYTES = 32;
export const PQC_TAG_BYTES = 16;
export const PQC_DEM_KEY_BYTES = 32;
export const PQC_AAD_KEY_BYTES = 32;
export const PQC_AAD_CHECK_BYTES = 32;

export const PQC_KEM_ALGORITHMS: PqcKemAlgorithm[] = [
    "x25519",
    "ml-kem-768",
    "ml-kem-1024",
    "x25519+ml-kem-768",
    "x25519+ml-kem-1024",
];

export const PQC_SIGNATURE_ALGORITHMS: PqcSignatureAlgorithm[] = [
    "ml-dsa-44",
    "ml-dsa-65",
    "ml-dsa-87",
    "slh-dsa-sha2-128f",
    "slh-dsa-sha2-128s",
    "slh-dsa-sha2-192s",
    "slh-dsa-sha2-256s",
];

export const PQC_ALGORITHMS: PqcAlgorithm[] = [
    ...PQC_KEM_ALGORITHMS,
    ...PQC_SIGNATURE_ALGORITHMS,
];

export const PQC_SCHEMES: Record<PqcScheme, PqcSchemeInfo> = {
    "hybrid-x25519-ml-kem-768": {
        id: "hybrid-x25519-ml-kem-768",
        kem: "x25519+ml-kem-768",
        dem: PQC_DEM_ALGORITHM,
        hybrid: true,
        version: 1,
    },
    "ml-kem-768": {
        id: "ml-kem-768",
        kem: "ml-kem-768",
        dem: PQC_DEM_ALGORITHM,
        hybrid: false,
        version: 1,
    },
    "ml-kem-1024": {
        id: "ml-kem-1024",
        kem: "ml-kem-1024",
        dem: PQC_DEM_ALGORITHM,
        hybrid: false,
        version: 1,
    },
};

export const PQC_SCHEME_IDS = Object.keys(PQC_SCHEMES) as PqcScheme[];

interface AlgorithmMeta {
    family: "kem" | "signature";
    standard: string;
    securityLevel: number;
    publicKeyBytes: number;
    secretKeyBytes: number;
    signatureBytes?: number;
    ciphertextBytes?: number;
}

/**
 * Byte sizes documented by FIPS 203/204/205 and RFC 7748. Composite entries
 * use Raiton's length-prefixed part encoding, hence the extra 8 bytes.
 */
export const PQC_ALGORITHM_META: Record<PqcAlgorithm, AlgorithmMeta> = {
    x25519: {
        family: "kem",
        standard: "RFC 7748",
        securityLevel: 128,
        publicKeyBytes: 32,
        // PKCS#8 DER export from WebCrypto for an X25519 private key.
        secretKeyBytes: 48,
        ciphertextBytes: 32,
    },
    "ml-kem-768": {
        family: "kem",
        standard: "FIPS 203",
        securityLevel: 192,
        publicKeyBytes: 1184,
        secretKeyBytes: 2400,
        ciphertextBytes: 1088,
    },
    "ml-kem-1024": {
        family: "kem",
        standard: "FIPS 203",
        securityLevel: 256,
        publicKeyBytes: 1568,
        secretKeyBytes: 3168,
        ciphertextBytes: 1568,
    },
    "x25519+ml-kem-768": {
        family: "kem",
        standard: "FIPS 203 + RFC 7748",
        securityLevel: 192,
        publicKeyBytes: 32 + 1184 + 8,
        secretKeyBytes: 48 + 2400 + 8,
        ciphertextBytes: 32 + 1088 + 8,
    },
    "x25519+ml-kem-1024": {
        family: "kem",
        standard: "FIPS 203 + RFC 7748",
        securityLevel: 256,
        publicKeyBytes: 32 + 1568 + 8,
        secretKeyBytes: 48 + 3168 + 8,
        ciphertextBytes: 32 + 1568 + 8,
    },
    "ml-dsa-44": {
        family: "signature",
        standard: "FIPS 204",
        securityLevel: 128,
        publicKeyBytes: 1312,
        secretKeyBytes: 2560,
        signatureBytes: 2420,
    },
    "ml-dsa-65": {
        family: "signature",
        standard: "FIPS 204",
        securityLevel: 192,
        publicKeyBytes: 1952,
        secretKeyBytes: 4032,
        signatureBytes: 3309,
    },
    "ml-dsa-87": {
        family: "signature",
        standard: "FIPS 204",
        securityLevel: 256,
        publicKeyBytes: 2592,
        secretKeyBytes: 4896,
        signatureBytes: 4627,
    },
    "slh-dsa-sha2-128f": {
        family: "signature",
        standard: "FIPS 205",
        securityLevel: 128,
        publicKeyBytes: 32,
        secretKeyBytes: 64,
        signatureBytes: 17088,
    },
    "slh-dsa-sha2-128s": {
        family: "signature",
        standard: "FIPS 205",
        securityLevel: 128,
        publicKeyBytes: 32,
        secretKeyBytes: 64,
        signatureBytes: 7856,
    },
    "slh-dsa-sha2-192s": {
        family: "signature",
        standard: "FIPS 205",
        securityLevel: 192,
        publicKeyBytes: 48,
        secretKeyBytes: 96,
        signatureBytes: 16224,
    },
    "slh-dsa-sha2-256s": {
        family: "signature",
        standard: "FIPS 205",
        securityLevel: 256,
        publicKeyBytes: 64,
        secretKeyBytes: 128,
        signatureBytes: 29792,
    },
};

export function isKemAlgorithm(value: unknown): value is PqcKemAlgorithm {
    return typeof value === "string" && (PQC_KEM_ALGORITHMS as string[]).includes(value);
}

export function isSignatureAlgorithm(value: unknown): value is PqcSignatureAlgorithm {
    return typeof value === "string" && (PQC_SIGNATURE_ALGORITHMS as string[]).includes(value);
}

export function isPqcAlgorithm(value: unknown): value is PqcAlgorithm {
    return isKemAlgorithm(value) || isSignatureAlgorithm(value);
}

export function isPqcScheme(value: unknown): value is PqcScheme {
    return typeof value === "string" && (PQC_SCHEME_IDS as string[]).includes(value);
}

export function algorithmInfo(algorithm: PqcAlgorithm, available = true): PqcAlgorithmInfo {
    const meta = PQC_ALGORITHM_META[algorithm];
    return {
        id: algorithm,
        family: meta.family,
        standard: meta.standard,
        securityLevel: meta.securityLevel,
        available,
    };
}

export function schemeInfo(scheme: PqcScheme): PqcSchemeInfo {
    return PQC_SCHEMES[scheme];
}

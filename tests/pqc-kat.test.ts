import { createHash } from "node:crypto";
import { describe, expect, it } from "bun:test";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128s } from "@noble/post-quantum/slh-dsa.js";
import { NoblePqcProvider } from "../source/core/pqc/noble-provider.ts";
import { PQC_ALGORITHM_META } from "../source/core/pqc/constants.ts";

function sha256(value: Uint8Array): string {
    return createHash("sha256").update(value).digest("hex");
}

function bytes(length: number, start = 0): Uint8Array {
    return Uint8Array.from({ length }, (_, index) => (start + index) % 256);
}

/**
 * Known-answer vectors from deterministic FIPS 203/204/205 key generation.
 *
 * The provider wraps the audited noble implementation; these hashes make a
 * silent parameter-set change (wrong ML-KEM rank, wrong ML-DSA security level,
 * wrong SLH-DSA variant) fail loudly.
 */
describe("PQC known-answer tests", () => {
    it("ML-KEM-768 deterministic keygen and encapsulation", () => {
        const keypair = ml_kem768.keygen(bytes(ml_kem768.lengths.seed!));
        expect(sha256(keypair.publicKey)).toBe("0b7934c83125c788995e2ba6bd761e33046b3e40571be53e023309a29f398cc9");
        expect(sha256(keypair.secretKey)).toBe("dac268bde6a8dd238e9887117d6b664e7a7a9350ad6b7c08a948e504809572a5");

        const encapsulated = ml_kem768.encapsulate(keypair.publicKey, bytes(ml_kem768.lengths.msgRand!));
        expect(sha256(encapsulated.cipherText)).toBe(
            "39826fe40dc54a3fef68b7c228ed8fb22931012b6fa3bd3e7f204d54db0ac1e1",
        );
        expect(sha256(encapsulated.sharedSecret)).toBe(
            "0118707cb4fee1ea9004263262448f62d25696336983f298091637c25f1a12dd",
        );
        expect(sha256(ml_kem768.decapsulate(encapsulated.cipherText, keypair.secretKey))).toBe(
            "0118707cb4fee1ea9004263262448f62d25696336983f298091637c25f1a12dd",
        );
    });

    it("ML-DSA-65 deterministic keygen and signing", () => {
        const keypair = ml_dsa65.keygen(bytes(ml_dsa65.lengths.seed!));
        expect(sha256(keypair.publicKey)).toBe("d666806e11cee19a7c989f7445f90dd419cf4d2d51db8c0fdb4c0f0a542238c9");
        expect(sha256(keypair.secretKey)).toBe("9f1e24f47795fe50040384e3d6183988047170fa2d866406b70fe0a3f8216063");
        const signature = ml_dsa65.sign(new TextEncoder().encode("raiton-kat"), keypair.secretKey, {
            extraEntropy: false,
        });
        expect(sha256(signature)).toBe("c5a22234314bb040f1faa718f79203b0dafdbf9b49236db73876dd6d5e809fb6");
        expect(ml_dsa65.verify(signature, new TextEncoder().encode("raiton-kat"), keypair.publicKey)).toBe(true);
    });

    it("SLH-DSA-SHA2-128s deterministic keygen and signing", () => {
        const keypair = slh_dsa_sha2_128s.keygen(bytes(slh_dsa_sha2_128s.lengths.seed!));
        expect(sha256(keypair.publicKey)).toBe("9d5b69aa74c4939468bae5108568a4d0926f2532c96b0742eda0a7eff4c99c3e");
        expect(sha256(keypair.secretKey)).toBe("c6222658caa895a591af74d9f8c85d160962d253a782edf95875bbb3acee0a07");
        const signature = slh_dsa_sha2_128s.sign(new TextEncoder().encode("raiton-kat"), keypair.secretKey, {
            extraEntropy: false,
        });
        expect(sha256(signature)).toBe("1d078facf98f8016276b8893c823d219b13b806ec146fa59ce31d443934a6bfb");
        expect(slh_dsa_sha2_128s.verify(signature, new TextEncoder().encode("raiton-kat"), keypair.publicKey)).toBe(
            true,
        );
    }, 30_000);

    it("the provider exposes exactly the documented byte sizes", async () => {
        const provider = new NoblePqcProvider();
        await provider.ready();
        for (const algorithm of ["ml-kem-768", "ml-dsa-65", "slh-dsa-sha2-128s"] as const) {
            const keypair = await provider.generateKeyPair(algorithm);
            expect({ algorithm, length: keypair.publicKey.length }).toEqual({
                algorithm,
                length: PQC_ALGORITHM_META[algorithm].publicKeyBytes,
            });
            expect({ algorithm, length: keypair.secretKey.length }).toEqual({
                algorithm,
                length: PQC_ALGORITHM_META[algorithm].secretKeyBytes,
            });
        }
    });
});

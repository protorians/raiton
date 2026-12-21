import { afterEach, describe, expect, it } from "bun:test";
import type {
    PqcAlgorithm,
    PqcKemAlgorithm,
    PqcProviderCapabilities,
    PqcSignatureAlgorithm,
} from "../source/types/pqc.ts";
import {
    resolvePqcProvider,
    registerPqcProvider,
    listPqcProviders,
    unregisterPqcProvider,
} from "../source/core/pqc/provider-registry.ts";
import { NoblePqcProvider } from "../source/core/pqc/noble-provider.ts";
import { WebCryptoPqcProvider } from "../source/core/pqc/web-crypto-provider.ts";
import { assertProviderSupports, type PqcProvider } from "../source/core/pqc/provider.ts";
import { PqcError } from "../source/core/pqc/errors.ts";

class FakeProvider implements PqcProvider {
    public readonly name = "fake";

    capabilities(): PqcProviderCapabilities {
        return {
            provider: this.name,
            algorithms: [{ id: "x25519", family: "kem", standard: "RFC 7748", available: true }],
            kem: ["x25519"],
            signature: [],
        };
    }

    async generateKeyPair(algorithm: PqcAlgorithm) {
        if (algorithm !== "x25519") throw new PqcError("PQC_ALGORITHM_UNAVAILABLE", "unsupported");
        return { publicKey: new Uint8Array(32), secretKey: new Uint8Array(32) };
    }

    async encapsulate(algorithm: PqcKemAlgorithm) {
        if (algorithm !== "x25519") throw new PqcError("PQC_ALGORITHM_UNAVAILABLE", "unsupported");
        return { ciphertext: new Uint8Array(32), sharedSecret: new Uint8Array(32) };
    }

    async decapsulate(algorithm: PqcKemAlgorithm) {
        if (algorithm !== "x25519") throw new PqcError("PQC_ALGORITHM_UNAVAILABLE", "unsupported");
        return new Uint8Array(32);
    }

    async sign(algorithm: PqcSignatureAlgorithm) {
        throw new PqcError("PQC_ALGORITHM_UNAVAILABLE", `unsupported ${algorithm}`);
    }

    async verify() {
        return false;
    }

    exportPublicKey(_algorithm: PqcAlgorithm, publicKey: Uint8Array) {
        return Buffer.from(publicKey).toString("base64url");
    }

    importPublicKey(_algorithm: PqcAlgorithm, encoded: string) {
        return new Uint8Array(Buffer.from(encoded, "base64url"));
    }
}

afterEach(() => {
    unregisterPqcProvider("fixture");
});

describe("PQC providers", () => {
    it("reports only algorithms it can really execute", async () => {
        const provider = new FakeProvider();
        expect(provider.capabilities().kem).toEqual(["x25519"]);
        expect(provider.capabilities().signature).toEqual([]);
        expect(() => assertProviderSupports(provider, "ml-dsa-65")).toThrow(PqcError);
        expect(() => assertProviderSupports(provider, "x25519")).not.toThrow();

        const webcrypto = new WebCryptoPqcProvider();
        await webcrypto.ready();
        expect(webcrypto.capabilities().kem).toEqual(["x25519"]);
        expect(webcrypto.capabilities().signature).toEqual([]);
    });

    it("resolves auto, webcrypto, noble and custom providers", async () => {
        const auto = await resolvePqcProvider("auto");
        expect(auto.capabilities().kem).toContain("x25519+ml-kem-768");
        await auto.close?.();

        const noble = await resolvePqcProvider("noble");
        expect(noble.name).toBe("noble");
        expect(noble.capabilities().signature).toContain("ml-dsa-65");
        await noble.close?.();

        registerPqcProvider("fixture", () => new FakeProvider());
        expect(listPqcProviders()).toContain("fixture");
        const custom = await resolvePqcProvider("fixture");
        expect(custom.name).toBe("fake");
    });

    it("refuses an unknown provider with the supported list", async () => {
        try {
            await resolvePqcProvider("missing-provider");
            throw new Error("should have failed");
        } catch (error: any) {
            expect(error.code).toBe("PQC_PROVIDER_UNAVAILABLE");
            expect(error.details.supported).toContain("noble");
        }
    });

    it("does not announce post-quantum algorithms before the noble module is ready", () => {
        const noble = new NoblePqcProvider();
        expect(noble.capabilities().kem).toEqual(["x25519"]);
        expect(noble.capabilities().signature).toEqual([]);
    });
});

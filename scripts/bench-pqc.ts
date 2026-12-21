import { PqcRuntime } from "../source/core/pqc/runtime.ts";
import { PqcKeyring } from "../source/core/pqc/keyring.ts";
import { buildEnvelope } from "../source/core/pqc/envelope.ts";
import { schemeInfo } from "../source/core/pqc/constants.ts";
import { Vault } from "../source/core/vault/vault.ts";
import { LocalKeyProvider } from "../source/core/vault/local-provider.ts";

const CHECK = process.argv.includes("--check");
const ITERATIONS = Number(process.env.PQC_BENCH_ITERATIONS ?? 20);
const OVERHEAD_BUDGET = 0.05;

function now(): number {
    return Number(performance.now());
}

async function median(samples: number[]): Promise<number> {
    const sorted = [...samples].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)];
}

async function main(): Promise<void> {
    const vault = new Vault({
        provider: new LocalKeyProvider({
            masterKey: "benchmark-pqc-master-key-at-least-32-chars",
            keyPrefix: "bench",
        }),
    });
    const pqc = await PqcRuntime.create(
        {
            enabled: true,
            defaultKeyId: "bench-pqc",
            maxPayloadBytes: 1024 * 1024,
        },
        { vault },
    );
    const payload = "x".repeat(1024);

    const encryptSamples: number[] = [];
    const decryptSamples: number[] = [];
    const signSamples: number[] = [];
    const verifySamples: number[] = [];
    const baselineSamples: number[] = [];

    const info = schemeInfo("hybrid-x25519-ml-kem-768");
    const keyring = new PqcKeyring(vault.provider, pqc.provider, pqc.config);
    const key = await keyring.resolveForEncrypt("kem", info.kem);

    for (let index = 0; index < ITERATIONS; index++) {
        const envelopeStart = now();
        const envelope = await pqc.encrypt(payload);
        encryptSamples.push(now() - envelopeStart);

        const decryptStart = now();
        await pqc.decryptText(envelope);
        decryptSamples.push(now() - decryptStart);

        const signStart = now();
        const signature = await pqc.sign(payload);
        signSamples.push(now() - signStart);

        const verifyStart = now();
        await pqc.verify(payload, signature);
        verifySamples.push(now() - verifyStart);

        const baselineStart = now();
        await buildEnvelope({
            provider: pqc.provider,
            scheme: "hybrid-x25519-ml-kem-768",
            key,
            plaintext: new TextEncoder().encode(payload),
        });
        baselineSamples.push(now() - baselineStart);
    }

    const encryptMs = await median(encryptSamples);
    const decryptMs = await median(decryptSamples);
    const signMs = await median(signSamples);
    const verifyMs = await median(verifySamples);
    const baselineMs = await median(baselineSamples);
    const overheadMs = Math.max(0, encryptMs - baselineMs);
    const overheadRatio = encryptMs > 0 ? overheadMs / encryptMs : 0;

    const report = {
        iterations: ITERATIONS,
        provider: pqc.provider.name,
        providerVersion: pqc.provider.version,
        medianMs: {
            encrypt: encryptMs,
            decrypt: decryptMs,
            sign: signMs,
            verify: verifyMs,
            envelopeCryptoBaseline: baselineMs,
        },
        overheadMs,
        overheadRatio,
        overheadBudget: OVERHEAD_BUDGET,
        metrics: pqc.metricsSnapshot(),
        check: CHECK ? (overheadRatio <= OVERHEAD_BUDGET ? "pass" : "fail") : "skipped",
    };
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    await pqc.close();

    if (CHECK && overheadRatio > OVERHEAD_BUDGET) {
        process.exitCode = 1;
    }
}

main().catch((error) => {
    process.stderr.write(`${error?.code ?? error?.name ?? "ERROR"}: ${error?.message ?? error}\n`);
    process.exitCode = 1;
});

# Post-quantum encryption

> **Navigation:** [← vault](vault.md) | [kits →](kits.md)

Raiton's PQC module adds a reusable, opt-in layer above the Vault:

- hybrid KEM-DEM envelope encryption (`X25519 + ML-KEM-768`, AES-256-GCM);
- pure ML-KEM schemes when explicitly selected;
- detached ML-DSA and SLH-DSA signatures;
- key generation, rotation, revocation and crypto-shredding through the
  existing `VaultKeyProvider`;
- progressive migration from the existing Vault AES-GCM envelopes.

The module is **disabled by default**. Disabled, Raiton imports no optional
cryptography package, initialises no provider and performs no key lookup.

## Activation

```ts
// raiton.config.ts
export default {
  pqc: {
    enabled: true,
    provider: "auto",
    defaultScheme: "hybrid-x25519-ml-kem-768",
    defaultSignature: "ml-dsa-65",
    enforceHybrid: false,
    allowLegacyDecrypt: false,
    defaultKeyId: "app-pqc",
    maxPayloadBytes: 16 * 1024 * 1024,
  },
}
```

Install the optional provider once:

```bash
bun add @noble/post-quantum   # or: npm install @noble/post-quantum
```

`provider: "auto"` prefers native WebCrypto when it exposes post-quantum
algorithms and otherwise uses the audited noble package. `"webcrypto"` and
`"noble"` force one provider. An unknown provider, unknown scheme or unknown
signature algorithm fails configuration validation before the server listens.

## Hybrid envelope encryption

```ts
import {PqcRuntime} from "raiton/pqc"

const pqc = PqcRuntime.get()
const envelope = await pqc.encrypt("secret", {aad: "tenant:42"})
const plaintext = await pqc.decryptText(envelope, {aad: "tenant:42"})
```

The envelope is self-describing and algorithm-agile:

```json
{
  "v": 1,
  "kind": "pqc-envelope",
  "scheme": "hybrid-x25519-ml-kem-768",
  "kem": "x25519+ml-kem-768",
  "dem": "aes-256-gcm",
  "keyId": "app-pqc",
  "keyVersion": 1,
  "encapsulation": "…",
  "salt": "…",
  "nonce": "…",
  "tag": "…",
  "ciphertext": "…",
  "createdAt": "2026-12-06T10:00:00.000Z"
}
```

Encryption always generates a fresh KEM encapsulation and a fresh 96-bit
nonce. The shared secret is derived with HKDF-SHA256 using the envelope version,
scheme, KEM, DEM, key id, key version and usage as domain separation.

The AAD is optional, authenticated, and never stored in clear. A different AAD
fails with `PQC_AAD_MISMATCH`; a tampered ciphertext, tag, nonce, encapsulation,
version or key id fails closed with no plaintext prefix.

```ts
const pure = await pqc.encrypt("secret", {scheme: "ml-kem-768"})
```

Pure ML-KEM schemes are refused when `enforceHybrid: true`.

## JSON values and TypeBox contracts

```ts
import {t} from "raiton/contracts"

const JobPayload = t.object({id: t.number(), token: t.string()})

const sealed = await pqc.seal({id: 42, token: "…"}, {
  aad: "job:42",
  contract: JobPayload,
})
const value = await pqc.open(sealed, {aad: "job:42", contract: JobPayload})
```

`seal` rejects `NaN`, `Infinity`, `BigInt`, functions, `Date`, `Map`, `Set`,
`RegExp` and circular references. `open` validates and decodes the contract
before returning; it never returns a partially validated object.

## Signatures

```ts
const signature = await pqc.sign("payload", {algorithm: "ml-dsa-65"})
const valid = await pqc.verify("payload", signature)
```

Signatures are detached and versioned. The signed message includes a stable
domain prefix, the algorithm, key id and key version, which prevents algorithm
substitution and replay in another context.

```ts
const exported = await pqc.exportPublicKey({keyId: signature.keyId})
const verifiedElsewhere = await pqc.verify("payload", signature, {
  publicKey: exported.publicKey,
})
```

Supported signatures: `ml-dsa-44`, `ml-dsa-65`, `ml-dsa-87`,
`slh-dsa-sha2-128f`, `slh-dsa-sha2-128s`, `slh-dsa-sha2-192s` and
`slh-dsa-sha2-256s`. Only algorithms reported by the active provider are
announced as available.

## Key lifecycle

The Vault remains the authority for storage and versions.

```ts
await pqc.generateKeyPair({usage: "kem", algorithm: "ml-kem-768", keyId: "app-pqc"})
await pqc.rotate("app-pqc")       // new active version, old version readable
await pqc.revoke("app-pqc")       // every operation fails with PQC_KEY_REVOKED
await pqc.shred("app-pqc")        // secret material destroyed
```

| Status | Encrypt / sign | Decrypt / verify | Secret |
|---|---|---|---|
| `active` | yes | yes | available |
| `retired` | no | yes | available |
| `revoked` | no | no | refused |
| `destroyed` | no | no | destroyed |

A destroyed signature key keeps its public key so historical signatures can
still be verified. A destroyed KEM key can never decrypt again.

The default key is created lazily on first use when `pqc.defaultKeyId` is set.
A second scheme or signature usage gets a deterministic derived id
(`<default>:<algorithm>`) so schemes never rotate each other on every operation.

## Reusable outside HTTP

`PqcService` is a normal injectable service. It does not depend on a request,
a controller or a server.

```ts
import {PqcService, PqcRuntime} from "raiton/pqc"

await PqcRuntime.configureFromProject()

export class SecretService {
  constructor(private readonly pqc: PqcService) {}

  protect(value: string) {
    return this.pqc.encrypt(value, {aad: "service:secret"})
  }
}
```

The same instance works in a queue processor, an event subscriber, a resolver,
an MCP tool or a unit test. `PqcRuntime.get()` is strict: an application that
did not configure PQC gets `PQC_DISABLED` instead of an implicit provider.
For isolated tests use `createPqcHarness()` from `raiton/pqc`.

## Encrypted fields

```ts
import {Encrypted, decryptEntity, encryptEntity} from "raiton/pqc"

class Account {
  @Encrypted({
    scheme: "pqc",
    keyId: "app-pqc",
    aadContext: {tenant: "acme", field: "secret"},
  })
  secret = "…"

  @Encrypted({aad: "account.name"})
  name = "Ada"
}

const stored = await encryptEntity(vault, account, {pqc})
const clear = await decryptEntity(vault, stored, {pqc})
```

Fields without `scheme: "pqc"` keep the historical AES-GCM behavior.
`canonicalAad(context)` produces a deterministic AAD from an object whose keys
are sorted recursively.

## Migration from Vault AES-GCM

```ts
const inspection = pqc.inspect(legacyEnvelope)
// {format: "vault-aes-256-gcm", …}

const report = await pqc.migrate(legacyEnvelope, {aad: "account.secret"})
// {status: "migrated", from: "vault-aes-256-gcm", to: "pqc-envelope", envelope}

const batch = await pqc.migrateMany(envelopes)
// {total, migrated, skipped, unchanged, failed, failures, results}
```

- `allowLegacyDecrypt: true` is required for `decrypt` to read legacy
  envelopes; otherwise `PQC_LEGACY_DISABLED` is raised before any attempt.
- `migrate` preserves the AAD, never modifies or deletes the source, and is
  idempotent on an already-PQC envelope.
- Batch migration continues after a failure and aggregates stable error codes.
- `vault.encrypt` / `vault.decrypt` keep their classic semantics.

## CLI, manifest and health

```bash
bun raiton pqc doctor --json
bun raiton pqc keys --json
bun raiton pqc algorithms --json
```

`doctor` distinguishes a disabled module from an enabled but non-operational
one. `keys` lists metadata only: no secret key, seed or private material.
`algorithms` only marks an algorithm `available: true` when the provider really
supports it.

The manifest exposes `pqc.enabled`, the provider, schemes, signature
algorithms and a non-sensitive key inventory. Health exposes `ok`, `degraded` or
`down` with an actionable reason.

## Security notes and limits

- Cryptographic primitives come from WebCrypto or the audited noble package;
  Raiton implements no primitive itself.
- Every KEM, DEM, signature and usage is separated by a distinct domain
  prefix. KEM, signature and symmetric keys are not interchangeable.
- Temporary buffers are zeroised on a best-effort basis. JavaScript copies and
  the garbage collector mean this is not a hard guarantee.
- Payloads are processed in memory and bounded by `maxPayloadBytes`. Streaming
  encryption, TLS PQC, JWT PQC, KMS/HSM and automatic scheduled rotation are
  out of scope for this version.
- Rotation is triggered by the application or the operator.
- A missing optional dependency is an explicit diagnostic, never a silent
  fallback to a classic algorithm.

See [contributors/core/pqc.md](../contributors/core/pqc.md) for the provider
contract, envelope pipeline and internal invariants.

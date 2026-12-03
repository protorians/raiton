# Vault & cryptography

> **Navigation:** [← agents](agents.md) | [kits →](kits.md)

The vault adds the cryptographic lifecycle that hashing helpers lack: named keys, versions, envelope encryption, rotation, revocation and crypto-shredding.

## Configuration

```ts
// raiton.config.ts
export default {
  vault: {
    enabled: true,
    provider: "local",
    masterKeyEnv: "RAITON_VAULT_MASTER_KEY",
    defaultKeyId: "app",
  },
}
```

`local` is intended for development and testing. In production, register a KMS/HSM provider:

```ts
import {VaultRuntime} from "raiton/framework"

VaultRuntime.use(myKmsVault)
VaultRuntime.registerProvider("aws-kms", myKmsVault)
```

## Encryption

```ts
import {VaultRuntime} from "raiton/framework"

const vault = VaultRuntime.get()
const envelope = await vault.encrypt("secret", {aad: "user:42"})
const plaintext = await vault.decryptText(envelope, {aad: "user:42"})
```

The envelope contains `keyId`, `keyVersion`, `iv`, `tag` and `ciphertext`. Encrypting with a different AAD fails.

## Encrypted fields

```ts
import {Encrypted, encryptEntity, decryptEntity} from "raiton/framework"

class Account {
  @Encrypted()
  secret = "…"
}

const stored = await encryptEntity(vault, account)
const clear = await decryptEntity(vault, stored)
```

`encryptFields` / `decryptFields` cover non-decorated objects.

## Rotation and erasure

```ts
await vault.rotate("app")   // nouvelle version active
await vault.shred("app")    // révoque et détruit la matière de clé
```

Old envelopes remain decryptable until revocation. `shred` makes decryption impossible: it is the crypto-shredding primitive for GDPR erasure.

## Signing

```ts
const signature = await vault.sign("payload")
const valid = await vault.verify("payload", signature)
```

## CLI

```bash
bun raiton vault doctor --json
bun raiton vault keys --json
```

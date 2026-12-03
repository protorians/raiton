# Vault & cryptographie

> **Navigation :** [← agents](agents.md) | [kits →](kits.md)

Le vault ajoute le cycle de vie cryptographique qui manque aux helpers de hashing : clés nommées, versions, chiffrement d'enveloppe, rotation, révocation et crypto-shredding.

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

`local` est destiné au développement et aux tests. En production, enregistrez un provider KMS/HSM :

```ts
import {VaultRuntime} from "raiton/framework"

VaultRuntime.use(myKmsVault)
VaultRuntime.registerProvider("aws-kms", myKmsVault)
```

## Chiffrement

```ts
import {VaultRuntime} from "raiton/framework"

const vault = VaultRuntime.get()
const envelope = await vault.encrypt("secret", {aad: "user:42"})
const plaintext = await vault.decryptText(envelope, {aad: "user:42"})
```

L'enveloppe contient `keyId`, `keyVersion`, `iv`, `tag` et `ciphertext`. Un chiffrement avec un AAD différent échoue.

## Champs chiffrés

```ts
import {Encrypted, encryptEntity, decryptEntity} from "raiton/framework"

class Account {
  @Encrypted()
  secret = "…"
}

const stored = await encryptEntity(vault, account)
const clear = await decryptEntity(vault, stored)
```

`encryptFields` / `decryptFields` couvrent les objets non décorés.

## Rotation et effacement

```ts
await vault.rotate("app")   // nouvelle version active
await vault.shred("app")    // révoque et détruit la matière de clé
```

Les anciennes enveloppes restent déchiffrables jusqu'à la révocation. `shred` rend le déchiffrement impossible : c'est la primitive de crypto-shredding pour l'effacement RGPD.

## Signature

```ts
const signature = await vault.sign("payload")
const valid = await vault.verify("payload", signature)
```

## CLI

```bash
bun raiton vault doctor --json
bun raiton vault keys --json
```

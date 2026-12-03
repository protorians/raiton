# Encryption

> **Navigation:** [← env](env.md) | [injection →](injection.md)

The `Encryption` class lets you hash data and verify passwords.

## Example

```typescript
import { Encryption, HashAlgoEnum } from "raiton/framework"

const hasher = new Encryption(HashAlgoEnum.ARGON2ID)
const hash = await hasher.make("secret")
const valid = await hasher.checkPassword(hash as string, "secret")
```

## Why use it

- store secrets safely
- compare passwords
- derive keys

## How to use it

- use `ARGON2ID` for passwords
- use `SHA256` or `SHA512` for deterministic values

## Advantages

- several algorithms in a single API
- support for `argon2` and `bcrypt`

## Limitations

- some algorithms are heavier than others
- the choice of algorithm must match the use case

---

[← env](env.md) | [injection →](injection.md)

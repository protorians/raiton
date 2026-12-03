# Environment variables

> **Navigation:** [← runtime](runtime.md) | [encryption →](encryption.md)

Environment variables are used to configure the application without changing the code.

## Example

```typescript
import { env } from "raiton/framework"

const port = env<number>("PORT", 5711, "int")
const host = env("HOST", "0.0.0.0")
const debug = env<boolean>("DEBUG", false, "boolean")
```

## Why use it

- isolate secrets and runtime parameters
- avoid hard-coded values

## How to use it

- use `env()` to read a simple value
- use `envGroup()` if you want to group variables by prefix

## Advantages

- simple
- compatible with conventional `.env` practices

## Limitations

- boolean conversion remains basic
- you must watch out for missing values

---

[← runtime](runtime.md) | [encryption →](encryption.md)

# Security

> **Navigation:** [← body-parser](body-parser.md) | [csrf →](csrf.md)

Security plugins are used to protect a publicly exposed API.

## Available building blocks

- `Security.headers()`
- `Security.cors()`
- `Security.csrf()` — [Full documentation](csrf.md)
- `Security.rateLimit()`
- `Security.bodyLimit()`
- `Security.methodGuard()`
- Passport authentication, sessions and roles/scopes — [Recipe](recipes/authentication.md)

Authentication remains opt-in: `auth.enabled` installs the strategies, the
guards, the sessions and the OpenAPI schemas. A route without an `@Authenticate`
decorator is never protected implicitly.

## Example

```typescript
app.register({
  plugins: [
    Security.headers(),
    Security.cors({ origin: "*" }),
    Security.csrf({ mode: CSRFModeEnum.DOUBLE_SUBMIT, secret: process.env.CSRF_SECRET }),
    Security.rateLimit({ max: 100, windowMs: 60000 }),
    Security.bodyLimit(1_000_000)
  ]
})
```

## Why use it

- reduce abuse
- control allowed origins
- limit payload sizes
- protect against CSRF attacks (Cross-Site Request Forgery)

## Advantages

- easy to enable
- covers several baseline protections
- CSRF supports stateless (double-submit) and stateful (synchronizer) modes
- automatic detection of mobile/desktop clients

## Code generation guard (Bun 1.5)

`security.disallowCodeGeneration` blocks `eval`/`new Function` (and string
timers in strict mode) with `EvalError` / code `CODE_GENERATION_DISALLOWED`
and remediation guidance. It is disabled by default and can be enabled in
configuration or via `--disallow-code-generation-from-strings[=strict]` on
`raiton build --compile` and `raiton start`.

```typescript
export default {
  rootDir: "./source",
  security: {disallowCodeGeneration: "strict"},
}
```

Audit dependencies (for example `class-validator`) before enabling `strict` in
production. AOT builds pass the same flag to `bun build --compile`.

## Bun 1.5 recommendation

Bun >= 1.5 includes security fixes for exposed servers. `raiton doctor --json`
reports `BUN_SECURITY_RECOMMENDATION` and warns when an older Bun is used.
Never log secrets, tokens, TLS keys or proxy credentials; Raiton diagnostics
redact URLs and environment values.

`Bun.ModuleGraph` is experimental and **not** a security sandbox; Raiton only
uses it in the isolated `scripts/poc-module-graph.ts` POC.

## Limitations

- `rateLimit()` is in-memory, so not distributed
- `cors()` must be configured for the real context
- `csrf()` requires client-side configuration for browsers

---

[← body-parser](body-parser.md) | [csrf →](csrf.md)

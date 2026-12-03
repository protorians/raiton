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

## Limitations

- `rateLimit()` is in-memory, so not distributed
- `cors()` must be configured for the real context
- `csrf()` requires client-side configuration for browsers

---

[← body-parser](body-parser.md) | [csrf →](csrf.md)

# Built-in Plugins

**Files:** `source/framework/plugins/`
**Import:** `import { bodyParserPlugin, openApiPlugin, Security } from "raiton/framework"`

> **Navigation:** [← framework/](../README.md) | [↑ framework/](../README.md) | [body-parser.md →](body-parser.md)

## Table of contents

| File | Description |
|---------|-------------|
| [body-parser.md](body-parser.md) | Request body parsing |
| [openapi.md](openapi.md) | OpenAPI 3.0 documentation generation |
| [security.md](security.md) | CORS, security headers, rate-limit, body-limit |

## Plugin list

| Plugin | Description | Enabled by default? |
|--------|-------------|-------------------|
| `bodyParserPlugin()` | Parses request bodies (JSON, form, multipart, text) | Yes (automatic) |
| `openApiPlugin(options)` | Generates an OpenAPI 3.0 spec + JSON endpoint | No |
| `Security.headers` | HTTP security headers middleware | Yes (automatic) |
| `Security.cors(options)` | CORS middleware | No |
| `Security.rateLimit(options)` | Rate limiting | No |
| `Security.bodyLimit(options)` | Body size limit | No |
| `Security.methodGuard(options)` | HTTP method restriction | No |

## Automatic activation

In `Application.initialize()`:

```typescript
protected initialize(): this {
  this.register(Security.headers)        // Toujours activé
  this.register(bodyParserPlugin())      // Toujours activé
  return this
}
```

## Detailed documentation

| File | Description |
|---------|-------------|
| `body-parser.md` | Request body parsing (JSON, multipart, URL-encoded, text) |
| `openapi.md` | OpenAPI 3.0 documentation generation |
| `security.md` | Security plugins (CORS, headers, rate-limit, body-limit, method-guard) |

---

[← framework/](../README.md) | [↑ framework/](../README.md) | [body-parser.md →](body-parser.md)

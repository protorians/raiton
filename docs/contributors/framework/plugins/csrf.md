# CSRF Plugin

**Files:**
- `source/framework/plugins/security/csrf.ts` — Main middleware plugin
- `source/framework/utilities/csrf.util.ts` — Generation/validation utility
- `source/framework/decorators/csrf-guard.decorator.ts` — Route-level decorator
- `source/framework/decorators/csrf-token.decorator.ts` — Token injection decorator
- `source/types/csrf.ts` — Types and interfaces

**Import:** `import { Security, CsrfGuard, CsrfToken } from "raiton/framework"`

> **Navigation:** [← security.md](security.md) | [↑ plugins/](README.md)

The CSRF plugin implements complete protection against Cross-Site Request Forgery attacks with two operating modes and automatic client-type detection.

## Architecture

```
source/framework/plugins/security/csrf.ts
  │
  ├── double-submit mode
  │     └── CsrfUtil.generateDoubleSubmitToken(secret)
  │     └── CsrfUtil.validateDoubleSubmitToken(secret, token, ttl)
  │
  ├── synchronizer mode
  │     └── CsrfUtil.createTokenStore(ttl)
  │           ├── .create() → string
  │           ├── .validate(token) → boolean
  │           ├── .revoke(token) → boolean
  │           └── .destroy() → void
  │
  └── client detection
        └── CsrfUtil.isBrowserClient(headers, config)
```

## Types

```typescript
// source/framework/enums/csrf.enum.ts

export enum CSRFModeEnum {
    DOUBLE_SUBMIT = 'double-submit',
    SYNCHRONIZER = 'synchronizer',
}
```

```typescript
// source/types/csrf.ts

interface CsrfOptions {
    mode?: CSRFModeEnum
    secret?: string
    cookieName?: string
    headerName?: string
    ttl?: number
    methods?: string[]
    skipPaths?: string[]
    clientDetection?: CsrfClientDetectionConfig
    cookieOptions?: CsrfCookieOptions
}

interface CsrfClientDetectionConfig {
    headerName?: string      // Défaut: 'X-Client-Type'
    skipClients?: string[]   // Défaut: ['mobile', 'desktop']
}

interface CsrfCookieOptions {
    httpOnly?: boolean
    secure?: boolean
    sameSite?: 'strict' | 'lax' | 'none'
    path?: string
    domain?: string
    maxAge?: number
}

interface CsrfGuardOptions {
    mode?: CSRFModeEnum
    methods?: string[]
    skipPaths?: string[]
}
```

## CSRF Utility

### `CsrfUtil.generateDoubleSubmitToken(secret)`

Generates an HMAC-SHA256 signed token.

```
Format: timestamp.nonce.signature
Exemple: m1a2b3.c4d5e6f7g8h9i0j1k2l3m4n5o6p7q8r9s0t1u2v3w4.a1b2c3d4...
```

- `timestamp`: Base36 of the current timestamp
- `nonce`: 16 random bytes in hex (32 characters)
- `signature`: HMAC-SHA256 of the payload with the secret

### `CsrfUtil.validateDoubleSubmitToken(secret, token, maxAge?)`

Validates a double-submit token:
1. Checks the format (3 parts separated by `.`)
2. Recomputes the HMAC signature
3. Compares with `timingSafeEqual` (timing-attack resistant)
4. Checks the age if `maxAge` is defined

### `CsrfUtil.createTokenStore(ttl)`

Creates an in-memory store for synchronizer mode:
- `create()`: Generates a random token and stores it
- `validate(token)`: Checks existence and validity
- `revoke(token)`: Removes a token
- Automatic cleanup of expired tokens (interval)

### `CsrfUtil.isBrowserClient(headers, config?)`

Determines whether the request comes from a browser:
- If the `X-Client-Type` header is in `skipClients` → `false`
- If an `Authorization` header is present AND there is no CSRF cookie → `false`
- Otherwise → `true`

### `CsrfUtil.serializeCookie(name, value, options?)`

Serializes a cookie with security attributes.

### `CsrfUtil.extractCookieValue(cookieHeader, name)`

Extracts the value of a specific cookie from the `Cookie` header.
- Returns `undefined` if the cookie is not found
- Shared between the plugin and the `@CsrfGuard` decorator

### `CsrfUtil.timingSafeEqual(a, b)`

Compares two strings in a timing-attack-resistant way.
- Uses `crypto.timingSafeEqual` from Node.js
- Returns `false` immediately if the lengths differ
- Shared between the plugin and the `@CsrfGuard` decorator

## Middleware Plugin

### Execution pipeline

```
1. Request entrante
   │
   ├── GET/HEAD/OPTIONS
   │     └── Générer token → Set-Cookie → next()
   │
   ├── Méthode non protégée (GET par défaut)
   │     └── next()
   │
   ├── Skip path (ex: /health)
   │     └── next()
   │
   ├── Client non-navigateur (mobile/desktop)
   │     └── next()
   │
   └── Méthode protégée (POST/PUT/PATCH/DELETE)
         │
         ├── Cookie présent + Header présent
         │     ├── Token valide → next()
         │     └── Token invalide → 403 Forbidden
         │
         └── Cookie OU Header manquant
               └── 403 Forbidden (CSRF token missing)
```

### Hooks

The plugin registers an `onResponse` hook that adds the CSRF token to a `Set-Cookie` cookie for state-changing requests.

### Token storage

The token is available in `context.state.csrfToken` after the CSRF middleware.

## Decorators

### `@CsrfGuard(options?)`

Decorator that wraps the CSRF middleware as a controller middleware.

**File:** `source/framework/decorators/csrf-guard.decorator.ts`

```typescript
// Utilisation basique
@CsrfGuard()
@Controllable('/api/users')
export class UserController { ... }

// Avec options
@CsrfGuard({
  methods: ['POST', 'DELETE'],
  skipPaths: ['/api/public'],
})
```

### `@CsrfToken()`

Decorator that adds a middleware to inject the CSRF token into the response header.

**File:** `source/framework/decorators/csrf-token.decorator.ts`

```typescript
@CsrfToken()
@Get('/csrf-token')
getCsrfToken() {
  return { message: 'Token injected via header X-CSRF-Token' }
}
```

## Integration with the plugin system

The plugin follows Raiton's `definePlugin` pattern:

```typescript
// source/framework/plugins/security/csrf.ts
export const secureCsrf = (opts: CsrfOptions = {}) => {
    return definePlugin((scope) => {
        // 1. Initialiser le store (synchronizer mode)
        // 2. Enregistrer le hook onResponse
        // 3. Enregistrer le middleware CSRF
    }, 'csrf')
}
```

## Integration with Security

```typescript
// source/framework/plugins/security/index.ts
export class Security {
    // ...
    static csrf = secureCsrf
}
```

## Dependencies

| Module | Usage |
|--------|------------|
| `node:crypto` | HMAC-SHA256, randomBytes, timingSafeEqual |
| `definePlugin` | Plugin creation |
| `RaitonResponses` | Error response formatting |
| `HttpStatus` | HTTP status codes |

## Recommended registration order

```
1. Security.cors              → CORS preflight
2. Security.methodGuard       → Méthodes autorisées
3. Security.csrf              → Protection CSRF (NOVEAU)
4. Security.bodyLimit         → Taille max
5. Security.rateLimit         → Rate limiting
6. Security.headers           → En-têtes de sécurité (automatique)
7. bodyParserPlugin           → Parsing body (automatique)
8. Middleware personnalisés
```

## Implementation notes

### Timing-safe comparison

Token comparison uses `crypto.timingSafeEqual` to avoid timing attacks. If the tokens have different lengths, the comparison returns `false` immediately.

### Automatic cleanup (synchronizer mode)

The `TokenStore` uses a `setInterval` to clean up expired tokens. The interval is configured with `unref()` so it does not prevent the process from shutting down.

### HttpOnly=false cookie

The CSRF cookie must be readable by client-side JavaScript so that it can be included in the `X-CSRF-Token` header. This is why `httpOnly` is `false` by default.

### Auto-generated secret

If no secret is provided, a random 32-byte secret is generated. This is not recommended in production because the secret changes on every restart, invalidating all existing tokens.

---

[← security.md](security.md) | [↑ plugins/](README.md)

# CSRF protection

> **Navigation:** [← security](security.md) | [middleware →](middleware.md)

CSRF (Cross-Site Request Forgery) protection prevents attacks where a malicious site exploits a user's session cookies to perform unauthorized actions on their behalf.

## Table of contents

- [Why CSRF?](#why-csrf)
- [How it works](#how-it-works)
- [Protection modes](#protection-modes)
- [Configuration](#configuration)
- [Frontend integration (Browser)](#frontend-integration-browser)
- [Mobile / Desktop integration](#mobile--desktop-integration)
- [Decorators](#decorators)
- [Security](#security)
- [Troubleshooting](#troubleshooting)

---

## Why CSRF?

A CSRF attack works as follows:

1. The user logs in to `https://monapp.com` → the browser stores a session cookie
2. The user visits `https://site-malveillant.com`
3. This site contains code that sends a request to `https://monapp.com/api/transfer`
4. The browser **automatically** sends the session cookie with this request
5. The server processes the request as legitimate

CSRF protection prevents this attack by requiring a **secret token** that the malicious site cannot read (thanks to the Same-Origin policy).

---

## How it works

Raiton uses a **Double Submit Cookie** or **Synchronizer Token** mechanism:

```
1. Le serveur génère un token CSRF
2. Le token est placé dans un cookie (SameSite=Strict)
3. Le client doit renvoyer le même token dans le header X-CSRF-Token
4. Le serveur compare le cookie et le header
5. Si correspondent → requête traitée
6. Sinon → 403 Forbidden
```

### Why does it work?

A malicious site **can** force the browser to send cross-origin cookies, but it **cannot read** the cookies (Same-Origin Policy). Without being able to read the token, it cannot place it in the `X-CSRF-Token` header.

---

## Protection modes

### `double-submit` mode (Recommended — Stateless)

The token is an HMAC-SHA256 signed by the server:

```
Token = HMAC-SHA256(secret, timestamp.nonce).signature
```

**Advantages:**
- No server-side storage
- Scalable across multiple instances
- Compatible with distributed architectures

**Drawbacks:**
- The token is valid for its entire lifetime (TTL)
- No individual revocation possible

### `synchronizer` mode (Stateful)

The token is a random value stored in server memory with a TTL:

```
Token = randomBytes(32).hex()
Stocké en mémoire avec expiresAt = now + ttl
```

**Advantages:**
- Unique and single-use token
- Revocation possible
- More resistant to replay attacks

**Drawbacks:**
- Requires in-memory storage
- Not distributed (single server)
- Automatic cleanup of expired tokens

---

## Configuration

### Import

```typescript
import { Security } from "raiton/framework"
```

### Minimal configuration

```typescript
app.register(Security.csrf())
```

### Full configuration

```typescript
app.register(Security.csrf({
  mode: CSRFModeEnum.DOUBLE_SUBMIT,  // CSRFModeEnum.DOUBLE_SUBMIT | CSRFModeEnum.SYNCHRONIZER
  secret: 'mon-secret-ultra-long', // Secret HMAC (min 32 caractères)
  cookieName: '_csrf',             // Nom du cookie (défaut: '_csrf')
  headerName: 'X-CSRF-Token',     // Nom du header (défaut: 'X-CSRF-Token')
  ttl: 3600_000,                   // Durée de vie en ms (défaut: 1 heure)
  methods: ['POST', 'PUT', 'PATCH', 'DELETE'],  // Méthodes protégées
  skipPaths: ['/health', '/auth/login'],         // Chemins exclus
  clientDetection: {
    headerName: 'X-Client-Type',   // Header de détection client
    skipClients: ['mobile', 'desktop'],  // Clients exemptés
  },
  cookieOptions: {
    httpOnly: false,               // false = JS peut lire le cookie
    secure: true,                  // true = HTTPS uniquement
    sameSite: 'lax',              // 'strict' | 'lax' | 'none'
    path: '/',
    maxAge: 3600,                  // Durée du cookie en secondes
  }
}))
```

### Importing the enum

```typescript
import { CSRFModeEnum, Security } from "raiton/framework"

// Utilisation
app.register(Security.csrf({
  mode: CSRFModeEnum.DOUBLE_SUBMIT,
}))
```

### Detailed options

| Option | Type | Default | Description |
|--------|------|--------|-------------|
| `mode` | `CSRFModeEnum` | `CSRFModeEnum.DOUBLE_SUBMIT` | CSRF strategy used |
| `secret` | `string` | random | HMAC secret for double-submit mode |
| `cookieName` | `string` | `'_csrf'` | Name of the cookie containing the token |
| `headerName` | `string` | `'X-CSRF-Token'` | Name of the header containing the token |
| `ttl` | `number` | `3600000` | Token lifetime in milliseconds |
| `methods` | `string[]` | `['POST','PUT','PATCH','DELETE']` | Protected HTTP methods |
| `skip` | `string[]` | `[]` | Paths excluded from protection |
| `client` | `CsrfClientDetectionConfig` | `{}` | Client detection configuration |
| `cookieOptions` | `CsrfCookieOptions` | see below | Cookie options |

### Cookie options

| Option | Type | Default | Description |
|--------|------|--------|-------------|
| `httpOnly` | `boolean` | `false` | Cookie inaccessible to JavaScript |
| `secure` | `boolean` | `false` | Cookie sent only over HTTPS |
| `sameSite` | `'strict' \| 'lax' \| 'none'` | `'lax'` | SameSite policy |
| `path` | `string` | `'/'` | cookie path |
| `domain` | `string` | — | Cookie domain |
| `maxAge` | `number` | — | Lifetime in seconds |

---

## Frontend integration (Browser)

### Step 1: Retrieve the token

The token is automatically placed in the `_csrf` cookie by the server. You can also retrieve it via the `X-CSRF-Token` header in the response.

#### With native JavaScript

```javascript
// Fonction pour lire un cookie
function getCookie(name) {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'))
  return match ? match[2] : null
}

// Récupérer le token CSRF
const csrfToken = getCookie('_csrf')
```

#### With React

```typescript
// Hook personnalisé
function useCsrfToken() {
  const getCookie = (name: string) => {
    const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'))
    return match ? match[2] : null
  }

  return getCookie('_csrf')
}

// Utilisation
const csrfToken = useCsrfToken()
```

### Step 2: Send the token

#### With Fetch API

```typescript
const response = await fetch('/api/data', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-CSRF-Token': getCookie('_csrf'),
  },
  body: JSON.stringify({ name: 'test' })
})
```

#### With Axios

```typescript
import axios from 'axios'

// Intercepteur automatique
axios.interceptors.request.use(config => {
  const csrfToken = document.cookie
    .match(new RegExp('(^| )_csrf=([^;]+)'))?.[2]

  if (csrfToken && config.method !== 'get') {
    config.headers['X-CSRF-Token'] = csrfToken
  }
  return config
})
```

#### With jQuery

```typescript
// Configuration globale
$.ajaxSetup({
  beforeSend: function(xhr) {
    const csrfToken = document.cookie
      .match(new RegExp('(^| )_csrf=([^;]+)'))?.[2]
    if (csrfToken) {
      xhr.setRequestHeader('X-CSRF-Token', csrfToken)
    }
  }
})
```

### Complete example with a SPA

```typescript
// app.ts
async function apiCall(url: string, options: RequestInit = {}) {
  const csrfToken = document.cookie
    .match(new RegExp('(^| )_csrf=([^;]+)'))?.[2]

  return fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken ?? '',
      ...options.headers,
    }
  })
}

// Utilisation
await apiCall('/api/users', {
  method: 'POST',
  body: JSON.stringify({ name: 'Alice' })
})
```

---

## Mobile / Desktop integration

Mobile and desktop applications generally use **Bearer tokens (JWT)** instead of cookies. They are automatically exempt from CSRF protection if they send the `X-Client-Type` header.

### Client-side configuration

#### Mobile application (React Native, Flutter, etc.)

```typescript
// Pas besoin de gérer CSRF !
// Envoyez simplement le JWT dans le header Authorization

const response = await fetch('https://api.monapp.com/data', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIs...',
    'X-Client-Type': 'mobile',  // ← Indique au serveur que c'est un client mobile
  },
  body: JSON.stringify({ name: 'test' })
})
```

#### Tauri Desktop application

```typescript
// Tauri peut utiliser soit JWT soit cookies

// Option 1 : JWT (recommandé pour Tauri)
const response = await fetch('https://api.monapp.com/data', {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${jwtToken}`,
    'X-Client-Type': 'desktop',
  },
  body: JSON.stringify({ name: 'test' })
})

// Option 2 : Cookies (si Tauri gère des cookies)
// Dans ce cas, envoyez aussi le header X-CSRF-Token
const csrfToken = await invoke('get_csrf_token') // depuis le backend Rust
const response = await fetch('https://api.monapp.com/data', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-CSRF-Token': csrfToken,
  },
  body: JSON.stringify({ name: 'test' })
})
```

### Server-side detection logic

The CSRF middleware automatically detects the client type:

```
Requête avec cookie + header X-CSRF-Token → Navigation browser → Valider CSRF
Requête avec Authorization + X-Client-Type: mobile → App mobile → Skip CSRF
Requête avec Authorization + X-Client-Type: desktop → App desktop → Skip CSRF
Requête avec cookie mais sans header CSRF → Faille potentielle → 403
```

---

## Decorators

### `@CsrfGuard()`

Applies CSRF protection to a controller class or method.

```typescript
import { CsrfGuard, Controllable, Post } from "raiton/framework"

// Protection sur toute la classe
@CsrfGuard()
@Controllable('/api/users')
export class UserController {
  @Post('/')
  create(@Body() data: any) {
    return { created: true }
  }

  @Get('/')
  list() {
    return []  // GET n'est pas protégé par défaut
  }
}
```

#### Decorator options

```typescript
@CsrfGuard({
  methods: ['POST', 'PUT'],      // Méthodes spécifiques
  skipPaths: ['/api/public'],    // Chemins exclus
})
```

### `@CsrfToken()`

Injects the CSRF token into the response for GET routes.

```typescript
import { CsrfToken, Controllable, Get } from "raiton/framework"

@Controllable('/api/auth')
export class AuthController {
  @CsrfToken()
  @Get('/csrf-token')
  getCsrfToken() {
    // Le token CSRF sera automatiquement ajouté au header X-CSRF-Token
    return { message: 'Token injected via header' }
  }
}
```

### Combined usage

```typescript
@CsrfGuard()
@Controllable('/api/admin')
export class AdminController {
  @CsrfToken()
  @Get('/token')
  getToken() {
    return { message: 'Use this token for state-changing requests' }
  }

  @Post('/settings')
  updateSettings(@Body() data: any) {
    return { updated: true }
  }
}
```

---

## Security

### Best practices

1. **Use HTTPS in production** and enable `secure: true` on cookies
2. **Configure SameSite=Strict** if your app is single-domain
3. **Use a strong secret** (minimum 32 characters) for double-submit mode
4. **Do not disable CSRF** for routes that modify data
5. **Exempt only** clients that use Bearer tokens (JWT)

### Recommended security headers

```typescript
// Combiner avec les autres plugins de sécurité
app.register(Security.headers())
app.register(Security.cors({
  origin: 'https://monapp.com',
  credentials: true,
}))
app.register(Security.csrf({
  mode: CSRFModeEnum.DOUBLE_SUBMIT,
  secret: process.env.CSRF_SECRET,
  cookieOptions: {
    secure: true,
    sameSite: 'strict',
  }
}))
app.register(Security.rateLimit({ max: 100, windowMs: 60000 }))
```

### Common attacks and protections

| Attack | Raiton protection |
|---------|-------------------|
| Cross-Site Request Forgery | CSRF token in cookie + header |
| Token theft via XSS | SameSite=Strict prevents cross-origin sending |
| Replay attack | Configurable TTL + random nonce |
| Brute force token | 64-character hexadecimal token |
| Man-in-the-middle | Secure=true (HTTPS only) |

---

## Troubleshooting

### 403 "CSRF token missing" error

**Cause:** The client sends a session cookie but not the `X-CSRF-Token` header.

**Solution:**
```javascript
// Ajouter le header à chaque requête POST/PUT/PATCH/DELETE
fetch('/api/data', {
  method: 'POST',
  headers: {
    'X-CSRF-Token': getCookie('_csrf'),
  }
})
```

### 403 "CSRF token invalid" error

**Cause:** The token in the cookie does not match the token in the header.

**Possible solutions:**
1. The token has expired → Refresh the page to get a new token
2. The cookie was modified → Check that your JS reads the right cookie
3. The header is not sent → Check the header name (default: `X-CSRF-Token`)

### 403 error on mobile apps

**Cause:** The mobile client does not send the `X-Client-Type` header.

**Solution:**
```typescript
// Ajouter le header pour indiquer que c'est un client mobile/desktop
headers: {
  'X-Client-Type': 'mobile',
  'Authorization': `Bearer ${token}`,
}
```

### The token is not refreshed

**Cause:** The CSRF middleware only runs on GET/HEAD/OPTIONS requests.

**Solution:** The token is automatically refreshed on every GET request. If you need a token for a POST request, do a GET first.

### Multiple cookies

**Cause:** Multiple CSRF middlewares set the same cookie.

**Solution:** Use a single `Security.csrf()` in your application.

---

## Complete example

```typescript
import { Application } from "raiton/application"
import { Security, CsrfGuard, CsrfToken, CSRFModeEnum } from "raiton/framework"

const app = new Application({
  port: 3000,
  hostname: '0.0.0.0',
})

// 1. Activer la protection CSRF
app.register(Security.csrf({
  mode: CSRFModeEnum.DOUBLE_SUBMIT,
  secret: process.env.CSRF_SECRET ?? 'change-moi-en-production',
  methods: ['POST', 'PUT', 'PATCH', 'DELETE'],
  skipPaths: ['/health'],
  clientDetection: {
    headerName: 'X-Client-Type',
    skipClients: ['mobile', 'desktop'],
  },
  cookieOptions: {
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
  }
}))

// 2. Route publique pour obtenir le token
app.get('/csrf-token', (ctx) => {
  return {
    token: ctx.state.csrfToken
  }
})

// 3. Route protégée
app.post('/api/data', (ctx) => {
  return { success: true, data: ctx.state }
})

app.listen(3000)
```

---

[← security](security.md) | [middleware →](middleware.md)

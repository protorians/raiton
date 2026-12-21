# HTTPS

> **Navigation:** [← security](security.md) | [openapi →](openapi/README.md)

The HTTPS module enables the TLS protocol on the Raiton server.
It supports automatic certificate generation (openssl or mkcert), configuration merging, and dev/prod environment handling.

## Quick example

```typescript
import "reflect-metadata"
import { ThreadInterface } from "raiton/types"
import { Application } from "raiton/core"
import { RuntimeType } from "raiton/framework"
import { defineHttps } from "raiton/framework"

export default async (thread: ThreadInterface) => {
  const app = new Application({
    port: 5711,
    prefix: "/api",
    https: defineHttps()
  })

  return await thread.setup({
    application: app,
    runtime: RuntimeType.Bun
  }).run()
}
```

`defineHttps()` with no argument enables HTTPS in `localhost` mode with a self-signed certificate via openssl.
Certificates are generated in `.raiton/certs/` and reused across restarts.

## Combining configurations

The `https` field accepts an array of configurations that are merged from left to right.
The last non-undefined configuration wins.

```typescript
import { defineHttps, httpsLan } from "raiton/framework"

const app = new Application({
  port: 5711,
  https: [
    defineHttps({ port: 5711 }),
    httpsLan(),
  ]
})
```

This is useful for layering configs:

| Case | Syntax |
|---|---|
| Base config + LAN override | `[defineHttps(), httpsLan()]` |
| Base config + custom certificates | `[defineHttps(), defineHttps({cert, key})]` |
| Dev with mkcert, prod with openssl | Conditional array |

The `mergeHttps()` function is also available if you want to merge manually:

```typescript
import { defineHttps, httpsLan, mergeHttps } from "raiton/framework"

const config = mergeHttps(
  defineHttps(),
  httpsLan(),
  { enabled: true, environment: 'localhost', generator: 'openssl', autoGenerate: true }
)
```

## The 3 environments

| Environment | Usage | Certificate |
|---|---|---|
| `localhost` | Local development | Self-signed, generated automatically |
| `lan` | Access from another device on the local network | Self-signed with the LAN IP as domain |
| `production` | Online server | Must be provided explicitly |

```typescript
import { defineHttps, HttpsEnvironment } from "raiton/framework"

const dev = defineHttps({ environment: HttpsEnvironment.Localhost })
const lan = defineHttps({ environment: HttpsEnvironment.LAN })
const prod = defineHttps({
  environment: HttpsEnvironment.Production,
  certPath: "/etc/ssl/certs/server.pem",
  keyPath: "/etc/ssl/private/server.key",
})
```

## The 3 presets

Shortcuts for common cases:

```typescript
import { httpsLocalhost, httpsLan, httpsProduction } from "raiton/framework"

httpsLocalhost()
httpsLan()

httpsProduction({
  cert: fs.readFileSync("./cert.pem", "utf-8"),
  key: fs.readFileSync("./key.pem", "utf-8"),
})
```

## Certificate generator: openssl or mkcert

By default, Raiton uses `openssl`. You can switch to `mkcert` for browser-trusted certificates.

```typescript
import { defineHttps, HttpsGenerator } from "raiton/framework"

// Avec openssl (défaut)
defineHttps({ generator: HttpsGenerator.OpenSSL })

// Avec mkcert (certificats de confiance locale)
defineHttps({ generator: HttpsGenerator.Mkcert })
```

### openssl vs mkcert

| | openssl | mkcert |
|---|---|---|
| Installation | Included in most OSes | `brew install mkcert` / `choco install mkcert` |
| Trusted certificate | No (browser warning) | Yes (local root installed) |
| Usage | Quick dev, CI/CD | Local dev, client demos |

### mkcert: trusted certificates

`mkcert` installs a local certificate authority. Generated certificates are trusted by Chrome, Firefox, Safari, etc. without warning.

```bash
# Installation
brew install mkcert    # macOS
choco install mkcert   # Windows
# ou https://github.com/FiloSottile/mkcert

# mkcert installe automatiquement sa CA locale
mkcert -install
```

```typescript
// Raiton utilise mkcert automatiquement
const app = new Application({
  port: 5711,
  https: defineHttps({ generator: HttpsGenerator.Mkcert })
})
```

## Controlling auto-generation

The `autoGenerate` parameter lets you disable automatic certificate generation.
Useful when you want the server to start only with provided certificates.

```typescript
// Ne génère rien, échoue si aucun certificat n'est fourni
defineHttps({
  autoGenerate: false,
  certPath: "./certs/server.pem",
  keyPath: "./certs/server.key",
})

// Génère via mkcert (échoue si mkcert n'est pas installé)
defineHttps({
  autoGenerate: true,
  generator: HttpsGenerator.Mkcert,
})
```

| autoGenerate | generator | Behavior |
|---|---|---|
| `true` (default) | `openssl` | Generates via openssl if no certificate is provided |
| `true` (default) | `mkcert` | Generates via mkcert if no certificate is provided |
| `false` | `*` | Generates nothing, error if no certificate |
| `true` | `none` | Error: no generator selected |

## Providing certificates

### Self-signed (dev/lan)

No configuration needed. Raiton generates the certificate and stores it in `.raiton/certs/`.

### By content (string)

```typescript
defineHttps({
  cert: process.env.TLS_CERT!,
  key: process.env.TLS_KEY!,
  ca: process.env.TLS_CA,
})
```

### By file path

```typescript
defineHttps({
  certPath: "./certs/server.pem",
  keyPath: "./certs/server.key",
  caPath: "./certs/ca.pem",
})
```

## `.env` pattern for switching dev/prod

```env
# .env
HTTPS_ENABLED=true
HTTPS_CERT_PATH=./certs/fullchain.pem
HTTPS_KEY_PATH=./certs/privkey.pem
HTTPS_GENERATOR=mkcert
```

```typescript
import { defineHttps, HttpsGenerator } from "raiton/framework"

const https = process.env.HTTPS_ENABLED === "true"
  ? defineHttps({
      certPath: process.env.HTTPS_CERT_PATH,
      keyPath: process.env.HTTPS_KEY_PATH,
      generator: process.env.HTTPS_GENERATOR === "mkcert"
        ? HttpsGenerator.Mkcert
        : HttpsGenerator.OpenSSL,
    })
  : undefined

const app = new Application({
  port: 5711,
  https,
})
```

## Full bootstrap

```typescript
import "reflect-metadata"
import { ThreadInterface } from "raiton/types"
import { Application } from "raiton/core"
import { RuntimeType, Security } from "raiton/framework"
import { defineHttps } from "raiton/framework"

export default async (thread: ThreadInterface) => {
  const app = new Application({
    port: 5711,
    hostname: "0.0.0.0",
    prefix: "/api",
    https: [
      defineHttps(),
      { environment: 'lan', autoGenerate: true },
    ],
  })

  app.register(Security.cors({ origin: "*" }))

  return await thread.setup({
    application: app,
    runtime: RuntimeType.Bun
  }).run()
}
```

At startup, the logs show:

```
[info] Local access: https://localhost:5711/api
[info] LAN access: https://192.168.1.42:5711/api
[info] HTTPS: enabled (lan)
```

## HTTP/2 on Bun 1.5

HTTP/2 is opt-in and disabled by default. It requires Bun >= 1.5 and TLS with a
non-empty certificate and key; otherwise configuration validation or startup
fails before listening with `HTTP2_TLS_REQUIRED`.

```typescript
export default {
  rootDir: "./source",
  http2: true,
  https: {
    enabled: true,
    certificate: {
      cert: process.env.TLS_CERT!,
      key: process.env.TLS_KEY!,
      ca: [],                 // explicit empty CA list preserved on Bun 1.5
      requestCert: false,     // mTLS requestCert supported
    },
  },
}
```

- The same routes, validation and contracts are served over HTTP/2 and
  negotiated HTTP/1.1.
- Bun 1.5 does **not** support WebSockets, server push or trailers over
  HTTP/2. When socket artifacts are mounted, Raiton logs a startup warning and
  refuses WebSocket upgrades with `426 WEBSOCKET_HTTP2_UNSUPPORTED`.
- `http2: true` on Node.js or Deno throws `HTTP2_UNSUPPORTED_RUNTIME`; there is
  no silent fallback to HTTP/1.1.
- Bun backend Raiton passes `ca: []`, `requestCert` and `passphrase` to
  `Bun.serve({tls})`.
- `raiton doctor --json` reports `BUN_HTTP2` and `runtime.http2`.

## Bun / Node compatibility

HTTPS support works with both main runtimes:

- **Bun** — uses `Bun.serve({ tls: { cert, key } })`
- **Node** — uses `https.createServer({ cert, key })`

```typescript
// Bun
return await thread.setup({ application: app, runtime: RuntimeType.Bun }).run()

// Node
return await thread.setup({ application: app, runtime: RuntimeType.Node }).run()
```

## API reference

### `defineHttps(options?)`

| Parameter | Type | Default | Description |
|---|---|---|---|
| `environment` | `HttpsEnvironment` | `localhost` | `localhost`, `lan`, or `production` |
| `generator` | `HttpsGenerator` | `openssl` | `openssl`, `mkcert`, or `none` |
| `autoGenerate` | `boolean` | `true` | Generate certificates automatically |
| `cert` | `string` | — | PEM content of the certificate |
| `key` | `string` | — | PEM content of the private key |
| `ca` | `string` | — | PEM content of the CA certificate |
| `certPath` | `string` | — | Path to the certificate file |
| `keyPath` | `string` | — | Path to the key file |
| `caPath` | `string` | — | Path to the CA file |
| `certDir` | `string` | `.raiton/certs/` | Folder where generated certificates are stored |
| `port` | `number` | — | HTTPS port (optional) |

### `mergeHttps(...configs)`

Merges several `HttpsConfigInterface` from left to right. The last defined value wins.

### `resolveHttpsConfig(input)`

Resolves `HttpsConfigInterface | HttpsConfigInterface[]` into a single config. Useful for normalizing the `https` field of the application.

## Why use it

- secure client-server exchanges
- follow best practices even in development
- test over HTTPS locally before deploying to production
- LAN access to test on physical devices
- mkcert for trusted certificates without warnings

## Advantages

- a single line to enable in dev (`defineHttps()`)
- configuration merging via an array
- choice between openssl and mkcert
- auto-generation can be disabled
- compatible with Bun and Node
- granular: the configuration can vary by environment

## Drawbacks

- `openssl` or `mkcert` must be installed for automatic generation
- in production, certificates must be provided explicitly
- self-signed certificates (openssl) trigger a browser warning
- mkcert requires `mkcert -install` to install the local CA

---

[← security](security.md) | [openapi →](openapi/README.md)

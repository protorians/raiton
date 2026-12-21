# Bun 1.5 integration

Raiton targets **Bun 1.5** as its recommended runtime. Bun 1.5 brings the
integrated toolchain (`bun check`, `bun lint`, `bun fmt`), AOT compilation,
HTTP/2, `Bun.FetchSession`, `Bun.Archive`, `Bun.diff`, `Promise.allKeyed`,
`Bun.Glob` and security fixes. All new capabilities are **opt-in** and disabled
by default; Node.js and Deno keep their documented fallbacks.

## Upgrade

```bash
bun upgrade           # install Bun >= 1.5
bun install --frozen-lockfile
bun check --no-script
bun lint --no-script
bun fmt --no-script --check
bun test
```

`@types/bun` must be aligned with Bun 1.5 (`^1.5.0`). The generated Bun
projects declare it and add the `check`, `lint` and `fmt` scripts using
`--no-script` so they never recurse into a `package.json` script with the same
name. Node.js and Deno templates keep their own tooling.

`raiton doctor --json` reports a stable, non-blocking `BUN_VERSION` warning
when the detected Bun version is older than 1.5. Compatible features keep
working; Bun-only capabilities fail with an actionable diagnostic.

## Breaking changes from Bun 1.5

- **Explicit production/development**: `raiton dev` (and `raiton build -d`)
  set `development: true`; `raiton start` and `raiton build` set
  `development: false`, even when `NODE_ENV=development`. Development pages and
  error stacks are never mounted in production.
- **`reusePort` is explicit**: `development: false` never enables `reusePort`.
  Set `reusePort: true` or pass the explicit server option.
- **Async assertions**: tests must `await expect(...).resolves/rejects` and
  async `toThrow()` assertions; the Raiton suite is audited for this.
- **No unresolved top-level `await`**: CLI/server processes stay alive through
  the HTTP server, timers or explicit lifecycle, never an unresolved top-level
  promise (exit code 13).
- **TypeScript 7.1 defaults**: generated `tsconfig.json` files omit removed
  options such as `baseUrl`; `bun check` is the preflight on Bun >= 1.5 and
  `tsc` remains the fallback on other runtimes.
- **`Bun.serve` in production by default**: Raiton always passes the explicit
  `development` boolean and never relies on Bun's implicit mode.
- **`Bun.file()` missing response**: returning a missing `Bun.file()` produces
  a 404, never an empty 200/`{}` body.
- **TLS options**: `ca: []` and `requestCert` are preserved in the Bun TLS
  options.
- **Native addons (Windows)**: `argon2` and `bcrypt` need prebuilt binaries;
  verify `bun install --frozen-lockfile` in the Windows CI job. The AOT compiler
  and native addons have platform limits documented in [build.md](build.md).

## Integrated tooling

| Command | Purpose | Notes |
|---|---|---|
| `bun check --no-script` | Typecheck (incremental, `--no-follow-imports`, `--aot`, `--explain`) | Uses `tsc` fallback outside Bun 1.5 |
| `bun lint --no-script` | Linter (ESLint/oxlint compatible config) | `--type-aware`, `--changed`, `--staged`, `--fix` |
| `bun fmt --no-script --check` | Formatter (Prettier compatible) | Generated files are excluded via `bunfig.toml` |
| `bun test` | Test runner | `bun:test` remains the default; Vitest-compatible fixtures are opt-in |

`bun check -i` writes `tsconfig.bun-check.tsbuildinfo`, ignored by Git
(`*.tsbuildinfo`). The Raiton builder exposes `typecheck()`, uses
`bun check --no-script` on Bun >= 1.5 and falls back to the project's `tsc`.
`raiton check` and the `--check` preflight on `build`/`start` fail before any
file is written or port is opened, with exit code `4`.

Test runner notes:

- Bun 1.5 isolates module mocks per test file; never rely on leaked mocks.
- `bun test --isolate=modules` keeps the global object and reloads modules;
  `--parallel` runs files in isolated worker processes. Raiton singletons
  (config, thread, injection, artifact registry) make `--parallel` unsuitable
  for the main Raiton suite; they are validated for stateless helper tests.
- Useful flags: `--changed`, `--staged`, `--reporter=junit
  --reporter-outfile=...`, `--reporter-junit-suites`, `--files-from`,
  `--cpu-prof`, `--heap-prof` and `--aot`.
- `test.extend` fixtures and Vitest-compatible assertions work without a
  `vitest` dependency; templates keep `bun:test` by default.

## Runtime capabilities and configuration

`detectRuntimeCapabilities()` (exported by `raiton/framework`) reports the
runtime name/version, integrated tools (`check`, `lint`, `fmt`, `compile`,
`test`, `bundle`), Bun APIs (`http2`, `fetchSession`, `archive`, `diff`,
`allKeyed`, `glob`, `streamingWrite`, `sql`, `redis`, `moduleGraph`, `cron`,
`image`, `s3`, `fetchUnixSockets`, `tls`) and known limitations. The manifest
exposes an additive `runtimeCapabilities` block and `raiton doctor --json`
exposes `runtime.capabilities`, `tools`, `http2`, `aot`, `nativeAddon`,
`typesVersion` and `securityRecommendation` without leaking secrets.

New configuration fields (all optional, see [config.md](config.md)):

```typescript
export default {
  rootDir: "./source",
  http2: false,                 // Bun only, requires https + certificate
  reusePort: false,             // explicit opt-in
  idleTimeout: 30,              // seconds, 0..960
  compression: {enabled: false, threshold: 1024, encodings: ["br", "gzip"]},
  websocket: {backpressure: {enabled: true, highWaterMark: 64, maxBytes: 1_048_576}},
  http: {
    allowedHosts: ["localhost"],
    session: {
      proxy: undefined,         // URL, false, or {url, headers, respectNoProxy}
      tls: {ca: undefined, rejectUnauthorized: true},
      keepAlive: {enabled: true, idleTimeout: 30, maxIdleSockets: 8},
    },
  },
  security: {disallowCodeGeneration: false}, // true | "strict"
  artifacts: {mode: "scan"},    // "scan" | "glob" | "static"
  build: {backend: "esbuild"},  // "bun" for Bun.build(), see build.md
}
```

Invalid combinations are rejected before listening, notably `http2: true`
without HTTPS and a non-empty certificate/key, out-of-range `idleTimeout`,
invalid compression encodings/thresholds and invalid loader maps.

## HTTP/2, compression and WebSocket backpressure

- **HTTP/2**: opt-in `http2: true` on Bun 1.5 with `Bun.serve({http2: true})`
  and TLS. Same routes, handlers and contracts as HTTP/1.1; HTTP/1.1 remains
  the default. WebSockets, server push and trailers are not supported by Bun
  1.5 over HTTP/2: WebSocket upgrades are refused explicitly with
  `426 WEBSOCKET_HTTP2_UNSUPPORTED` and a startup warning is logged when
  socket artifacts exist. Node.js/Deno fail with
  `HTTP2_UNSUPPORTED_RUNTIME` instead of silently falling back.
- **Compression**: opt-in `compression: {enabled: true}`. Negotiates
  `Accept-Encoding` (including `q=0`), sets `Content-Encoding` and `Vary`,
  recalculates `Content-Length`, weakens `ETag`, and never compresses empty
  bodies, `204`/`304`, `HEAD`, SSE, WebSocket upgrades, pre-encoded responses,
  `If-Range` requests or responses below `threshold`. Uses platform
  `CompressionStream` (Bun/Node/Deno compatible).
- **WebSocket backpressure**: per-socket bounded queues pause the socket at
  `highWaterMark`/`maxBytes`, process messages sequentially and resume after
  drain. Errors are reported through `error(error, ws)` and queues are cleaned
  up on close/disconnect. Disabled/zero cost when no sockets are used.

## New Bun APIs and portable fallbacks

| API | Raiton integration | Non-Bun fallback |
|---|---|---|
| `Bun.diff` | `diffText`/`diffStructured` used by `contract`, `call`, debug replay | Portable Myers line diff |
| `Promise.allKeyed` / `allSettledKeyed` | `allKeyed`/`allSettledKeyed` in health checks and diagnostics | `Promise.all` + key reconstruction |
| `Bun.FetchSession` | `createHttpSession`/`httpFetch` used by `tracedFetch`, JWT JWKS and OAuth2 clients | Explicit `HTTP_SESSION_UNSUPPORTED_RUNTIME` for proxy/TLS/Unix; plain fetch otherwise |
| `Bun.Archive` | `source/core/archive` for ZIP/TAR creation/extraction, `raiton build --archive` | `ARCHIVE_UNSUPPORTED_RUNTIME` for TAR outside Bun; ZIP is portable |
| `Bun.Glob` | Artifact patterns and Bun backend entry globs | Portable matcher where supported; explicit diagnostic |
| `import.meta.glob` / static registry | `artifacts.mode: "glob"/"static"` and AOT generated entry | Filesystem scan remains default |
| `import source` wasm / `?inline` / `?init` / `?worker` / CSS modules | Diagnostic/loader support in Bun 1.5 backend | Explicit `VITE_SUFFIX_UNSUPPORTED` |
| `Bun.redis` | Optional lazy adapter (`createBunRedisClient`) behind explicit opt-in | npm `ioredis`/`redis` stay default |
| `bun:sqlite` | Optional lazy helpers (UDF, aggregate, native `onInsert/onUpdate/onDelete` hooks) | Explicit `SQLITE_UNSUPPORTED_RUNTIME` |
| `Bun.ModuleGraph` | Isolated POC `scripts/poc-module-graph.ts` only | Not a security sandbox |

`Bun.FetchSession` respects `NO_PROXY` (wildcards, CIDR, `host:port`),
`ALL_PROXY`, `proxy: false`, TLS/CA and keep-alive, and sessions are disposed on
shutdown and HMR reload. Sessions are created lazily on the first request.

ZIP archives are portable; TAR/TAR.GZ archives use `Bun.Archive`. Password
protected archives are rejected with `ARCHIVE_PASSWORD_UNSUPPORTED` (Bun.Archive
does not support them). The optional `Bun.redis` adapter supports binary reads
(`{buffer: true}` / `getBuffer`), reconnect options, TLS and redacted URLs.

`Bun.cron(file:)`, `Bun.Image`, S3, `--env-file` pipes/FIFO, `--no-ffi-cc` and
`allowedHosts` are documented as optional capabilities; configure
`allowedHosts` via `http.allowedHosts` or `security.allowedHosts`. None are
required for Raiton applications.

## Security

- Enable `security.disallowCodeGeneration: true` or `"strict"` to block
  `eval`/`new Function` (and string timers in strict mode) at runtime with
  `CODE_GENERATION_DISALLOWED` and remediation guidance. The CLI flag is
  `--disallow-code-generation-from-strings[=strict]`; AOT builds pass it to
  `bun build --compile`.
- `raiton doctor --json` warns when Bun < 1.5 is exposed and recommends
  upgrading for Bun 1.5 security fixes.
- Never log secrets, proxy credentials, TLS keys or environment tokens; session
  helpers redact Redis URLs and diagnostics expose only names/versions.
- `Bun.ModuleGraph` is experimental, runs with host privileges and is **not** a
  sandbox or isolation boundary.

## Benchmarks

```bash
bun run bench:bun15 --check   # compression, backpressure, helpers, idle RSS
bun run bench:aot --check     # AOT profile/option validation
RAITON_BENCH_AOT_FULL=1 bun run bench:aot
```

See [benchmarks/README.md](../../benchmarks/README.md). CI also runs the
generated Bun project smoke (`new`, check, lint, fmt, test, build, archive,
start, compile) and an AOT-compiled test subset.

## Limits and compatibility

- Bun 1.5 HTTP/2: no WebSockets, server push or trailers.
- AOT: requires a static module graph; dynamic `import()`/filesystem loading
  needs `--aot-allow-code-from-disk`. Native addons and Windows have limits
  described in [build.md](build.md).
- Node.js and Deno never require Bun-only APIs; unsupported capabilities fail
  with explicit codes or use documented fallbacks.
- Existing applications without new fields keep their previous behavior.

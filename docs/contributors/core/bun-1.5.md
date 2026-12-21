# Bun 1.5 architecture

Spec 012 introduces opt-in Bun 1.5 capabilities while keeping Node.js, Deno and
existing applications unchanged when disabled. This page summarizes where each
piece lives.

## Capability detection

`source/framework/runtime/capabilities.ts` is dependency-free and lazy:

- `parseVersion` / `versionAtLeast` compare versions;
- `detectRuntimeCapabilities()` returns `name`, `version`, `bun15`, `tools`,
  `apis`, flat aliases and `limitations`;
- `runtimeCapabilityDiagnostics()` produces stable `BUN_VERSION` /
  `BUN_RECOMMENDED` diagnostics.

`source/core/requirements.ts` builds requirement reports and errors on top of
it. `doctor`, the manifest (`runtimeCapabilities`) and the Application getter
`runtimeCapabilities` consume the same module.

## Server and runtime

- `source/core/application.ts` resolves explicit development mode (builder
  options > config > `RaitonConfig.develop > NODE_ENV`), installs the opt-in
  compression plugin and the code-generation guard.
- `source/core/thread.ts` validates the application config before listening,
  forwards `development`, `http2`, `reusePort`, `idleTimeout`, `websocket`
  backpressure, `allowedHosts` and `disallowCodeGeneration` to the runtime
  adapter, rejects `http2` on non-Bun runtimes and only boots
  `SchedulerManager` when jobs exist.
- `source/framework/runtime/bun/server.ts` passes explicit options to
  `Bun.serve`, validates TLS for HTTP/2, refuses WebSocket upgrades over
  HTTP/2, preserves `ca: []`/`requestCert`, maps missing `Bun.file()` to 404
  and delegates socket queues to `SocketBackpressureManager`.
- `source/framework/runtime/node/server.ts` / `deno/server.ts` fail HTTP/2 with
  `HTTP2_UNSUPPORTED_RUNTIME`; `NodeReply` supports compressed byte responses.

## Compression and WebSocket backpressure

- `source/framework/plugins/compression.plugin.ts` exports pure negotiation
  (`negotiateEncoding`), exclusion (`shouldCompress`), compression helpers and
  `compressionPlugin()`. Disabled, no middleware is registered.
- `source/core/socket/backpressure.ts` exports `SocketBackpressureManager` with
  bounded per-socket queues, `pause()`/`resume()`, error reporting and cleanup.

## Build, AOT and static discovery

- `source/core/artifact-discovery.ts` provides deterministic scan/glob/static
  discovery, `Bun.Glob` matching, static registry persistence and the global
  static module registry consumed by `ControllerBuilder.scanStatic`.
- `source/core/aot/index.ts` contains the AOT profile, option validation, entry
  generation, compiler argument translation and metadata.
- `source/core/builder.ts` implements `typecheck()` (Bun check/tsc fallback),
  `compileWithEsbuild()`/`compileWithBun()`, `compileAot()`,
  `archiveOutput()` and `buildDeclarations()`.
- `source/core/archive/index.ts` implements portable ZIP and Bun.Archive
  TAR/TAR.GZ creation/extraction with path-traversal protection.
- `source/core/vite-imports.ts` detects and diagnoses Vite suffix imports.

## Helpers and optional APIs

- `source/core/helpers/diff.ts`: `Bun.diff.lines` + portable Myers fallback.
- `source/core/helpers/async.ts`: `Promise.allKeyed/allSettledKeyed` +
  fallback.
- `source/core/helpers/stream.ts`: `Bun.write` streaming + Node pipeline.
- `source/framework/http/session.ts`: lazy `Bun.FetchSession` sessions,
  `NO_PROXY`/`ALL_PROXY`/`proxy: false`, TLS/keep-alive, lifecycle disposal.
- `source/core/helpers/bun-redis.ts` / `sqlite.ts`: lazily imported optional
  adapters/helpers behind explicit opt-in.
- `source/core/security/code-generation.ts`: optional code-generation guard.

## Tooling

`bunfig.toml` configures `bun fmt`/`bun lint` and excludes generated docs to
keep `raiton docs agents --check` stable. `scripts/build-types.ts` drives
`bun build --dts` with a `tsc` fallback. CI pins Bun 1.5.x, runs check/lint/fmt,
JUnit tests, Node 22/26 and Deno smokes, AOT tests, generated project smoke and
Windows native-addon compatibility.

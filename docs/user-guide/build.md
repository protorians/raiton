# Build, AOT and packaging

`raiton build` produces the compiled application output (`.raiton/server`),
can typecheck first, can bundle with esbuild (default) or Bun, can create
archives and can compile standalone AOT executables with Bun 1.5.

## Typecheck preflight

```bash
raiton check                 # bun check --no-script on Bun >= 1.5, tsc fallback
raiton check --incremental   # bun check -i (tsconfig.bun-check.tsbuildinfo)
raiton check --no-follow-imports
raiton check --aot           # report errors bun compile would report
raiton check --explain=trim  # AOT slow-path report
raiton build --check         # preflight before writing files
raiton build --no-check      # skip the preflight explicitly
raiton start --check         # preflight before opening the port
```

`typecheck()` returns stable error codes (`TYPECHECK_FAILED`,
`TYPECHECK_UNAVAILABLE`) and exit code `4`; it runs before writing files or
listening. The cache file `tsconfig.bun-check.tsbuildinfo` is ignored by Git.

## Bundler backends

`build.backend` / `--backend` selects `esbuild` (default fallback) or `bun`
(`Bun.build()`), both targeting `bun` by default for the Bun backend.

```bash
raiton build                       # esbuild backend
raiton build --backend bun         # Bun.build()
raiton build --backend bun --outdir dist
```

Bun backend options exposed in `raiton.config.ts#build` and validated before
building:

- Loaders: `loaders: {".data": "base64", ".bin": "binary", ".tsx": "tsx"}`.
  Supported loaders include `binary`, `base64`, `dataurl`, `copy`, `empty`,
  `local-css`, `global-css`, `file`, `text`, `json`, `jsonc`, `toml`, `wasm`
  and the JS/TS/CSS loaders.
- Output: `outdir`, `outfile` (for single-file/AOT cases), `naming`,
  `sourcemap` (`none|inline|external|linked`), `minify`, `keepNames`,
  `drop`, `legalComments`, `lineLimit`, `splitting`, `allowOverwrite`.
- Resolution/module options: `target` (`bun|node`), `external`, `define`,
  `entrypoints`/`entries` (including Bun `Glob` entry patterns),
  `preserveSymlinks`, `absPaths`, `inputSourcemaps`, `tsconfigRaw`,
  `cssTarget`, `jsxRuntime`, `jsxFactory`, `jsxFragment`, `jsxImportSource`.
- Bundler plugin API: pass Bun plugins through `build.plugins` when embedding
  Raiton programmatically. Bun 1.5 plugin capabilities (`build.resolve`,
  `pluginData`, `resolveDir`, `args.with`, `errors`/`warnings`, `onDispose`)
  are available to those plugins; warnings/errors are surfaced in CLI/JSON
  output with stable diagnostics.
- Vite suffixes (`?inline`, `?init`, `?worker`, CSS modules, `import source`
  wasm) are handled natively by the Bun 1.5 backend. The esbuild backend and
  older runtimes reject them with `VITE_SUFFIX_UNSUPPORTED` and remediation.

esbuild remains the default and keeps existing outputs. Comparative tests
cover output, resolution, JSX, CSS and sourcemaps.

## Archives

```bash
raiton build --archive zip
raiton build --archive tar
raiton build --archive tar.gz
```

`build.archive`/`--archive` writes `build/<name>.<ext>` (or
`build.archiveOutfile`). ZIP is portable; TAR/TAR.GZ use `Bun.Archive` on Bun
>= 1.5 and fail with `ARCHIVE_UNSUPPORTED_RUNTIME` elsewhere. Password
protected archives are explicitly unsupported (`ARCHIVE_PASSWORD_UNSUPPORTED`).

## AOT compilation (`bun compile`)

```bash
raiton build --compile
raiton build --compile --outfile ./.raiton/bin/app
raiton build --compile --trim
raiton build --compile --explain=trim
raiton build --compile --no-compile-runtime
raiton build --compile --sourcemap=external --obfuscate --asset ./public
raiton build --compile --aot-allow-code-from-disk
raiton build --compile --disallow-code-generation-from-strings=strict
```

`--aot` is accepted as an alias of `--compile`. The build:

1. runs the typecheck preflight (`--aot` diagnostics) before compiling;
2. discovers convention artifacts deterministically and generates
   `.raiton/aot/entry.ts` with static imports for the bootstrapper, artifacts,
   bridge and configuration (no filesystem scan in the executable);
3. rejects dynamic discovery (`import()` with a non-literal specifier,
   template imports, `readdir`) with `AOT_DYNAMIC_DISCOVERY` unless
   `--aot-allow-code-from-disk` is passed;
4. invokes `bun build <entry> --compile --aot --outfile <out>` with explicit
   production defaults: `--production --no-compile-autoload-bunfig
   --no-compile-autoload-dotenv` (so `.env`/`bunfig.toml` are not loaded unless
   `--compile-autoload-bunfig` or `autoloadDotenv` is enabled);
5. writes metadata (outfile, bytes, explain report, Bun version, shared runtime)
   to the JSON lifecycle event and `builder.aotResult`.

Supported AOT options are validated before invoking Bun: `--trim`,
`--no-compile-runtime`, `--explain[=trim|json|guards|allocations]`,
`--sourcemap=external`, `--obfuscate`, `--asset`, `--aot-order`,
`--development`, `--compile-autoload-bunfig`,
`--disallow-code-generation-from-strings[=strict]` and
`--aot-allow-code-from-disk`. Invalid combinations or unsupported versions fail
with stable codes (`AOT_INVALID_OPTIONS`, `AOT_UNSUPPORTED_RUNTIME`,
`AOT_DYNAMIC_DISCOVERY`, `AOT_ASSET_MISSING`, `AOT_ORDER_FILE_MISSING`,
`AOT_COMPILE_FAILED`). Missing assets are reported before compilation.

Limits:

- `--trim` removes unused Bun/Node APIs. Reflection or native features removed
  by trimming fail with `ERR_FEATURE_REMOVED` and remediation. Remove `--trim`
  or add the required API/asset when a dependency relies on reflection.
- `--no-compile-runtime` writes a program run by
  `bun --aot-program-file <file>`; the Bun version must match the build version.
  It cannot be combined with `--trim`.
- `--obfuscate` writes `<outfile>.map`; use it with external/linked/none
  sourcemaps.
- AOT requires Bun >= 1.5. Native addons (`argon2`, `bcrypt`) may need
  platform prebuilt binaries; Windows AOT and native addons have platform
  limits and are covered by the Windows CI job for compatible features.
- `--disallow-code-generation-from-strings` blocks `eval`/`new Function` in the
  executable (`strict` also blocks other string execution paths).

A minimal compiled API can be started without Bun in `PATH` and serves the same
routes/contracts as the JIT build; CI runs a generated project smoke including
`raiton build --compile` and `/api/health`.

## Library and declarations

```bash
raiton build --dts --outdir build/types
raiton build --library --outdir dist
raiton build --library --entry ./source/lib/index.ts --outdir dist
```

Without `--entry`/`build.entrypoints`, declaration builds pick `source/index.ts`
or `source/core/index.ts` (or `index.ts` at the project root). `--entry` is
repeatable. `--dts` uses `bun build --dts` and `--library` uses `bun build --library`
(JavaScript + `.d.ts` + package metadata). The Raiton repository also uses
`scripts/build-types.ts`, which compares/handles `bun build --dts` and falls
back to `tsc -p tsconfig.build.json`. The package exposes `index.aot.ts` and
the `"aot"` export condition for AOT consumers; imports under
`raiton/*` resolve for `nodenext` and AOT. CI validates type equivalence and
runs `Are the Types Wrong?` when available.

## Benchmarks

```bash
bun run bench:aot --check
RAITON_BENCH_AOT_FULL=1 bun run bench:aot
```

See [benchmarks/README.md](../../benchmarks/README.md) for AOT/JIT/Node
startup, RSS, executable size, HTTP/2, compression and WebSocket backpressure
measurements.

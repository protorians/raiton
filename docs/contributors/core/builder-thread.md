# Builder and Thread

**Files:** `source/core/builder.ts`, `source/core/thread.ts`
**Import:** `import { RaitonBuilder, RaitonThread } from "raiton/core"`

> **Navigation:** [← config.md](config.md) | [↑ core/](README.md)

## `RaitonBuilder`

Orchestrates the build and serve of the application.

```typescript
class RaitonBuilder {
  readonly workdir: string
  readonly options: BuilderConfigInterface
  
  source: string | null       // Dossier source (ex: ./source)
  out: string | null          // Dossier de sortie (ex: .raiton/server/)
  bootstrapper: string | null // Chemin du fichier de bootstrap
  bootstrapperFile: string | null  // Nom du fichier de bootstrap
  watcher: fs.FSWatcher | undefined  // Watcher HMR
}
```

### `builder.prepare()`

Initializes the paths and enables HMR if requested:

```
async prepare(): Promise<this> {
  1. initialize() → résout source, out, bootstrapper
  2. Si options.hmr && options.serve:
     - Écoute le signal 'hmr:artifact'
     - Active le watcher sur le dossier source
}
```

**Path resolution:**

```typescript
source  = path.resolve(workdir, RaitonConfig.get('rootDir') || './')
out     = path.resolve(workdir, RaitonDirectories.server(workdir))  // .raiton/server/
bootstrapper = path.join(source, RaitonDirectories.bootstrapFile)    // main.ts
```

### `builder.boot()`

Main entry point. Imports the bootstrapper and runs:

```typescript
async boot(): Promise<any> {
  1. import du bootstrapper (main.ts)
  2. Création de RaitonThread
  3. Exécution du bootstrapper → app = await bootstrapper.default(thread)
  4. Si pas en mode serve → builder.build(thread)  (compile avec tsc)
}
```

### `builder.build(thread)`

Runs the optional typecheck preflight, then compiles with the selected backend
(`compileWithEsbuild()` by default, `compileWithBun()` for `build.backend: "bun"`,
or `compileAot()` for `--compile`/`build.aot`), optionally creates an archive
and validates the bridge output.

### `builder.typecheck(options)`

Public preflight used by `raiton check`, `raiton build` and `raiton start
--check`. Uses `bun check --no-script` on Bun >= 1.5 (with `--aot`, `-i`,
`--no-follow-imports`, `--explain`) and falls back to the project `tsc` on
Node.js/Deno. Failures throw stable `TYPECHECK_FAILED` / `TYPECHECK_UNAVAILABLE`
errors (exit code 4) before output is written or the port opens.

### `builder.compileAot()`

Delegates profile construction, validation, entry generation and compiler
argument translation to `source/core/aot/index.ts`. The generated
`.raiton/aot/entry.ts` statically imports the bootstrapper, configuration and
discovered artifacts, registers the static module registry and delegates to
`ControllerBuilder.scanStatic()`. See [bun-1.5.md](bun-1.5.md).

### HMR watcher

```typescript
protected watching(): this {
  this._watcher = watch(this._source, { recursive: true }, (event, relativePath) => {
    if (this._source && relativePath) {
      this.parse(path.join(this._source, relativePath))
    }
  })
}

protected async parse(filename: string) {
  if (Artifacts.is(filename) || isControllerArtifact(filename) || isSocketArtifact(filename)) {
    Raiton.signals.dispatch('hmr:artifact', {filename, ...})
  }
}
```

### Typical usage

```typescript
// Mode développement
const builder = new RaitonBuilder(process.cwd(), {
  serve: true,
  hmr: true,
})
await builder.prepare()
await builder.boot()

// Mode build seul
const builder = new RaitonBuilder(process.cwd())
await builder.boot()  // compile sans démarrer le serveur
```

## `RaitonThread`

Manages the HTTP server lifecycle.

```typescript
class RaitonThread {
  static current: RaitonThread | null  // Instance courante
  application: ApplicationInterface | null
  runtime: RuntimeAdapterInterface | null
  runtimeServer: RuntimeServerInterface | null
  readonly appDir: string  // process.cwd()
}
```

### `thread.setup({application, runtime})`

Configures the thread before startup:

```typescript
thread.setup({
  application: app,
  runtime: RuntimeType.Bun,  // ou RuntimeType.Node (détection auto si omis)
})

// Détection automatique :
const defaultRuntime = typeof Bun !== 'undefined' ? RuntimeType.Bun : RuntimeType.Node
```

**Effects:**
1. Creates the runtime adapter (`Bun.serve` or `node:http`)
2. Registers `bodyParserPlugin()` in the application
3. Saves the application reference

### `thread.run()`

Starts the application:

```typescript
async run(): Promise<this> {
  1. ControllerBuilder.scan(source)  → scanne et compile les contrôleurs
  2. Si options.serve :
     - Écoute SIGINT/SIGTERM → stop()
     - Crée le serveur : runtime.createServer(application.handle)
     - Démarre l'écoute : listen(port, hostname)
     - Affiche les URLs d'accès (localhost + LAN)
}
```

### `thread.stop()`

Stops the application cleanly:

```typescript
async stop(): Promise<void> {
  await Injection.shutdown()  // Appelle onUnmount() sur toutes les instances
  process.exit(0)
}
```

### `thread.restart()`

Sends a restart signal to the parent process:

```typescript
restart(): void {
  process.send?.(EventMessageEnum.RESTART)
}
```

### `thread.sleep(ms)` / `thread.wait(condition)`

Waiting utilities:

```typescript
await thread.sleep(1000)  // Attend 1 seconde
await thread.wait(() => fileExists)  // Attend qu'une condition soit vraie
```

### Static access

```typescript
if (RaitonThread.current) {
  console.log("Thread actif")
}
```

## Complete example: lifecycle

```typescript
import "reflect-metadata"
import { Application, RaitonBuilder, RaitonThread } from "raiton/core"
import { ThreadInterface } from "raiton/types"

// 1. Définition du bootstrapper (source/main.ts)
export default async function (thread: ThreadInterface) {
  const app = new Application({ port: 3000 })
  return await thread.setup({ application: app }).run()
}
```

```typescript
// 2. Ce qu'il se passe dans le CLI
const builder = new RaitonBuilder(process.cwd(), {
  serve: true,
  hmr: true,  // Mode dev
})

await builder.prepare()
// → RaitonConfig.sync()
// → Résout source, out, bootstrapper
// → Active le watcher

await builder.boot()
// → Import de main.ts
// → RaitonThread créé
// → bootstrapper.default(thread)
//   → new Application()
//   → thread.setup({ application })
//   → thread.run()
//     → ControllerBuilder.scan()
//   → HTTP Server listen(3000)
```

---

[← config.md](config.md) | [↑ core/](README.md)

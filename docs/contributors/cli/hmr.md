# Hot Module Replacement (HMR)

**File:** `source/core/builder.ts`
**Mechanism:** `fs.watch()` watcher + signals + dynamic reload

> **Navigation:** [← commands.md](commands.md) | [↑ cli/](README.md)

HMR lets you modify source code without restarting the server. Enabled only in `develop` mode.

## How it works

```
Modification d'un fichier .ts
    │
    v
Watcher (fs.watch, recursive)
    │
    v
builder.parse(filename)
    │
    └── dispatch 'hmr:artifact'
            ├── si contrôleur / socket → ControllerBuilder.build({filename, version, timestamp})
            └── sinon → Artifacts.reload(module, filename)
                    → Met à jour le registre des artifacts
```

## Watcher

```typescript
// source/core/builder.ts
protected watching(): this {
  this._watcher = watch(this._source, { recursive: true }, (event, relativePath) => {
    if (this._source && relativePath) {
      this.parse(path.join(this._source, relativePath))
    }
  })
  return this
}
```

The watcher uses Node.js `fs.watch()` with the `recursive: true` option.

## HMR signal

```typescript
// Réception du signal (dans builder.prepare())
if (this.options.hmr && this.options.serve) {
  Raiton.signals.listen('hmr:artifact', async ({filename, version, timestamp}) => {
    const imported = await import(`${filename}?v=${version || 1}&t=${timestamp || Date.now()}`)
    if (isControllerArtifact(filename) || isSocketArtifact(filename)) {
      await ControllerBuilder.build({filename, version, timestamp})
      return
    }

    Artifacts.reload(imported, filename)
  })
}
```

The `hmr:artifact` signal is the only HMR entry point on the runtime side. The file type is resolved locally.

## Reload with cache busting

To avoid the ES module cache, a version and timestamp parameter is added to the import URL:

```typescript
protected async parse(filename: string) {
  const payload = {
    filename,
    timestamp: Date.now(),
    version: this._compiledVersionNumber++,
    type,
  }

  if (Artifacts.is(filename) || isControllerArtifact(filename) || isSocketArtifact(filename)) {
    Raiton.signals.dispatch('hmr:artifact', payload)
  }
}
```

**Versioning:** `this._compiledVersionNumber` is incremented on each modification.

## What is hot-reloaded

| File type | Behavior |
|----------------|-------------|
| `*.controller.ts` / `*.controller.js` | Controller recompilation via `ControllerBuilder.build()` |
| `*.socket.ts` / `*.socket.js` | Socket recompilation via `ControllerBuilder.build()` |
| `*.plugin.ts` / `*.plugin.js` | DI update then mounting of new plugins via `Artifacts.reloadPlugin()` |
| All artifacts listed in `Artifacts.defaultTypes` | Module reload in the registry |
| Other files | Ignored (do not trigger a reload) |

## Example

```bash
# Terminal 1 : démarrage en mode dev
$ bun raiton dev
[HMR] activated
[INFO] Local access: http://localhost:3000/

# Terminal 2 : modification d'un fichier
$ echo "  @Get('/new') newRoute() { return 'ajouté à chaud' }" >> source/controllers/user.controller.ts

# Terminal 1 (automatique) :
[HMR] activated
# La nouvelle route est disponible sans redémarrage
```

## Limitations

- HMR only goes through `hmr:artifact`
- Controllers and sockets are reloaded via the same signal, but handled according to their suffix
- Changes to **configuration** (`raiton.config.json`) require a restart
- Changes to **global middlewares** (`app.use()`) require a restart
- HMR depends on `fs.watch` — may not work on some remote file systems (NFS, Docker volumes on macOS)

---

[← commands.md](commands.md) | [↑ cli/](README.md)

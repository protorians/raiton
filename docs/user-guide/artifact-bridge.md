# Artifact Bridge

The artifact bridge lets you mount code that suffix-based scanning cannot
discover: artifacts provided by npm packages, local files outside the
convention, middleware and application hooks.

> The bridge is **optional**. Without `artifacts.bridge.ts`, the application
> behavior is strictly identical to suffix-based scanning.

## File

By default, Raiton discovers `artifacts.bridge.ts` in the project's `rootDir`
(`source/` by default).

```ts
// source/artifacts.bridge.ts
import {defineArtifactBridge} from "raiton/core";

import {UsersController} from "@acme/users";
import {AuthMiddleware} from "@acme/auth";
import {auditHook} from "./hooks/audit.ts";
import {LegacyController} from "./legacy/handlers.ts";

export default defineArtifactBridge({
    artifacts: [
        // Classes déjà importées (forme recommandée)
        UsersController,

        // Modules : tous les exports décorés sont inspectés
        "@acme/analytics",
        "@acme/legacy/dist/index.js",

        // Fichier local hors convention
        "./legacy/handlers.ts",

        // Middleware applicatif
        {middleware: AuthMiddleware, name: "acme-auth"},

        // Hook applicatif
        {hook: "onRequest", handler: auditHook, name: "acme-audit"},
    ],
});
```

The bridge does not replace `main.ts`: the bootstrap, configuration and
plugins stay in `main.ts`.

## Configuration

```ts
// raiton.config.ts
export default {
    rootDir: "./source",
    artifacts: {
        // Chemin explicite, relatif au workdir ou au rootDir.
        // `false` désactive complètement le bridge.
        bridge: "./artifacts.bridge.ts",
        // Découverte des dépendances directes auto-descriptives (défaut : true).
        packages: true,
        // Restriction optionnelle à certains packages.
        packageAllowlist: ["@acme/users"],
    },
};
```

## Entry types

| Entry | Result |
|---|---|
| `UsersController` | Classification by decorator metadata |
| `"@acme/users"` | Module import, inspection of all named and `default` exports |
| `"./legacy/handlers.ts"` | Local file outside the convention |
| `{middleware, name?, order?}` | Global middleware, after the built-in middleware |
| `{hook, handler, name?}` | Global hook (`onRequest`, `preParsing`, `preHandler`, `onSend`, `onResponse`) |
| `{plugin}` | Delegation to `application.register(plugin)`; also accepts a `@Plugin()` class |

A function without metadata and without a descriptor is ambiguous: it is rejected
with `BRIDGE_ARTIFACT_AMBIGUOUS`.

## Self-describing packages

A **direct** dependency can declare its artifacts:

```json
{
  "name": "@acme/users",
  "peerDependencies": {"raiton": "^6"},
  "raiton": {
    "artifacts": [
      "./dist/users.controller.js",
      "./dist/users.service.js"
    ]
  }
}
```

Or expose a bridge module:

```json
{
  "raiton": {
    "artifacts": "./dist/artifacts.bridge.js"
  }
}
```

Package contract:

- declare `raiton` as a `peerDependency`, never bundle it;
- do not ship a nested copy of Raiton;
- ship JavaScript executable by the target runtime;
- import `reflect-metadata` only once at the application level.

Transitive dependencies are not discovered. There is no recursive scan of
`node_modules`.

## CLI

```bash
raiton artifact --dump --json   # origine scan/bridge, type, package, module, fichier
raiton inspect --json           # section `bridge` du manifeste (artefacts, diagnostics)
raiton why GET /users           # origine, package et module de la route
raiton doctor                   # diagnostics du bridge
```

At runtime, the debug surfaces expose the same inventory:
`/__raiton/ecosystem`, `/__raiton/packages`, `/__raiton/plugins`,
`/__raiton/modules` and `/__raiton/artifacts` (MCP tools `ecosystem.get`,
`packages.list`, `plugins.list`, `modules.list`, `artifacts.list`). See
[debug.md](debug.md#packages-plugins-and-modules).

`build`, `dev` and `start` load the bridge automatically. On Node.js, the
bridge is compiled to `.raiton/server/artifacts.bridge.mjs`. `raiton build` is
recommended before `raiton start` (typecheck + bridge validation); if the
compiled file is missing, `start` compiles on the fly. A stale compiled bridge
is executed as-is after a warning about build freshness.

## Hot reload

- Bun and Deno: the bridge file is watched; additions, removals and
  modifications are reconciled without a full restart.
- Node.js: the existing controlled restart is used.
- External package modules are not watched: restart after
  updating them.

Reloading only removes artifacts owned by the bridge. Routes,
instances, middleware and hooks discovered by the local scan remain intact.

## Diagnostics

All codes are stable and point to this guide:

| Code | Cause |
|---|---|
| `BRIDGE_FILE_NOT_FOUND` | Configured path not found |
| `BRIDGE_FILE_INVALID_EXPORT` | Default export missing or invalid |
| `BRIDGE_IMPORT_FAILED` | Exception during import |
| `BRIDGE_MODULE_NOT_FOUND` | Unresolvable specifier |
| `BRIDGE_ENTRY_INVALID` | Unsupported entry |
| `BRIDGE_ARTIFACT_NOT_FOUND` | Module without a decorated artifact |
| `BRIDGE_ARTIFACT_AMBIGUOUS` | Function without metadata or descriptor |
| `BRIDGE_NAME_COLLISION` | Two classes share the same DI name |
| `BRIDGE_ABI_MISMATCH` | Incompatible Raiton copy in a package |
| `BRIDGE_RUNTIME_UNSUPPORTED` | TypeScript entry on a runtime that does not read it |
| `BRIDGE_NOT_BUNDLED` | Bridge not compiled for Node.js |
| `BRIDGE_PACKAGE_FIELD_INVALID` | Invalid `package.json#raiton.artifacts` |
| `BRIDGE_HOOK_UNKNOWN` | Unsupported hook |

The `BRIDGE_ARTIFACT_DUPLICATE` and `BRIDGE_DUPLICATE_MOUNT` codes are
informative: the first artifact encountered is kept.

## Performance

An absent bridge only costs a few existence checks. Entries form an explicit
allowlist; no unbounded glob or recursive scan of `node_modules` is run. Loading
a bridge with 50 entries must stay within the startup budget documented by
spec 001, excluding external module imports.

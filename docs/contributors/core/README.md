# Core module (`source/core/`)

Raiton's core handles the application lifecycle, routing, middleware, dependency injection, plugins and configuration.

> **Navigation:** [← contributor docs](../README.md) | [↑ Index](../README.md) | [application.md →](application.md)

## Table of contents

| File | Description |
|---------|-------------|
| [application.md](application.md) | `Application` class — configuration, routes, middleware |
| [router.md](router.md) | Routing system — `Router`, `RouteMatcher` |
| [middleware.md](middleware.md) | Middleware pipeline — `MiddlewarePipeline` |
| [controller.md](controller.md) | Controllers — `ControllerBuilder`, compilation |
| [injection.md](injection.md) | Dependency injection — `Injection`, scopes |
| [scheduler.md](scheduler.md) | Task scheduler — `SchedulerManager`, cron, queues |
| [events.md](events.md) | Event runtime — bus, dispatcher, transports, DLQ, outbox |
| [plugin-scope.md](plugin-scope.md) | Plugin system — `PluginScope` |
| [hooks.md](hooks.md) | Lifecycle hooks and artifact hooks — registry, chains, wrappers, HMR |
| [config.md](config.md) | Configuration — `RaitonConfig` |
| [builder-thread.md](builder-thread.md) | Build and thread — `RaitonBuilder`, `RaitonThread` |
| [bun-1.5.md](bun-1.5.md) | Bun 1.5 architecture — capabilities, runtime, AOT, tooling, new APIs |
| [pqc.md](pqc.md) | Post-quantum envelopes, signatures, keys and migration |

```
core/
├── application.ts     → Application — point d'entrée de l'app HTTP
├── builder.ts         → RaitonBuilder — build, serve, HMR
├── thread.ts          → RaitonThread — cycle de vie, serveur
├── context.ts         → RequestContext — état de la requête
├── raiton.ts          → Ration — signaux, thread (statique)
├── server.ts          → Server — config serveur (singleton)
├── hooks.ts           → HookStore — hooks de cycle de vie
├── artifact-hooks/    → hooks d'artefacts — registre, chaînes, wrappers, contexte
├── guards.ts          → RaitonGuards — registre de guards
├── commands.ts        → RaitonCommands — moissonnage de commandes
├── command.ts         → RaitonCommand — classe de base CLI
├── directories.ts     → RaitonDirectories — chemins de travail
├── bytes.util.ts      → parseBytes, formatBytes
├── process.util.ts    → until (attente conditionnelle)
├── config/
│   ├── config.ts      → RaitonConfig — chargeur de config
│   └── define.ts      → defineConfig — builder depuis package.json
├── controller/
│   ├── metadata.ts    → getControllerMetadata
│   ├── compiler.ts    → compileController
│   └── builder.ts     → ControllerBuilder
├── router/
│   ├── router.ts      → Router
│   ├── route.ts       → Route
│   ├── matcher.ts     → RouteMatcher
│   ├── handler.ts     → createHandler
│   └── handler.utils.ts → collecte d'arguments, validation
├── middleware/
│   ├── compose.ts     → middlewareCompose (Koa-style)
│   └── pipeline.ts    → MiddlewarePipeline
├── plugins/
│   ├── plugin.ts      → definePlugin
│   └── scope.ts       → PluginScope
├── injection/
│   └── injection.ts   → Injection (conteneur DI)
├── socket/
│   └── metadata.ts    → getSocketMetadata
├── events/
│   ├── manager.ts     → EventBusManager — transports, abonnements
│   ├── dispatcher.ts  → validation, retry, idempotence, DLQ
│   ├── bus.ts         → EventBus injectable
│   └── transports/    → mémoire, queue, Redis, RabbitMQ
├── scheduler/
│   ├── cron.ts        → parseur cron + prochain run
│   ├── duration.ts    → parseur de durées
│   ├── metadata.ts    → registre des schedulers
│   ├── manager.ts     → SchedulerManager
│   ├── builder.ts     → compileScheduler
│   └── queue/         → backends mémoire, Redis, RabbitMQ
├── artifacts/
│   ├── artifact.ts    → Artifact
│   └── runner.ts      → artifactRunner (stub)
└── helpers/
    └── raiton.ts      → helper raiton (stub)
```

---

[← docs/](../README.md) | [↑ Index](../README.md) | [application.md →](application.md)

# Documentation

> **Official documentation:** [protorians.github.io/raiton.docs](https://protorians.github.io/raiton.docs) — guided feature walkthroughs, runnable examples and the complete online reference.

> **Vocabulary:** the public name for a horizontal module is **Bolt**; a **Kit**
> assembles Bolts. The code keeps `defineModule`, `@Module` and `*.module.ts`
> for compatibility. See the
> [branding page](https://protorians.github.io/raiton.docs/en/docs/6.x/branding/).

The `docs/` folder is split into two tracks:

- [contributors/](contributors/README.md) for documentation aimed at contributors
- [user-guide/](user-guide/README.md) for documentation aimed at developers building their API server

## Navigation

| Section | Description |
|---------|-------------|
| [contributors/](contributors/README.md) | Internal architecture, core, runtime, decorators, plugins, CLI, types |
| [user-guide/](user-guide/README.md) | Startup, project architecture, API, injection, workflow |
| [user-guide/recipes/](user-guide/recipes/README.md) | Executable recipes for each feature |
| [llms.txt](llms.txt) | Compact index for AI agents |
| [llms-full.txt](llms-full.txt) | Full concatenated reference for AI agents |
| [AGENTS.md](AGENTS.md) | Deterministic conventions and known traps |

## Feature guides online

The official site explains each feature with a guided walkthrough, a complete example and the
commands that verify it:

| Feature | Online guide |
|---|---|
| Quick start | [quickstart](https://protorians.github.io/raiton.docs/en/docs/6.x/quickstart/) |
| Application and lifecycle | [application](https://protorians.github.io/raiton.docs/en/docs/6.x/application/) |
| Contracts | [contracts](https://protorians.github.io/raiton.docs/en/docs/6.x/contracts/) |
| Decorators | [decorators](https://protorians.github.io/raiton.docs/en/docs/6.x/decorators/) |
| MCP | [mcp](https://protorians.github.io/raiton.docs/en/docs/6.x/mcp/) |
| Events | [events](https://protorians.github.io/raiton.docs/en/docs/6.x/events/) |
| Authentication | [authentication](https://protorians.github.io/raiton.docs/en/docs/6.x/authentication/) |
| GraphQL | [graphql](https://protorians.github.io/raiton.docs/en/docs/6.x/graphql/) |
| Queues | [queues](https://protorians.github.io/raiton.docs/en/docs/6.x/queues/) |
| CQRS | [cqrs](https://protorians.github.io/raiton.docs/en/docs/6.x/cqrs/) |
| Bolts (modules) | [modules](https://protorians.github.io/raiton.docs/en/docs/6.x/modules/) |
| Application ports | [ports](https://protorians.github.io/raiton.docs/en/docs/6.x/ports/) |
| Agents and AI | [agents](https://protorians.github.io/raiton.docs/en/docs/6.x/agents/) |
| Cryptographic vault | [vault](https://protorians.github.io/raiton.docs/en/docs/6.x/vault/) |
| Domain kits | [kits](https://protorians.github.io/raiton.docs/en/docs/6.x/kits/) |
| Hooks | [hooks](https://protorians.github.io/raiton.docs/en/docs/6.x/hooks/) |
| Observability | [observability](https://protorians.github.io/raiton.docs/en/docs/6.x/observability/) |
| ORM kits | [orm](https://protorians.github.io/raiton.docs/en/docs/6.x/orm/) |
| CLI | [cli](https://protorians.github.io/raiton.docs/en/docs/6.x/cli/) |

The same pages exist in French from the language switcher on the site.

## Opt-in features

| Feature | Guide | Recipe |
|---|---|---|
| Passport authentication | [recipes/authentication.md](user-guide/recipes/authentication.md) | `raiton auth check --json` |
| GraphQL API | [recipes/graphql.md](user-guide/recipes/graphql.md) | `raiton graphql schema --json` |
| Bull/BullMQ queues | [recipes/queues.md](user-guide/recipes/queues.md) | `raiton queue list --json` |
| CQRS | [recipes/cqrs.md](user-guide/recipes/cqrs.md) | `raiton cqrs list --json` |

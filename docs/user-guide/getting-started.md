# Quick start

> **Navigation:** [← user-guide](README.md) | [architecture →](architecture.md)

The expected entry point is `source/main.ts`.
The project can also define `raiton.config.ts` at the root to describe the `rootDir`, the version and the global options.

The expected separation is as follows:
- `raiton.config.ts` describes the project
- `source/main.ts` creates and starts the server
- `source/modules/`, `source/controllers/`, `source/services/` and `source/repositories/` contain the application logic

## Create a project in one command

```bash
bun raiton new my-api --template api --runtime bun --yes
cd my-api
bun raiton dev
bun test
```

`--template` accepts `api`, `minimal` and `mcp-agent`. `--dry-run` prints the
plan without writing, `--offline` and `--no-install` disable installation.

Generated Bun projects include `bunfig.toml`, `@types/bun >= 1.5.0`, and
`check`/`lint`/`fmt` scripts using `--no-script`:

```bash
bun run check          # bun check --no-script
bun run lint           # bun lint --no-script
bun run fmt            # bun fmt --no-script
bun raiton build --compile   # opt-in standalone AOT executable
```

Node.js and Deno templates keep their own tooling and never depend on Bun
commands. See [bun-1.5.md](bun-1.5.md) and [build.md](build.md).

## Install in an existing project

```bash
bun add raiton reflect-metadata
```

## Bootstrap

```typescript
import "reflect-metadata"
import { ThreadInterface } from "raiton/types"
import { Application } from "raiton/core"
import { RuntimeType } from "raiton/framework"

export default async (thread: ThreadInterface) => {
  const app = new Application({
    port: 5711,
    prefix: "/api"
  })

  return await thread.setup({
    application: app,
    runtime: RuntimeType.Bun
  }).run()
}
```

## Start

```bash
bun raiton dev
```

## Project configuration

Example `raiton.config.ts` file:

```typescript
export default {
  rootDir: "./source",
  version: "0.10.0",
  port: 5711,
  pathname: "/",
  artifacts: {
    types: ["controller", "socket", "service"]
  }
}
```

In this schema, Raiton loads files from `source/` and the bootstrapper stays in `source/main.ts`.

## Verify

```bash
curl http://localhost:5711/api/users
```

---

[← user-guide](README.md) | [architecture →](architecture.md)

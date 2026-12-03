# Recipe — create a project

**Goal**: create, start and test an application without manual editing.

**Command**

```bash
raiton new demo --template api --runtime bun --yes
cd demo
bun raiton dev
```

**Main generated file** (`source/main.ts`)

```ts
import "reflect-metadata"
import {Application} from "raiton/core"
import {RuntimeType} from "raiton/framework"
import type {ThreadInterface} from "raiton/types"

export default async (thread: ThreadInterface) => {
  const app = new Application({port: 5711, prefix: "/api"})
  return await thread.setup({application: app, runtime: RuntimeType.Bun}).run()
}
```

**Verification**

```bash
curl http://localhost:5711/api/health
bun test
```

**Expected**: `200` on `/api/health`, generated tests passing, no interactive prompt in CI.

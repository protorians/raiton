# Recipe — generate a resource

**Goal**: produce files that compile and whose test passes.

```bash
raiton generate resource users
raiton generate mcp-tool refund
```

**Generated files**

```text
source/dtos/users.dto.ts
source/repositories/users.repository.ts
source/services/users.service.ts
source/controllers/users.controller.ts
tests/users.test.ts
```

**Dry run and conflicts**

```bash
raiton generate resource users --dry-run
raiton generate resource users --force
```

**Expected**: without `--force`, an existing file is never overwritten (exit code `3`).
With `--dry-run`, no file is written.

## Generate an ORM kit

```bash
raiton generate orm:prisma source/database
raiton generate orm:drizzle source/database --dry-run
raiton generate orm:typeorm source/database
raiton generate orm:kysely source/database
raiton generate orm:sequelize source/database
```

**Generated files** for `orm:prisma`:

```text
source/database/prisma.provider.ts
source/database/prisma.repository.ts
source/database/prisma.service.ts
source/database/index.ts
```

The target must be a relative directory, without `..` or an absolute path. The
generator does not modify `package.json`: install the ORM and its driver
separately. See [../orm.md](../orm.md).

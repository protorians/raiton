# Recette — générer une ressource

**Objectif** : produire des fichiers qui compilent et dont le test passe.

```bash
raiton generate resource users
raiton generate mcp-tool refund
```

**Fichiers produits**

```text
source/dtos/users.dto.ts
source/repositories/users.repository.ts
source/services/users.service.ts
source/controllers/users.controller.ts
tests/users.test.ts
```

**Simulation et conflits**

```bash
raiton generate resource users --dry-run
raiton generate resource users --force
```

**Attendu** : sans `--force`, un fichier existant n'est jamais écrasé (code de sortie `3`).
Avec `--dry-run`, aucun fichier n'est écrit.

## Générer un kit ORM

```bash
raiton generate orm:prisma source/database
raiton generate orm:drizzle source/database --dry-run
raiton generate orm:typeorm source/database
raiton generate orm:kysely source/database
raiton generate orm:sequelize source/database
```

**Fichiers produits** pour `orm:prisma` :

```text
source/database/prisma.provider.ts
source/database/prisma.repository.ts
source/database/prisma.service.ts
source/database/index.ts
```

La cible doit être un répertoire relatif, sans `..` ni chemin absolu. Le
générateur ne modifie pas `package.json` : installez l'ORM et son driver
séparément. Voir [../orm.md](../orm.md).

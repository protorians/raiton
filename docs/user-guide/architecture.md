# Recommended structure

> **Navigation:** [← getting-started](getting-started.md) | [api →](api/README.md)

A simple, readable structure works well for most projects.
The guide recommends domain-based logic, with an API layer and dedicated services.

```text
source/
├── controllers/
├── services/
├── repositories/
├── middleware/
├── plugins/
├── dto/
├── models/
├── modules/
├── core/
└── main.ts
```

The principle is to separate:
- the HTTP layer
- the business logic
- data access
- cross-cutting rules

## Concrete example

For a task management API, a readable structure might look like this:

```text
source/
├── controllers/
│   └── tasks.controller.ts
├── services/
│   └── tasks.service.ts
├── repositories/
│   └── tasks.repository.ts
├── dto/
│   ├── create-task.dto.ts
│   └── update-task.dto.ts
├── middleware/
│   └── auth.middleware.ts
├── plugins/
│   └── openapi.plugin.ts
├── modules/
│   └── tasks/
│       ├── application/
│       ├── domain/
│       └── presentation/
└── main.ts
```

Simple rule:
- `controller` receives the request and returns the response
- `service` applies the business rule
- `repository` talks to the database
- `dto` defines the expected shape of the data

A repository can stay in memory or rely on an ORM. For Prisma, Drizzle,
TypeORM, Kysely or Sequelize, generate the base layer with
`raiton generate orm:<orm> <directory>`; see [orm.md](orm.md).
- `modules/` groups a complete domain when the application grows

## Module layout

A module can be organized as follows:

```text
modules/
└── users/
    ├── application/
    │   └── service/
    ├── domain/
    │   └── entities/
    ├── presentation/
    │   ├── components/
    │   └── views/
    └── index.ts
```

This organization reduces scattered files and makes reading by domain easier.

---

[← getting-started](getting-started.md) | [api →](api/README.md)

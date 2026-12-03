# Best practices

> **Navigation:** [← cli](cli.md) | [↑ user-guide](README.md)

In a Raiton project, keep these simple rules:

- import `reflect-metadata` only once at the entry point
- keep controllers thin
- move business logic into services
- isolate data access in repositories
- prefer stable and explicit routes
- enable security plugins as soon as the API is publicly exposed
- centralize conventions per domain
- use a modular structure when several business features coexist
- import interfaces and types with `import type` (or inline `import {type X}` for a mix) when they are only used at compile time: with Bun and `emitDecoratorMetadata`, a value import of a type-only symbol raises `SyntaxError: Export named '…' not found` at startup — leave runtime entities/classes as value imports

## Example layering

- `UsersController` receives the HTTP request
- `UsersService` applies the business rules
- `UsersRepository` reads/writes the data
- `UsersDto` describes the expected inputs
- `UsersMiddleware` handles cross-cutting rules
- `UsersResponses` keeps a stable output format

This layering keeps the application readable as the number of routes grows.

## What to avoid

- a `main.ts` that contains all the business logic
- controllers that talk directly to the database
- routes without a naming convention
- API documentation separated from the code

---

[← cli](cli.md) | [↑ user-guide](README.md)

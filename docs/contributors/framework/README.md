# Framework Module

The `source/framework/` folder contains the framework's public building blocks: decorators, runtime, responses, exceptions, plugins, utilities, and base classes.

> **Navigation:** [← contributor docs](../README.md) | [↑ Index](../README.md) | [runtime.md →](runtime.md)

## Menu

| Chapter | Description |
|---|---|
| [runtime.md](runtime.md) | Bun and Node adapters, `Runtime` factory |
| [responses.md](responses.md) | HTTP responses, exceptions, render helpers |
| [encryption.md](encryption.md) | Hash, derivation, passwords |
| [env.md](env.md) | Environment variables |
| [base-classes.md](base-classes.md) | DTO, ViewModel, services, repositories, parameter bag |
| [decorators/](decorators/README.md) | Framework decorators |
| [cache/](cache/README.md) | ETag and route cache |
| [plugins/](plugins/README.md) | Body parser, OpenAPI, security |

## What this module provides

- a decorator system based on `reflect-metadata`
- a runtime abstraction for Bun and Node
- ready-to-use responses and exceptions
- helpers for security, OpenAPI and requests
- base classes to structure an application

## Overview of exports

```text
framework/
├── index.ts
├── controllers.ts
├── services.ts
├── repositories.ts
├── view-model.ts
├── data-transfer-object.ts
├── encryption.ts
├── parameter-bag.ts
├── artifacts.ts
├── env.ts
├── cache/
├── decorators/
├── plugins/
├── runtime/
├── enums/
├── constants/
├── exceptions/
├── responses/
└── utilities/
```

## Recommended reading order

1. Start with [runtime.md](runtime.md) to understand HTTP execution.
2. Read [responses.md](responses.md) to see how responses and exceptions are rendered.
3. Read [decorators/README.md](decorators/README.md) for the most visible application-facing part.
4. Read [plugins/README.md](plugins/README.md) for the body parser, OpenAPI and security.
5. Read [base-classes.md](base-classes.md) for the base objects.

## Points to watch

- The module relies heavily on TypeScript metadata.
- The Bun runtime is the most complete.
- Some parts are more framework-architecture oriented than direct application usage.

---

[← contributor docs](../README.md) | [↑ Index](../README.md) | [runtime.md →](runtime.md)

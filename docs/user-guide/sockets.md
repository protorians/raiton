# Sockets

> **Navigation:** [← openapi](openapi/README.md) | [tutorial →](tutorial.md)

Sockets are used to create real-time exchanges.

## Example

```typescript
import { Socket, OnSocketConnect, OnSocketMessage } from "raiton/framework"

@Socket("/chat")
export class ChatSocket {
  @OnSocketConnect()
  connect() {
    return { connected: true }
  }

  @OnSocketMessage("message")
  message(payload: any) {
    return { ok: true, payload }
  }
}
```

## Why use it

- real-time notifications
- chat
- instant synchronization

## How to use it

- declare a socket class
- add handlers with `@OnSocketConnect()` and `@OnSocketMessage()`

## Advantages

- natural integration with the Bun runtime
- simple declaration API

## Limitations

- more limited support than HTTP
- depends on the chosen runtime

---

[← openapi](openapi/README.md) | [tutorial →](tutorial.md)

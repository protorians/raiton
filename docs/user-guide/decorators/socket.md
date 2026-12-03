# `@Socket()` and socket decorators

> **Navigation:** [← middleware](middleware.md) | [api-tags →](api-tags.md)

Socket decorators are used to define a namespace and event handlers for a real-time controller.

## Related decorators

- `@Socket()`
- `@OnSocketConnect()`
- `@OnSocketDisconnect()`
- `@OnSocketMessage()`
- `@OnSocketEvent()`

## Why use it

- group real-time events in a class
- keep a structure close to HTTP controllers
- declare an explicit namespace

## How to use it

- mark the class with `@Socket("/chat")`
- add the event handlers on the methods
- use `@OnSocketEvent("event-name")` to target a specific event

## Example

```typescript
import { Socket, OnSocketConnect, OnSocketMessage } from "raiton/framework"

@Socket("/chat")
export class ChatSocket {
  @OnSocketConnect()
  connect() {
    return "connected"
  }

  @OnSocketMessage("message")
  onMessage(payload: { text: string }) {
    return payload
  }
}
```

## Advantages

- more readable real-time API
- explicit namespace
- pattern consistent with HTTP controllers

## Drawbacks

- harder to test than a classic handler
- depends on the runtime's socket lifecycle

---

[← middleware](middleware.md) | [api-tags →](api-tags.md)

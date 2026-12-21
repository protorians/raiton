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

## Backpressure

Each WebSocket connection has a bounded message queue managed by
`SocketBackpressureManager`. Messages are processed sequentially per socket.
When the queue reaches `highWaterMark` or `maxBytes`, the runtime calls
`pause()` and stops reading until the queue drains below half the threshold,
then calls `resume()`. Binary and large payloads are accounted for, errors are
reported through `error(error, ws)` and queues are released on close or
disconnect.

```typescript
export default {
  rootDir: "./source",
  websocket: {
    backpressure: {enabled: true, highWaterMark: 64, maxBytes: 1_048_576},
  },
}
```

Set `websocket.backpressure: false` to disable bounded queues. The safe default
is an enabled bounded queue (`highWaterMark: 64`); no allocator or timer runs
when no socket is active.

## Limitations

- more limited support than HTTP
- depends on the chosen runtime
- Bun 1.5 does not support WebSockets over HTTP/2 (`http2: true` refuses
  upgrades with `426 WEBSOCKET_HTTP2_UNSUPPORTED`)

---

[← openapi](openapi/README.md) | [tutorial →](tutorial.md)

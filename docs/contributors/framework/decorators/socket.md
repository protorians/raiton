# Socket Decorators

**File:** `source/framework/decorators/socket.decorator.ts`
**Import:** `import { Socket, OnSocketConnect, OnSocketDisconnect, OnSocketMessage, OnSocketEvent } from "raiton/framework"`

> **Navigation:** [← middleware.md](middleware.md) | [↑ decorators/](README.md) | [openapi.md →](openapi.md)

The socket decorators allow you to define handlers for websocket events.

## `@Socket(namespace?)`

Marks a class as a socket handler. The namespace is optional (default: `"/"`).

```typescript
@Socket("/chat")
export class ChatSocket {
  // ...
}
```

**Internal behavior:**
1. Calls `@Injectable(LifetimeEnum.TRANSIENT, className)` → registers in the DI
2. Creates the metadata via `getSocketMetadata(target.prototype)` and sets the namespace

## `@OnSocketConnect()`

Handler called when a client connects.

```typescript
@Socket("/chat")
export class ChatSocket {
  @OnSocketConnect()
  onConnect() {
    console.log("Client connecté au chat")
  }
}
```

## `@OnSocketDisconnect()`

Handler called on disconnection.

```typescript
@Socket("/chat")
export class ChatSocket {
  @OnSocketDisconnect()
  onDisconnect() {
    console.log("Client déconnecté du chat")
  }
}
```

## `@OnSocketMessage(name?)`

Handler for incoming messages.

```typescript
@Socket("/chat")
export class ChatSocket {
  @OnSocketMessage("message")
  onMessage(data: any) {
    console.log("Message reçu:", data)
    // Répondre...
    // this.send("response", { received: true })
  }
}
```

If `name` is omitted, the method name is used.

## `@OnSocketEvent(name)`

Handler for a named socket event.

```typescript
@Socket("/chat")
export class ChatSocket {
  @OnSocketEvent("typing")
  onTyping(data: { userId: string }) {
    console.log(`${data.userId} est en train d'écrire...`)
  }

  @OnSocketEvent("join")
  onJoin(data: { room: string }) {
    console.log(`Rejoint le salon ${data.room}`)
  }
}
```

## Full example

```typescript
import { Socket, OnSocketConnect, OnSocketDisconnect, OnSocketMessage, OnSocketEvent } from "raiton/framework"

@Socket("/chat")
export class ChatHandler {
  private onlineUsers = new Map<string, string>()

  @OnSocketConnect()
  connected() {
    console.log("Nouvelle connexion au chat")
  }

  @OnSocketDisconnect()
  disconnected() {
    console.log("Déconnexion du chat")
  }

  @OnSocketMessage("message")
  handleMessage(data: { room: string; text: string; user: string }) {
    console.log(`[${data.room}] ${data.user}: ${data.text}`)
    // Diffuser aux autres clients...
  }

  @OnSocketEvent("join")
  joinRoom(data: { room: string; user: string }) {
    this.onlineUsers.set(data.user, data.room)
    console.log(`${data.user} a rejoint ${data.room}`)
  }

  @OnSocketEvent("leave")
  leaveRoom(data: { room: string; user: string }) {
    this.onlineUsers.delete(data.user)
    console.log(`${data.user} a quitté ${data.room}`)
  }
}
```

## Socket metadata

Metadata is stored via Reflect symbols (see `METADATA_KEYS.SOCKET_METADATA`):

```typescript
interface SocketMetaInterface {
  namespace: string
  events: Array<{
    type: SocketEventType      // "connect" | "disconnect" | "message" | "event"
    name: string               // Nom de l'événement
    propertyKey: string         // Nom de la méthode
  }>
}
```

Use `getSocketMetadata(target)` from `source/core/socket/metadata.ts` to read the metadata of a socket class.

## Notes

- The socket runtime is implemented for the **Bun** adapter (`source/framework/runtime/bun/server.ts`). Requests with the `Upgrade: websocket` header are routed to the corresponding socket namespace; the others remain handled by the HTTP router.
- The namespace is matched against the request `pathname`. The application prefix (`prefix`, e.g. `/api`) is automatically taken into account: `ws://host/notifications` and `ws://host/api/notifications` both reach a socket registered on `/notifications`.
- A **transient instance** of the socket class is created per connection via the injection container: each client has its own state. The same instance receives `connect`, `message` and `disconnect`.
- The `.socket.ts` artifacts are scanned automatically at boot (like controllers) and reloaded in HMR.

### Message protocol

The client sends JSON frames `{ event, data }`:

```typescript
ws.send(JSON.stringify({
  event: 'mon-evenement',
  data: { cle: 'valeur' }
}))
```

- `event`: event name (`@OnSocketEvent(name)`) or message name (`@OnSocketMessage(name)`).
- `data`: payload passed to the handler.
- Without an `event` field, the frame is routed to a handler of type `message` (raw payload).

If a handler **returns a value** (e.g. `RaitonResponses(...)`), the runtime automatically sends it to the client as a JSON frame.

| Case | Behavior |
|-----|--------------|
| Event found | Handler call, any response sent back to the client |
| Unknown event | Response `{ statusCode: 404, message: "Socket event \"...\" not found", data: null }` |
| Error in the handler | Response `{ statusCode: 500, message: "Internal server error", data: null }` |

### Socket metadata

---

[← middleware.md](middleware.md) | [↑ decorators/](README.md) | [openapi.md →](openapi.md)

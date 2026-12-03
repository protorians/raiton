# Event decorators (contributors)

`source/framework/decorators/event.decorator.ts` provides `@EventSubscriber()` and `@OnEvent()`.

## `@EventSubscriber(options?)`

1. Reads the metadata already deposited by the method decorators on the prototype.
2. Merges the class options and validates `concurrency`, `prefetch`, `maxInFlight`, `retries`, `timeout`, `ack`, `retry`, `transport`, `queue`, `group` and the `broadcast` + `group` incompatibility.
3. Applies `@Injectable(LifetimeEnum.SINGLETON, name)`.
4. Does not register the subscriber in the runtime registry: `compileEventSubscriber()` does so at scan or bridge mount time, which avoids false collisions during HMR.

An empty subscriber therefore only fails at startup (`EVENT_SUBSCRIBER_EMPTY`), not at import.

## `@OnEvent(event, options?)`

- Accepts an `EventDefinition` or a `name` / `name@version` string.
- Deposits `{eventName, eventVersion?, propertyKey, options, filter?, priority}` on the prototype.
- Rejects two identical decorators on the same method and the same event (`EVENT_HANDLER_DUPLICATE`).
- Method options take precedence over class options; `retry` is merged.

## Public metadata

```ts
getEventSubscriberMetadata(target)
getEventHandlerMetadata(target)
effectiveHandlerOptions(subscriberOptions, handlerOptions)
registerEventSubscriber(construct, {file, origin, package})
unregisterEventSubscriber(name)
```

## Execution pipeline

1. Classification by suffix (`*.subscriber.ts`, …) or by metadata (`EVENT_SUBSCRIBER`) mounts the artifact.
2. `compileEventSubscriber()` validates, replaces any previous subscriber, resolves the instance via `Injection.resolve()` then `EventBusManager.registerSubscriber()`.
3. The dispatcher filters handlers by `name`/`version`, applies the middlewares then runs the handlers by ascending priority.
4. `ack` is sent after success; a failure follows retry → DLQ → `nack`.

## Exports

The public symbols are exported from:

- `raiton/framework` (`EventSubscriber`, `OnEvent`);
- `raiton/contracts` (`defineEvent`);
- `raiton/types` (`EventDefinition`, `EventContextInterface`, options, transports);
- `raiton/core` (`EventBus`, `EventBusManager`, transports, stores);
- `raiton/events/testing` (`createEventHarness`);
- `raiton/events/middleware` (ready-to-use middlewares).

# Observability and operations

Observability is opt-in. When disabled, it adds no work on the hot path.

## Enable

```bash
RAITON_OBSERVABILITY=off|metrics|traces|all
RAITON_METRICS_PATH=/metrics
RAITON_OTEL_ENDPOINT=http://localhost:4318
RAITON_REQUEST_ID_HEADER=x-request-id
RAITON_SHUTDOWN_TIMEOUT_MS=10000
RAITON_ACCESS_LOG=1
```

`RAITON_ACCESS_LOG=1` adds one line per request with the correlation
identifier and the trace identifier. Error logs always carry
the identifier.

Or in `raiton.config.ts`:

```ts
export default {
  observability: {mode: "all", metricsPath: "/metrics"},
  shutdown: {timeoutMs: 10000},
}
```

## Correlation

Each request receives an identifier:

- taken from `x-request-id` if it is valid;
- otherwise generated;
- present in the response, the logs and the context (`ctx.state.requestId`).

## Metrics

`GET /metrics` exposes the Prometheus text format:

- `http_requests_total{method,route,status}`
- `http_request_duration_seconds` (histogram)
- `http_errors_total{method,route,status}`

The path is relative to the application prefix.

## Traces

- Incoming spans use `traceparent` when it is provided.
- Outgoing calls must use `tracedFetch` (exported by `raiton/framework`) to share the trace.
- OTLP/HTTP JSON export to `RAITON_OTEL_ENDPOINT`.

## Errors

All public HTTP errors follow the `code → status → message → docsUrl` catalog. In production, no stack trace is returned.

## Graceful shutdown

On `SIGINT`/`SIGTERM`:

1. readiness immediately switches to `false` (`/health` responds 503);
2. new connections are refused;
3. in-flight requests are drained until `shutdown.timeoutMs`;
4. the process exits with `0`.

## Budgets

The budgets from spec 001 remain the reference:

| Mode | Target p50 overhead |
|---|---|
| `off` | 0 measurable |
| `metrics` | ≤ 5 % |
| `traces` | ≤ 10 % |

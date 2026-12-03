# Recipe — observability

**Goal**: correlate, measure and shut down gracefully.

```bash
RAITON_OBSERVABILITY=all raiton dev
curl -i -H 'x-request-id: req-123' http://localhost:5711/api/health
curl http://localhost:5711/api/metrics
```

**Expected**

- response containing `x-request-id: req-123`;
- Prometheus metrics `http_requests_total` and `http_request_duration_seconds`;
- on shutdown, `/health` returns `503` immediately, in-flight requests are drained then the process exits with `0`.

**Budget**: `off` = no measurable overhead; `metrics` ≤ 5% p50; `traces` ≤ 10% p50.

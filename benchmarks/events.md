# Event runtime benchmark

Reference run: 2026-11-28, Bun 1.4.2, Apple Silicon.

Command:

```bash
bun run bench:events --check
```

| Scenario | p50 | p90 | Budget p50 |
|---|---:|---:|---:|
| Disabled runtime (`getStats`) | 0.09 µs | 0.25 µs | 5 µs |
| TypeBox payload validation | 1.18 µs | 2.30 µs | 30 µs |
| Envelope creation | 0.86 µs | 1.87 µs | 20 µs |
| Memory publication | 45.58 µs | 61.93 µs | 50 µs |
| Memory dispatch + drain | 57.25 µs | 65.00 µs | 100 µs |

All budgets are respected. Durable transports are not part of the CI budget because they depend on an external broker.

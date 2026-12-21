# Bun 1.5 benchmarks

Runtime: bun 1.5.0

| Scenario | Measure |
|---|---|
| Compression disabled no-op | 141.13 ns |
| Compression (br) | 0.1853 ms for 4203 B → 82 B (0.0195) |
| WebSocket backpressure | 2000 messages in 8.699 ms (20 pauses, 20 resumes) |
| diffText (200 lines) | 11.777 ms |
| allKeyed (500 rounds) | 1.206 ms |
| Idle server RSS delta | -503808 B |

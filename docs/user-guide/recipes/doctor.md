# Recipe — diagnostics

**Goal**: get a corrective action for each problem.

```bash
raiton doctor
raiton doctor --json
raiton doctor --fix
```

**Expected**

- each problem exposes a stable code, a severity, an action and a documentation link;
- `--fix` applies only safe fixes (for example `.env.example`);
- an error with severity `error` returns exit code `4`;
- an invalid configuration prevents the server from listening and lists the faulty fields.

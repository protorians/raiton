# AI-assisted runtime debug

> **Navigation:** [← observability](observability.md) | [best-practices →](best-practices.md)

Raiton exposes a set of debug surfaces intended for developers and AI agents:
invoke a route without guessing its contract, find a request by its identifier,
explain a failure, and verify contracts end to end. All surfaces are **opt-in**
and disabled by default in production.

## Activation

The surfaces are active in development (`develop`, HMR, or
`NODE_ENV=development`). In production, explicit activation is required:

```ts
// raiton.config.ts
export default {
  debug: {
    enabled: true,
    journal: {enabled: true, capture: "full", capacity: 1_000},
    http: {enabled: true, basePath: "/__raiton", loopbackOnly: true},
    mcp: {enabled: true, path: "/__raiton/mcp"},
    replay: {allowUnsafeMethods: false},
  },
}
```

Environment variables: `RAITON_DEBUG`, `RAITON_DEBUG_JOURNAL`,
`RAITON_DEBUG_MCP`, and `RAITON_DEBUG_TOKEN`.

## Invoking a route

```bash
raiton call GET /api/items/:id --param id=42 --json
raiton call POST /api/items --data '{"name":"Raiton"}' --json
raiton call POST /api/items --data @payload.json --url http://localhost:5711
raiton call POST /api/items --example create --dry-run
```

- the route is resolved from the manifest (prefix, parameters, query, headers);
- input is validated **before** sending: an invalid body never runs the handler;
- the result contains the resolved request, the status, the body, the duration, and the correlation and trace identifiers;
- an output contract violation is reported with the route and the field;
- `--json` writes a single document to `stdout`; logs stay on `stderr`.

Exit codes: `0` response received, `1` invalid usage, `2` missing prerequisite or
connection impossible, `4` validation, output contract, or `--fail-on`.

## Journal, explanation and replay

```bash
raiton requests --since 5m --status 4xx --limit 20
raiton requests --package @acme/users --module users.controller --json
raiton explain <requestId>
raiton explain --last --json
raiton call --replay <requestId> --force
```

The listed entries carry their origin (`scan`, `bridge`, `package`) and, where
applicable, the owning package and module.

The journal is a bounded ring buffer (1,000 entries and 8 MiB by default,
expiring after 15 minutes). Bodies, headers, query, and parameters are redacted
and then truncated to `maxBodyBytes` (64 KiB by default).

The explanation contains the route, the source file and line, the handler, its
possible owner (`package` or `module`), the timeline (middleware, validation,
cache, handler), the root cause, the expected/received values, and the next
actions. Replaying non-idempotent methods requires `--force` (or
`debug.replay.allowUnsafeMethods`).

The journal lives in memory in the application process. To chain two short CLI
commands, Raiton keeps a bounded session journal in `.raiton/debug-session.json`;
`raiton requests` and `raiton explain` first target a running application
(`--url`), then this journal.

## Packages, plugins and modules

The debug surfaces reach down to the artifacts provided by Raiton-compatible
packages, the bridge artifact, and plugins. A single report ties together:

- **packages**: installed version, `peerDependencies.raiton` range, number of
  artifacts/modules, and ABI compatibility (nested copy, wrong peer);
- **modules**: module specifier (or local path) that exposed each controller,
  service, middleware, hook, or plugin;
- **plugins**: bridge/package plugins merged with the plugins actually installed
  on the application (`registered`);
- **artifacts**: origin `scan`, `bridge`, or `package`, file, package, and
  module;
- **diagnostics**: stable bridge codes with corrective action.

```bash
curl http://localhost:5711/__raiton/ecosystem
curl http://localhost:5711/__raiton/packages
curl http://localhost:5711/__raiton/plugins
curl http://localhost:5711/__raiton/modules
curl http://localhost:5711/__raiton/artifacts
raiton artifact --dump --json
raiton why GET /users
```

`raiton explain` displays an `owner:` line when the route comes from a package
or a module. `raiton verify` adds `origin`, `package`, and `module` to each
result, including for routes imported by `artifacts.bridge.ts` or auto-discovered
in `package.json#raiton.artifacts`. `raiton doctor` and the MCP tool `doctor.run`
fail on a bridge diagnostic with severity `error` or on an unresolved entry.

## Debug MCP server

```bash
raiton mcp debug --stdio
raiton mcp debug --http --port 5711 --token "$RAITON_DEBUG_TOKEN"
```

In application mode, the HTTP transport is mounted on `/__raiton/mcp` when
`debug.mcp.enabled` is true. The exposed tools are:

| Tool | Safety | Role |
|---|---|---|
| `routes.list` | read-only | Routes from the manifest |
| `routes.get` | read-only | Schemas, examples, and source of a route |
| `routes.call` | non-destructive | Call with validation and output contract |
| `requests.recent` | read-only | Recent entries without bodies |
| `requests.get` | read-only | Details of an entry |
| `requests.explain` | read-only | Timeline, cause, and actions |
| `requests.replay` | destructive, hidden by default | Explicit replay |
| `doctor.run` | read-only | Project diagnostics |
| `manifest.get` | read-only | Versioned manifest |
| `ecosystem.get` | read-only | Packages, modules, plugins, artifacts, and diagnostics |
| `artifacts.list` | read-only | Artifacts and owner (module/package) |
| `packages.list` | read-only | Compatible packages, versions, and ABI |
| `plugins.list` | read-only | Bridge/package plugins and installed plugins |
| `modules.list` | read-only | Modules and the artifacts they expose |
| `logs.tail` | read-only | Last redacted lines |

The server passes the existing HTTP and stdio conformance suite
(`raiton mcp conformance`). Scopes are `debug:read`, `debug:call`,
`debug:replay`, and `debug:admin`; calls are audited by the MCP infrastructure.

## Verifying contracts

```bash
raiton verify --json
raiton verify --route /api/items --fail-on 4xx,5xx
raiton verify --package @acme/users --origin package --json
raiton verify --module users.controller --json
raiton verify --from openapi --json
```

Each route is called with its example (declared with `@Example()` or generated
from the schema), the status and the output contract are validated, and then a
per-route report is produced. Non-idempotent methods are skipped by default and
listed in `skipped`; `--allow-unsafe` runs them explicitly.
The `--package`, `--module`, and `--origin` filters target routes imported by the
bridge artifact or by a package.
A failure returns code `4` and valid JSON.

## Security

- surfaces disabled by default in production (`debug.enabled=false`);
- local binding by default (`loopbackOnly`) and token required outside loopback;
- constant-time token comparison, `x-raiton-debug-token` header or `Authorization: Bearer`;
- recursive redaction of sensitive headers and fields, extensible via `debug.journal.redact`;
- no stack or internal location in production errors;
- non-idempotent replay refused without explicit confirmation;
- bodies and stacks truncated before storage; the journal never waits and never fails a request.

## Enriched errors

In development, an error contains the stable code, the status, the message, the
documentation link, the correlation identifier, a corrective action (`hint`), and
in `details` the path, the code, the expected value, the received value, and the
contract location. In production, only the code, the status, the message, the
documentation, the `hint`, and the correlation are exposed.

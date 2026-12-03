# Recipe — inventory and origin of a route

**Goal**: get a machine-readable truth about the project.

```bash
raiton inspect --json > manifest.json
raiton inspect --check
raiton routes --json
raiton why GET /api/users/:id --json
```

**Expected**

- `manifest.json` validates `schemaVersion: "1.0.0"`;
- routes, artifacts, injection graph, configuration keys, environment variables, MCP tools and source locations;
- `why` returns the file, line, decorator and artifact;
- in development, `GET /__dev` shows the same information.

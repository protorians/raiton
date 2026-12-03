# Recipe — MCP HTTP and stdio

**Goal**: serve the same tools over both transports, with default-deny on destructive tools.

```ts
@McpServer({name: "math", path: "/mcp"})
export class MathServer {
  @McpTool({name: "add", annotations: {readOnlyHint: true}})
  add(@McpArg("a", "First", Number) a: number, @McpArg("b", "Second", Number) b: number) {
    return {result: a + b}
  }

  @McpTool({name: "drop", annotations: {destructiveHint: true}})
  drop() {
    return {dropped: true}
  }
}
```

**Commands**

```bash
raiton mcp list --json
raiton mcp inspect math --json
raiton mcp test math.add --args '{"a":1,"b":2}' --json
raiton mcp serve math --stdio
raiton mcp conformance math --json
```

**Expected**

- `tools/list` contains `add`, not `drop`.
- `tools/call` on `drop` returns `Tool not found`.
- HTTP and stdio pass the same conformance suite.
- Audit logs go to stderr and secrets are redacted.

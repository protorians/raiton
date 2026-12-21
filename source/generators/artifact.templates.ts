import { camel, kebab, pascal, plural } from "../bin/name-utils.ts";
import { Raiton } from "../core/raiton.ts";

export type ArtifactType =
    | "controller"
    | "service"
    | "repository"
    | "dto"
    | "mcp-tool"
    | "event"
    | "subscriber"
    | "plugin"
    | "test"
    | "resource"
    | "command";

export const ARTIFACT_TYPES: ArtifactType[] = [
    "controller",
    "service",
    "repository",
    "dto",
    "mcp-tool",
    "event",
    "subscriber",
    "plugin",
    "test",
    "resource",
    "command",
];

export interface ArtifactFile {
    path: string;
    content: string;
}

function controllerFile(name: string, withService = false): ArtifactFile {
    const className = `${pascal(name)}Controller`;
    const route = `/${kebab(plural(name))}`;
    const serviceImport = withService
        ? `import {Create${pascal(name)}} from "../dtos/${kebab(name)}.dto"\nimport {${pascal(name)}Service} from "../services/${kebab(name)}.service"\n`
        : "";
    const constructor = withService ? `  constructor(private readonly service: ${pascal(name)}Service) {}\n\n` : "";
    const listBody = withService ? "return this.service.list()" : "return []";
    const createRoute = withService
        ? `
  @Post("/")
  @Input(Create${pascal(name)})
  create(@Body() input: Create${pascal(name)}) {
    return this.service.create(input)
  }
`
        : "";

    return {
        path: `source/controllers/${kebab(name)}.controller.ts`,
        content: `import {${withService ? "Body, " : ""}Controllable, Get, Post} from "${Raiton.identifier}/framework"
${withService ? `import {Input} from "${Raiton.identifier}/contracts"\n` : ""}${serviceImport}
@Controllable("${route}")
export class ${className} {
${constructor}  @Get("/")
  list() {
    ${listBody}
  }
${createRoute}}
`,
    };
}

function serviceFile(name: string, withRepository = false): ArtifactFile {
    const className = `${pascal(name)}Service`;
    const repositoryImport = withRepository
        ? `import type {Create${pascal(name)}} from "../dtos/${kebab(name)}.dto"\nimport {${pascal(name)}Repository} from "../repositories/${kebab(name)}.repository"\n`
        : "";
    const constructor = withRepository
        ? `  constructor(private readonly repository: ${pascal(name)}Repository) {}\n\n`
        : "";
    const methods = withRepository
        ? `  list() {
    return this.repository.list()
  }

  create(input: Create${pascal(name)}) {
    return this.repository.save({id: crypto.randomUUID(), name: input.name})
  }
`
        : `  private readonly items: string[] = []

  list(): string[] {
    return [...this.items]
  }

  add(value: string): string {
    this.items.push(value)
    return value
  }
`;

    return {
        path: `source/services/${kebab(name)}.service.ts`,
        content: `import {Injectable} from "${Raiton.identifier}/framework"
${repositoryImport}
@Injectable()
export class ${className} {
${constructor}${methods}}
`,
    };
}

function repositoryFile(name: string): ArtifactFile {
    return {
        path: `source/repositories/${kebab(name)}.repository.ts`,
        content: `import {Injectable} from "${Raiton.identifier}/framework"

export interface ${pascal(name)}Record {
  id: string
  name: string
}

@Injectable()
export class ${pascal(name)}Repository {
  private readonly items = new Map<string, ${pascal(name)}Record>()

  list(): ${pascal(name)}Record[] {
    return [...this.items.values()]
  }

  find(id: string): ${pascal(name)}Record | undefined {
    return this.items.get(id)
  }

  save(record: ${pascal(name)}Record): ${pascal(name)}Record {
    this.items.set(record.id, record)
    return record
  }
}
`,
    };
}

function dtoFile(name: string): ArtifactFile {
    const typeName = pascal(name).startsWith("Create") ? pascal(name) : `Create${pascal(name)}`;
    return {
        path: `source/dtos/${kebab(name)}.dto.ts`,
        content: `import {t} from "${Raiton.identifier}/contracts"

export const ${typeName} = t.object({
  name: t.string().min(1),
})

export type ${typeName} = t.infer<typeof ${typeName}>
`,
    };
}

function mcpToolFile(name: string): ArtifactFile {
    const toolName = camel(name);
    const className = `${pascal(name)}McpServer`;
    return {
        path: `source/mcp/${kebab(name)}.mcp.ts`,
        content: `import {McpArg, McpServer, McpTool} from "${Raiton.identifier}/framework"

@McpServer({
  name: "${kebab(name)}",
  version: "1.0.0",
  description: "${pascal(name)} tool server",
  path: "/mcp",
})
export class ${className} {
  @McpTool({
    name: "${toolName}",
    description: "Generated ${toolName} tool",
    annotations: {readOnlyHint: false, destructiveHint: false},
  })
  ${toolName}(@McpArg("value", "Input value", String) value: string) {
    return {value, ok: true}
  }
}
`,
    };
}

function commandFile(name: string): ArtifactFile {
    const command = kebab(name);
    const className = `${pascal(name)}Command`;
    return {
        path: `.raiton/cli/commands/${command}.command.ts`,
        content: `import {RaitonCommand} from "${Raiton.identifier}/core"

export default class ${className} extends RaitonCommand {
  public readonly name = "${command}"
  public readonly description = "${pascal(name)} command"

  public register(): void {
    this.cli
      .command(this.name)
      .description(this.description)
      .action(() => this.run())
  }

  private async run(): Promise<void> {
    // Add the command logic here.
    console.log("${command} command executed")
  }
}
`,
    };
}

export type TestRuntime = "bun" | "node" | "deno";

function testFile(name: string, withRepository = false, runtime: TestRuntime = "bun"): ArtifactFile {
    const className = `${pascal(name)}Service`;
    const repository = `${pascal(name)}Repository`;
    if (withRepository) {
        return {
            path: `tests/${kebab(name)}.test.ts`,
            content:
                runtime === "bun"
                    ? `import {describe, expect, it} from "bun:test"
import {${repository}} from "../source/repositories/${kebab(name)}.repository.ts"
import {${className}} from "../source/services/${kebab(name)}.service.ts"

describe("${className}", () => {
  it("creates and lists records", () => {
    const service = new ${className}(new ${repository}())
    const created = service.create({name: "Raiton"})
    expect(created.name).toBe("Raiton")
    expect(service.list().length).toBe(1)
  })
})
`
                    : `import {describe, it} from "node:test"
import assert from "node:assert/strict"
import {${repository}} from "../source/repositories/${kebab(name)}.repository.ts"
import {${className}} from "../source/services/${kebab(name)}.service.ts"

describe("${className}", () => {
  it("creates and lists records", () => {
    const service = new ${className}(new ${repository}())
    const created = service.create({name: "Raiton"})
    assert.equal(created.name, "Raiton")
    assert.equal(service.list().length, 1)
  })
})
`,
        };
    }

    return {
        path: `tests/${kebab(name)}.test.ts`,
        content:
            runtime === "bun"
                ? `import {describe, expect, it} from "bun:test"
import {${className}} from "../source/services/${kebab(name)}.service.ts"

describe("${className}", () => {
  it("stores a value", () => {
    const service = new ${className}()
    expect(service.add("raiton")).toBe("raiton")
    expect(service.list()).toEqual(["raiton"])
  })
})
`
                : `import {describe, it} from "node:test"
import assert from "node:assert/strict"
import {${className}} from "../source/services/${kebab(name)}.service.ts"

describe("${className}", () => {
  it("stores a value", () => {
    const service = new ${className}()
    assert.equal(service.add("raiton"), "raiton")
    assert.deepEqual(service.list(), ["raiton"])
  })
})
`,
    };
}

function pluginFile(name: string): ArtifactFile {
    const className = `${pascal(name)}Plugin`;
    const key = camel(name);
    return {
        path: `source/plugins/${kebab(name)}.plugin.ts`,
        content: `import {Plugin} from "${Raiton.identifier}/framework"
import type {PluginScope} from "${Raiton.identifier}/core"

@Plugin({name: "${kebab(name)}"})
export class ${className} {
  setup(scope: PluginScope) {
    scope.addHook("onRequest", (context) => {
      context.state.${key} = true
    })
  }
}
`,
    };
}

function eventName(name: string): string {
    return name.includes(".") ? name : kebab(name).replace(/-/g, ".");
}

function eventFile(name: string): ArtifactFile {
    const pascalName = pascal(name);
    const identifier = `${pascalName}Event`;
    return {
        path: `source/events/${kebab(eventName(name))}.event.ts`,
        content: `import {defineEvent, t} from "${Raiton.identifier}/contracts"
import type {EventPayload} from "${Raiton.identifier}/types"

export const ${identifier} = defineEvent({
  name: "${eventName(name)}",
  version: 1,
  description: "${pascalName} event",
  payload: t.object({
    id: t.string().min(1),
  }),
})

export type ${identifier}Payload = EventPayload<typeof ${identifier}>
`,
    };
}

function subscriberFile(name: string): ArtifactFile {
    const event = eventFile(name);
    const pascalName = pascal(name);
    const subscriber = `${pascalName}Subscriber`;
    const identifier = `${pascalName}Event`;
    const eventImport = event.path.replace(/\.ts$/, "").split("source/")[1];
    return {
        path: `source/subscribers/${kebab(name)}.subscriber.ts`,
        content: `import {EventSubscriber, OnEvent} from "${Raiton.identifier}/framework"
import type {EventContextInterface} from "${Raiton.identifier}/types"
import {${identifier}} from "../${eventImport}"
import type {${identifier}Payload} from "../${eventImport}"

@EventSubscriber({name: "${kebab(name)}-events"})
export class ${subscriber} {
  @OnEvent(${identifier})
  async handle(ctx: EventContextInterface<${identifier}Payload>) {
    ctx.logger.debug("handled ${eventName(name)} " + ctx.id)
  }
}
`,
    };
}

function eventTestFile(name: string, runtime: TestRuntime = "bun"): ArtifactFile {
    const pascalName = pascal(name);
    const identifier = `${pascalName}Event`;
    const eventImport = `../source/events/${kebab(eventName(name))}.event.ts`;
    return {
        path: `tests/${kebab(name)}.event.test.ts`,
        content:
            runtime === "bun"
                ? `import {describe, expect, it} from "bun:test"
import {${identifier}} from "${eventImport}"

describe("${identifier}", () => {
  it("validates its payload", async () => {
    const result = await ${identifier}.validate({id: "1"})
    expect(result.success).toBe(true)
    const invalid = await ${identifier}.validate({})
    expect(invalid.success).toBe(false)
  })
})
`
                : `import {describe, it} from "node:test"
import assert from "node:assert/strict"
import {${identifier}} from "${eventImport}"

describe("${identifier}", () => {
  it("validates its payload", async () => {
    const result = await ${identifier}.validate({id: "1"})
    assert.equal(result.success, true)
    const invalid = await ${identifier}.validate({})
    assert.equal(invalid.success, false)
  })
})
`,
    };
}

function subscriberTestFile(name: string, runtime: TestRuntime = "bun"): ArtifactFile {
    const pascalName = pascal(name);
    const identifier = `${pascalName}Event`;
    const subscriber = `${pascalName}Subscriber`;
    const eventImport = `../source/events/${kebab(eventName(name))}.event.ts`;
    const subscriberImport = `../source/subscribers/${kebab(name)}.subscriber.ts`;
    return {
        path: `tests/${kebab(name)}.subscriber.test.ts`,
        content:
            runtime === "bun"
                ? `import {describe, expect, it} from "bun:test"
import {createEventHarness} from "${Raiton.identifier}/events/testing"
import {${identifier}} from "${eventImport}"
import {${subscriber}} from "${subscriberImport}"

describe("${subscriber}", () => {
  it("handles the event without a broker", async () => {
    const harness = createEventHarness({subscribers: [${subscriber}]})
    await harness.publish(${identifier}, {id: "1"})
    await harness.drain()
    expect(harness.handled("${eventName(name)}").length).toBe(1)
    await harness.stop()
  })
})
`
                : `import {describe, it} from "node:test"
import assert from "node:assert/strict"
import {createEventHarness} from "${Raiton.identifier}/events/testing"
import {${identifier}} from "${eventImport}"
import {${subscriber}} from "${subscriberImport}"

describe("${subscriber}", () => {
  it("handles the event without a broker", async () => {
    const harness = createEventHarness({subscribers: [${subscriber}]})
    await harness.publish(${identifier}, {id: "1"})
    await harness.drain()
    assert.equal(harness.handled("${eventName(name)}").length, 1)
    await harness.stop()
  })
})
`,
    };
}

export function artifactFiles(type: ArtifactType, name: string, runtime: TestRuntime = "bun"): ArtifactFile[] {
    switch (type) {
        case "controller":
            return [controllerFile(name)];
        case "service":
            return [serviceFile(name)];
        case "repository":
            return [repositoryFile(name)];
        case "dto":
            return [dtoFile(name)];
        case "mcp-tool":
            return [mcpToolFile(name)];
        case "event":
            return [eventFile(name), eventTestFile(name, runtime)];
        case "subscriber":
            return [eventFile(name), subscriberFile(name), subscriberTestFile(name, runtime)];
        case "plugin":
            return [pluginFile(name)];
        case "test":
            return [testFile(name, false, runtime)];
        case "resource":
            return [
                dtoFile(name),
                repositoryFile(name),
                serviceFile(name, true),
                controllerFile(name, true),
                testFile(name, true, runtime),
            ];
        case "command":
            return [commandFile(name)];
    }
}

export function assertArtifactType(value: string): ArtifactType {
    if (!ARTIFACT_TYPES.includes(value as ArtifactType)) {
        throw new Error(`Unknown generator "${value}". Expected ${ARTIFACT_TYPES.join(", ")}.`);
    }
    return value as ArtifactType;
}

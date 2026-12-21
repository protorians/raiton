import path from "node:path";
import fs from "node:fs";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print, silenceStdout } from "../bin/cli-output.ts";
import {
    CancelledError,
    canPrompt,
    confirmAction,
    promptConfirm,
    promptInput,
    promptSelect,
    withSpinner,
} from "../bin/cli-ui.ts";
import { loadProject } from "../bin/project-utils.ts";
import { EventBus } from "../core/events/bus.ts";
import { EventBusManager } from "../core/events/manager.ts";
import { getEventDefinition } from "../core/events/registry.ts";
import { createEventId } from "../contracts/event.ts";
import { MemoryEventTransport } from "../core/events/transports/memory.transport.ts";
import { generateAsyncApi } from "../manifest/asyncapi.ts";
import { checkEventContracts } from "../manifest/events-contract.ts";
import { readJsonFile } from "../bin/file-utils.ts";
import type { EventCatalogInterface, EventEnvelope, EventTransportInfoInterface } from "../types/events.ts";

interface CommonOptions {
    json?: boolean;
}

interface ListOptions extends CommonOptions {
    transport?: string;
}

interface PublishOptions extends CommonOptions {
    payload?: string;
    transport?: string;
    delay?: string;
    dryRun?: boolean;
    allowProduction?: boolean;
}

interface TailOptions extends CommonOptions {
    filter?: string;
    limit?: string;
}

interface DlqListOptions extends CommonOptions {
    subscriber?: string;
}

interface DlqRetryOptions extends CommonOptions {
    dryRun?: boolean;
}

interface DlqPurgeOptions extends CommonOptions {
    subscriber?: string;
    yes?: boolean;
}

interface CheckOptions extends CommonOptions {
    baseline?: string;
}

interface AsyncApiOptions extends CommonOptions {
    out?: string;
    title?: string;
    version?: string;
    force?: boolean;
    dryRun?: boolean;
}

function relative(workdir: string, filename?: string): string | undefined {
    return filename ? path.relative(workdir, filename).split(path.sep).join("/") : undefined;
}

function catalog(manager: EventBusManager, workdir: string): EventCatalogInterface {
    return {
        contracts: manager.getContractCatalog().map((contract) => ({
            ...contract,
            ...(contract.file ? { file: relative(workdir, contract.file)! } : {}),
        })),
        subscribers: manager.getSubscribers().map((subscriber) => ({
            ...subscriber,
            ...(subscriber.file ? { file: relative(workdir, subscriber.file)! } : {}),
        })),
        transports: manager.getTransports(),
    };
}

function requireContract(reference: string) {
    const match = reference.match(/^(.+)@(\d+)$/);
    const event = getEventDefinition(match?.[1] ?? reference, match ? Number(match[2]) : undefined);
    if (!event) {
        throw new CliError(`Unknown event contract: ${reference}`, {
            code: "EVENT_UNKNOWN",
            hint: "Run `raiton events list` to inspect the registered contracts.",
            exitCode: ExitCode.PREREQUISITE_MISSING,
        });
    }
    return event;
}

function parsePayload(value: string): unknown {
    try {
        return JSON.parse(value);
    } catch (error: any) {
        throw new CliError(`Invalid JSON payload: ${error?.message ?? error}`, {
            code: "INVALID_PAYLOAD",
            hint: "Pass a valid JSON document to --payload.",
            exitCode: ExitCode.USAGE,
        });
    }
}

function redactEnvelope(envelope: EventEnvelope): Record<string, unknown> {
    const { payload: _payload, ...rest } = envelope;
    return rest;
}

export default class EventsCommand extends RaitonCommand {
    public readonly name = "events";
    public readonly description = "Inspect, publish and operate the event-driven runtime";

    public register(): void {
        const command = this.cli.command("events").description(this.description);

        command
            .command("list")
            .description("List event contracts, subscribers and transports")
            .option("--transport <name>", "Only list a transport")
            .option("--json", "Emit a machine-readable catalogue on stdout")
            .action((options: ListOptions) => this.list(options).catch((error) => fail(error, options.json)));

        command
            .command("inspect [event]")
            .description("Describe one event contract and its subscribers")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((event: string | undefined, options: CommonOptions) =>
                this.inspect(event, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("graph")
            .description("Emit the producer/subscriber/transport graph")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: CommonOptions) => this.graph(options).catch((error) => fail(error, options.json)));

        command
            .command("publish <event>")
            .description("Validate and publish an event (development tool)")
            .option("--payload <json>", "JSON payload validated against the contract")
            .option("--transport <name>", "Publish on a specific transport")
            .option("--delay <ms>", "Publish after a delay when the transport supports it")
            .option("--dry-run", "Validate and print the envelope without publishing")
            .option("--allow-production", "Allow publishing when NODE_ENV=production")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((event: string, options: PublishOptions) =>
                this.publish(event, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("tail")
            .description("Show recent events observed by the current process")
            .option("--filter <pattern>", "Filter by event name or wildcard")
            .option("--limit <n>", "Maximum number of events", "20")
            .option("--json", "Emit one JSON document per event (NDJSON)")
            .action((options: TailOptions) => this.tail(options).catch((error) => fail(error, options.json)));

        const dlq = command.command("dlq").description("Operate the dead-letter queue");
        dlq.command("list")
            .description("List dead-letter messages")
            .option("--subscriber <name>", "Filter by subscriber")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: DlqListOptions) => this.dlqList(options).catch((error) => fail(error, options.json)));
        dlq.command("retry <id>")
            .description("Republish a dead-letter message with a new event id")
            .option("--dry-run", "Print the plan without publishing")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((id: string, options: DlqRetryOptions) =>
                this.dlqRetry(id, options).catch((error) => fail(error, options.json)),
            );
        dlq.command("purge")
            .description("Remove dead-letter messages")
            .option("--subscriber <name>", "Filter by subscriber")
            .option("--yes", "Confirm the purge")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: DlqPurgeOptions) => this.dlqPurge(options).catch((error) => fail(error, options.json)));

        command
            .command("check")
            .description("Detect breaking changes in event schemas")
            .option("--baseline <file>", "Baseline manifest file")
            .option("--json", "Emit a machine-readable result on stdout")
            .action((options: CheckOptions) => this.check(options).catch((error) => fail(error, options.json)));

        command
            .command("asyncapi")
            .description("Generate an AsyncAPI 3 document from the event catalogue")
            .option("--out <file>", "Write the document to a file")
            .option("--title <title>", "Document title", "Raiton events")
            .option("--version <version>", "Document version", "1.0.0")
            .option("--force", "Overwrite an existing output file")
            .option("--dry-run", "Print the output plan without writing")
            .option("--json", "Emit the document on stdout")
            .action((options: AsyncApiOptions) => this.asyncapi(options).catch((error) => fail(error, options.json)));
    }

    private async list(options: ListOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const manager = EventBusManager.current;
        const data = catalog(manager, this.workdir);
        if (options.transport) {
            data.transports = data.transports.filter((transport) => transport.name === options.transport);
            data.subscribers = data.subscribers.filter((subscriber) => subscriber.transport === options.transport);
        }
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, ...data };
        if (options.json) {
            print(payload, true);
            return;
        }
        print(
            `Events ${payload.schemaVersion} · ${data.contracts.length} contract(s) · ${data.subscribers.length} subscriber(s)`,
        );
        for (const contract of data.contracts) {
            print(
                `  ${contract.name}@${contract.version}${contract.description ? ` — ${contract.description}` : ""}${contract.file ? ` (${contract.file}:${contract.line ?? 0})` : ""}`,
            );
        }
        for (const subscriber of data.subscribers) {
            print(
                `  ↳ ${subscriber.name}: ${subscriber.events.join(", ")} · ${subscriber.transport}/${subscriber.queue}`,
            );
        }
    }

    private async inspect(reference: string | undefined, options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        if (!reference) {
            if (!canPrompt(options)) {
                throw new CliError("Missing event contract", {
                    code: "MISSING_ARGUMENT",
                    hint: "Pass an event reference, for example `raiton events inspect user.created@1`.",
                    exitCode: ExitCode.USAGE,
                });
            }
            const contracts = EventBusManager.current.getContractCatalog();
            if (!contracts.length) {
                throw new CliError("No event contract is registered", {
                    code: "EVENT_UNKNOWN",
                    hint: "Declare an event with defineEvent() and restart the CLI.",
                    exitCode: ExitCode.PREREQUISITE_MISSING,
                });
            }
            reference = await promptSelect({
                message: "Which event contract do you want to inspect?",
                choices: contracts.map((contract) => ({
                    name: `${contract.name}@${contract.version}`,
                    value: `${contract.name}@${contract.version}`,
                    description: contract.description,
                })),
                json: options.json,
            });
        }
        const event = requireContract(reference);
        const manager = EventBusManager.current;
        const entry = manager
            .getContractCatalog()
            .find((item) => item.name === event.name && item.version === event.version);
        const subscribers = manager
            .getSubscribers()
            .filter((subscriber) =>
                subscriber.events.some((item) => item === event.name || item === `${event.name}@${event.version}`),
            );
        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            contract: entry
                ? {
                      ...entry,
                      ...(entry.file ? { file: relative(this.workdir, entry.file) } : {}),
                  }
                : {
                      name: event.name,
                      version: event.version,
                      description: event.description,
                      payloadSchema: event.jsonSchema(),
                  },
            subscribers,
            producers: [],
        };
        if (options.json) {
            print(payload, true);
            return;
        }
        print(`${event.name}@${event.version}${event.description ? ` — ${event.description}` : ""}`);
        print(`Payload: ${JSON.stringify(event.jsonSchema())}`);
        print(`Subscribers: ${subscribers.map((item) => item.name).join(", ") || "none"}`);
    }

    private async graph(options: CommonOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const manager = EventBusManager.current;
        const data = catalog(manager, this.workdir);
        const nodes: Array<{ id: string; type: string }> = [];
        const edges: Array<{ from: string; to: string; type: string }> = [];
        for (const contract of data.contracts) {
            const id = `${contract.name}@${contract.version}`;
            nodes.push({ id, type: "event" });
            for (const subscriber of data.subscribers) {
                if (!subscriber.events.includes(contract.name) && !subscriber.events.includes(id)) continue;
                nodes.push({ id: subscriber.name, type: "subscriber" });
                nodes.push({ id: subscriber.transport, type: "transport" });
                edges.push({ from: id, to: subscriber.name, type: "consumed-by" });
                edges.push({ from: subscriber.name, to: subscriber.transport, type: "uses" });
            }
        }
        const dedupe = (items: Array<{ id: string; type: string }>) => [
            ...new Map(items.map((item) => [`${item.type}:${item.id}`, item])).values(),
        ];
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, nodes: dedupe(nodes), edges };
        if (options.json) {
            print(payload, true);
            return;
        }
        for (const edge of edges) print(`${edge.from} --${edge.type}--> ${edge.to}`);
    }

    private async publish(reference: string, options: PublishOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const event = requireContract(reference);

        let payloadInput = options.payload;
        if (payloadInput === undefined) {
            if (!canPrompt(options)) {
                throw new CliError("Missing --payload", {
                    code: "MISSING_OPTION",
                    hint: "Pass a JSON payload with --payload.",
                    exitCode: ExitCode.USAGE,
                });
            }
            payloadInput = await promptInput({
                message: `JSON payload for ${event.name}@${event.version}`,
                default: "{}",
                validate: (value) => {
                    try {
                        JSON.parse(value);
                        return true;
                    } catch (error: any) {
                        return `Invalid JSON: ${error.message}`;
                    }
                },
                json: options.json,
            });
        }

        const payload = parsePayload(payloadInput);
        const validation = await event.validate(payload);
        if (!validation.success) {
            throw new CliError(`Payload does not match ${event.name}@${event.version}`, {
                code: "EVENT_PAYLOAD_INVALID",
                details: validation.issues,
                hint: "Fix the reported fields and retry.",
                exitCode: ExitCode.DIAGNOSTIC_FAILED,
            });
        }

        if (options.dryRun) {
            const envelope = event.create(validation.value as any, {
                producer: EventBusManager.current.config.serviceName,
            });
            const result = {
                schemaVersion: CLI_JSON_SCHEMA_VERSION,
                status: "dry-run",
                envelope,
            };
            if (options.json) print(result, true);
            else print(JSON.stringify(result.envelope, null, 2));
            return;
        }

        if (process.env.NODE_ENV === "production" && !options.allowProduction) {
            throw new CliError("Event publication is disabled in production", {
                code: "EVENT_PUBLISH_DISABLED",
                hint: "Pass --allow-production or publish from the application.",
                exitCode: ExitCode.USAGE,
            });
        }

        const manager = EventBusManager.current;
        const bus = EventBus.current;
        const delay = options.delay !== undefined ? Number(options.delay) : undefined;
        if (delay !== undefined && (!Number.isFinite(delay) || delay < 0)) {
            throw new CliError("--delay expects a non-negative number of milliseconds", {
                code: "INVALID_OPTION",
                exitCode: ExitCode.USAGE,
            });
        }

        const publishNow = async () => {
            await manager.start();
            const receipt =
                delay !== undefined
                    ? await bus.publishLater(event, validation.value as any, delay, {
                          ...(options.transport ? { transport: options.transport } : {}),
                      })
                    : await bus.publish(event, validation.value as any, {
                          ...(options.transport ? { transport: options.transport } : {}),
                      });
            await manager.drain();
            return receipt;
        };
        try {
            const receipt = await withSpinner(
                `Publishing ${event.name}@${event.version}...`,
                () => (options.json ? silenceStdout(publishNow) : publishNow()),
                { json: options.json, successText: `Published ${event.name}@${event.version}.` },
            );
            const result = { schemaVersion: CLI_JSON_SCHEMA_VERSION, status: "published", receipt };
            if (options.json) print(result, true);
            else print(`Published ${event.name}@${event.version} via ${receipt.transport} (${receipt.id}).`);
        } finally {
            await manager.stop().catch(() => undefined);
        }
    }

    private async tail(options: TailOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const manager = EventBusManager.current;
        const memory = manager.getTransport("memory");
        const limit = Math.max(1, Number(options.limit ?? 20));
        const events = memory instanceof MemoryEventTransport ? memory.recent(limit) : [];
        let pattern: RegExp | undefined;
        if (options.filter) {
            try {
                const source = options.filter.includes("*")
                    ? `^${options.filter.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`
                    : `^${options.filter.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
                pattern = new RegExp(source);
            } catch {
                throw new CliError("Invalid --filter pattern", { code: "INVALID_OPTION", exitCode: ExitCode.USAGE });
            }
        }
        const selected = events.filter((event) => !pattern || pattern.test(event.name));
        if (options.json) {
            for (const event of selected) {
                process.stdout.write(
                    JSON.stringify({ schemaVersion: CLI_JSON_SCHEMA_VERSION, ...redactEnvelope(event) }) + "\n",
                );
            }
            return;
        }
        for (const event of selected) {
            print(`${event.occurredAt} ${event.name}@${event.version} id=${event.id} producer=${event.producer}`);
        }
        if (!selected.length) print("No event observed by this process.");
    }

    private async dlqList(options: DlqListOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const messages = EventBusManager.current.deadLetters.list(options.subscriber).map((record) => ({
            id: record.id,
            event: record.original.name,
            eventId: record.original.id,
            subscriber: record.subscriber,
            attempts: record.attempts,
            failedAt: record.failedAt,
            error: record.error.message,
        }));
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, messages };
        if (options.json) print(payload, true);
        else {
            print(`${messages.length} dead-letter message(s).`);
            for (const message of messages)
                print(
                    `  ${message.id} ${message.event} → ${message.subscriber} (${message.attempts} attempt(s)): ${message.error}`,
                );
        }
    }

    private async dlqRetry(id: string, options: DlqRetryOptions): Promise<void> {
        await loadProject(this.workdir, options.json);
        const manager = EventBusManager.current;
        const record = manager.deadLetters.get(id);
        if (!record) {
            throw new CliError(`Dead-letter message "${id}" was not found`, {
                code: "EVENT_DLQ_NOT_FOUND",
                hint: "Run `raiton events dlq list`.",
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }
        const envelope: EventEnvelope = {
            ...record.original,
            id: createEventId(),
            occurredAt: new Date().toISOString(),
        };
        if (options.dryRun) {
            const payload = {
                schemaVersion: CLI_JSON_SCHEMA_VERSION,
                status: "dry-run",
                envelope: redactEnvelope(envelope),
                replayOf: id,
            };
            if (options.json) print(payload, true);
            else print(JSON.stringify(payload, null, 2));
            return;
        }
        const replay = async () => {
            await manager.start();
            const receipt = await EventBus.current.publishEnvelope(envelope);
            await manager.drain();
            manager.deadLetters.remove(id);
            return receipt;
        };
        try {
            const receipt = await withSpinner(
                `Replaying ${record.original.name}@${record.original.version}...`,
                () => (options.json ? silenceStdout(replay) : replay()),
                { json: options.json, successText: "Dead-letter message replayed." },
            );
            const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, status: "replayed", receipt, replayOf: id };
            if (options.json) print(payload, true);
            else print(`Replayed ${envelope.name}@${envelope.version} as ${receipt.id}.`);
        } finally {
            await manager.stop().catch(() => undefined);
        }
    }

    private async dlqPurge(options: DlqPurgeOptions): Promise<void> {
        const confirmed = await confirmAction({
            action: "purge the dead-letter queue",
            message: options.subscriber
                ? `Remove every dead-letter message for subscriber ${options.subscriber}?`
                : "Remove every dead-letter message?",
            yes: options.yes,
            json: options.json,
        });
        if (!confirmed) throw new CancelledError();
        await loadProject(this.workdir, options.json);
        const removed = EventBusManager.current.deadLetters.purge(options.subscriber);
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, status: "purged", removed };
        if (options.json) print(payload, true);
        else print(`Purged ${removed} dead-letter message(s).`);
    }

    private async check(options: CheckOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        let baselineValue = options.baseline;
        if (!baselineValue) {
            if (!canPrompt(options)) {
                throw new CliError("Missing --baseline", {
                    code: "MISSING_OPTION",
                    hint: "Provide a previous manifest as the baseline.",
                    exitCode: ExitCode.USAGE,
                });
            }
            baselineValue = await promptInput({
                message: "Baseline manifest file",
                default: ".raiton/manifest.json",
                validate: (value) => value.trim().length > 0 || "A baseline file is required.",
                json: options.json,
            });
        }
        const baselineFile = path.resolve(this.workdir, baselineValue);
        let baseline: any;
        try {
            baseline = readJsonFile(baselineFile);
        } catch (error: any) {
            throw new CliError(error?.message ?? String(error), {
                code: "INVALID_BASELINE",
                hint: "Use a Raiton manifest containing an events section.",
                location: baselineFile,
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }
        const result = checkEventContracts(manifest, baseline);
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, ...result };
        if (options.json) print(payload, true);
        else {
            print(
                result.status === "breaking"
                    ? `Breaking event schema change(s) detected (${result.checked} contract(s) checked):`
                    : `Event contracts compatible (${result.checked} contract(s) checked).`,
            );
            for (const change of result.changes) {
                print(`  [${change.kind}] ${change.event}${change.path ? ` · ${change.path}` : ""}: ${change.message}`);
            }
        }
        if (result.status === "breaking") process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }

    private async asyncapi(options: AsyncApiOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const document = generateAsyncApi(manifest, {
            title: options.title,
            version: options.version,
        });
        if (options.out) {
            const filename = path.resolve(this.workdir, options.out);
            const conflicts = fs.existsSync(filename) ? [relative(this.workdir, filename)!] : [];
            let force = options.force === true;
            if (conflicts.length && !force && !options.dryRun && canPrompt(options)) {
                const overwrite = await promptConfirm({
                    message: `Overwrite existing AsyncAPI document ${conflicts[0]}?`,
                    default: false,
                    json: options.json,
                });
                if (!overwrite) {
                    print("AsyncAPI export cancelled; no file was written.");
                    return;
                }
                force = true;
            }
            if (conflicts.length && !force && !options.dryRun) {
                throw new CliError(`Refusing to overwrite existing file: ${conflicts[0]}`, {
                    code: "FILE_CONFLICT",
                    hint: "Pass --force to overwrite the AsyncAPI document.",
                    location: filename,
                    exitCode: ExitCode.FILE_CONFLICT,
                });
            }
            if (options.dryRun) {
                const payload = {
                    schemaVersion: CLI_JSON_SCHEMA_VERSION,
                    status: "planned",
                    file: relative(this.workdir, filename),
                    conflicts,
                };
                if (options.json) print(payload, true);
                else print(`Would write AsyncAPI document to ${payload.file}`);
                return;
            }
            fs.mkdirSync(path.dirname(filename), { recursive: true });
            fs.writeFileSync(filename, JSON.stringify(document, null, 2) + "\n", "utf-8");
            if (options.json) {
                print(
                    {
                        schemaVersion: CLI_JSON_SCHEMA_VERSION,
                        status: "exported",
                        file: relative(this.workdir, filename),
                        channels: Object.keys(document.channels).length,
                    },
                    true,
                );
            } else {
                print(
                    `AsyncAPI document written to ${relative(this.workdir, filename)} (${Object.keys(document.channels).length} channel(s)).`,
                );
            }
            return;
        }
        print(document, options.json || true);
    }
}

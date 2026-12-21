import type { ProjectManifest } from "./schema.ts";

function channelKey(name: string, version: number): string {
    return `${name}.v${version}`;
}

function protocolFor(type: string): string {
    if (type === "redis" || type === "redis-streams") return "redis";
    if (type === "rabbitmq" || type === "rabbit") return "amqp";
    return "in-process";
}

function headersSchema() {
    return {
        type: "object",
        properties: {
            "correlation-id": { type: "string" },
            "causation-id": { type: "string" },
            traceparent: { type: "string" },
            "tenant-id": { type: "string" },
            "content-type": { type: "string", const: "application/json" },
            "x-raiton-producer": { type: "string" },
            "x-raiton-schema": { type: "string" },
        },
    };
}

/**
 * Generate an AsyncAPI 3.0 document from the manifest events section.
 */
export function generateAsyncApi(
    manifest: ProjectManifest,
    options: {
        title?: string;
        version?: string;
        description?: string;
    } = {},
): Record<string, any> {
    const events = manifest.events ?? { contracts: [], subscribers: [], transports: [] };
    const messages: Record<string, any> = {};
    const channels: Record<string, any> = {};
    const operations: Record<string, any> = {};

    for (const contract of events.contracts) {
        const key = channelKey(contract.name, contract.version);
        messages[key] = {
            name: key,
            title: contract.description || `${contract.name} v${contract.version}`,
            ...(contract.description ? { summary: contract.description } : {}),
            contentType: "application/json",
            headers: headersSchema(),
            payload: contract.payloadSchema ?? { type: "object" },
        };
        channels[key] = {
            address: contract.name,
            title: contract.description || contract.name,
            messages: { [key]: { $ref: `#/components/messages/${key}` } },
        };
    }

    for (const subscriber of events.subscribers) {
        for (const reference of subscriber.events) {
            const match = reference.match(/^(.+)@(\d+)$/);
            const name = match?.[1] ?? reference;
            const version = match ? Number(match[2]) : 1;
            const key = channelKey(name, version);
            if (!channels[key]) {
                channels[key] = {
                    address: name,
                    messages: { [key]: { $ref: `#/components/messages/${key}` } },
                };
            }
            if (!messages[key]) {
                messages[key] = {
                    name: key,
                    contentType: "application/json",
                    payload: { type: "object" },
                };
            }
            const operationId = `${subscriber.name}.${name}.receive`;
            operations[operationId] = {
                action: "receive",
                channel: { $ref: `#/channels/${key}` },
                messages: [{ $ref: `#/channels/${key}/messages/${key}` }],
                ...(subscriber.group ? { bindings: {} } : {}),
                traits: [
                    {
                        "x-raiton-subscriber": subscriber.name,
                        "x-raiton-transport": subscriber.transport,
                        "x-raiton-queue": subscriber.queue,
                    },
                ],
            };
        }
    }

    const servers: Record<string, any> = {};
    for (const transport of events.transports) {
        servers[transport.name] = {
            host: "localhost",
            protocol: protocolFor(transport.type),
            description: `${transport.type} transport`,
            "x-raiton-transport": transport.type,
            "x-raiton-capabilities": transport.capabilities,
        };
    }
    if (!Object.keys(servers).length) {
        servers.memory = { host: "localhost", protocol: "in-process" };
    }

    return {
        asyncapi: "3.0.0",
        info: {
            title: options.title ?? "Raiton events",
            version: options.version ?? "1.0.0",
            ...(options.description ? { description: options.description } : {}),
        },
        defaultContentType: "application/json",
        servers,
        channels,
        operations,
        components: { messages },
    };
}

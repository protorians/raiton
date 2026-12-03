import type {
    AiChatRequest,
    AiChatResponse,
    AiEmbeddingResponse,
    AiProvider,
    AiStreamChunk,
} from "../../types/ai.ts";

/** Deterministic provider that replays a queue of responses. */
export class ScriptedAiProvider implements AiProvider {
    public readonly name: string;
    protected readonly responses: AiChatResponse[];

    constructor(responses: AiChatResponse[] = [], name = "scripted") {
        this.name = name;
        this.responses = [...responses];
    }

    push(response: AiChatResponse): this {
        this.responses.push(response);
        return this;
    }

    async chat(request: AiChatRequest): Promise<AiChatResponse> {
        const next = this.responses.shift();
        if (next) return next;
        const lastUser = [...request.messages].reverse().find(message => message.role === "user");
        return {
            model: request.model ?? "scripted",
            message: {role: "assistant", content: lastUser?.content ?? ""},
            finishReason: "stop",
        };
    }

    async embed(request: {model?: string; input: string | string[]}): Promise<AiEmbeddingResponse> {
        const inputs = Array.isArray(request.input) ? request.input : [request.input];
        return {
            model: request.model ?? "scripted",
            embeddings: inputs.map(input => Array.from(input).map(character => character.charCodeAt(0) / 255)),
        };
    }

    async *stream(request: AiChatRequest): AsyncIterable<AiStreamChunk> {
        const response = await this.chat(request);
        yield {model: response.model, delta: response.message.content, done: true};
    }
}

export function createScriptedProvider(responses: AiChatResponse[] = []): ScriptedAiProvider {
    return new ScriptedAiProvider(responses);
}

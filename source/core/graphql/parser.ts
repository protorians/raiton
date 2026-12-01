import type {
    GraphQLDocumentNode,
    GraphQLFragmentNode,
    GraphQLOperationNode,
    GraphQLSelectionNode,
} from "../../types/graphql.ts";
import {GraphQLError, GRAPHQL_ERROR_CODES} from "./errors.ts";

interface Token {
    kind: "name" | "punctuation" | "string" | "number" | "eof";
    value: string;
}

const PUNCTUATION = new Set(["!", "$", "(", ")", "{", "}", "[", "]", ":", "=", "@", "|", "&", "."]);

class Lexer {
    private index = 0;
    private tokens: Token[] = [];

    constructor(private readonly source: string) {}

    scan(): Token[] {
        while (this.index < this.source.length) {
            const char = this.source[this.index];
            if (/\s|,/.test(char)) {
                this.index += 1;
                continue;
            }
            if (char === "#") {
                while (this.index < this.source.length && this.source[this.index] !== "\n") this.index += 1;
                continue;
            }
            if (char === "." && this.source.startsWith("...", this.index)) {
                this.tokens.push({kind: "punctuation", value: "..."});
                this.index += 3;
                continue;
            }
            if (PUNCTUATION.has(char)) {
                this.tokens.push({kind: "punctuation", value: char});
                this.index += 1;
                continue;
            }
            if (char === '"') {
                this.tokens.push({kind: "string", value: this.readString()});
                continue;
            }
            if (/[0-9-]/.test(char)) {
                this.tokens.push({kind: "number", value: this.readWhile(/[0-9.eE+-]/)});
                continue;
            }
            if (/[A-Za-z_]/.test(char)) {
                this.tokens.push({kind: "name", value: this.readWhile(/[A-Za-z0-9_]/)});
                continue;
            }
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.GRAPHQL_PARSE_ERROR,
                `Unexpected character "${char}" at position ${this.index}`,
                400,
            );
        }
        this.tokens.push({kind: "eof", value: ""});
        return this.tokens;
    }

    private readWhile(pattern: RegExp): string {
        const start = this.index;
        while (this.index < this.source.length && pattern.test(this.source[this.index])) this.index += 1;
        return this.source.slice(start, this.index);
    }

    private readString(): string {
        this.index += 1;
        let value = "";
        while (this.index < this.source.length) {
            const char = this.source[this.index];
            if (char === '"') {
                this.index += 1;
                return value;
            }
            if (char === "\\") {
                this.index += 1;
                const escaped = this.source[this.index];
                value += escaped === "n" ? "\n" : escaped === "t" ? "\t" : escaped ?? "";
                this.index += 1;
                continue;
            }
            value += char;
            this.index += 1;
        }
        throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_PARSE_ERROR, "Unterminated string literal", 400);
    }
}

class Parser {
    private index = 0;
    private readonly tokens: Token[];
    private readonly fragments: Record<string, GraphQLFragmentNode> = {};

    constructor(source: string) {
        this.tokens = new Lexer(source).scan();
    }

    parseDocument(): GraphQLDocumentNode {
        const operations: GraphQLOperationNode[] = [];
        while (!this.eof()) {
            if (this.peekName("fragment")) {
                const fragment = this.parseFragment();
                this.fragments[fragment.name] = fragment;
                continue;
            }
            operations.push(this.parseOperation());
        }
        if (!operations.length) {
            throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_PARSE_ERROR, "No operation found in document", 400);
        }
        return {operations, fragments: this.fragments};
    }

    private parseOperation(): GraphQLOperationNode {
        let type: GraphQLOperationNode["type"] = "query";
        if (this.peekValue("query") || this.peekValue("mutation") || this.peekValue("subscription")) {
            type = this.next().value as GraphQLOperationNode["type"];
        }
        let name: string | undefined;
        if (this.current().kind === "name") name = this.next().value;
        if (this.peekValue("(")) this.skipBalanced("(", ")");
        this.skipDirectives();
        const selections = this.parseSelectionSet();
        return {type, name, selections};
    }

    private parseFragment(): GraphQLFragmentNode {
        this.next(); // fragment
        const name = this.expect("name").value;
        this.expectValue("on");
        const typeCondition = this.expect("name").value;
        this.skipDirectives();
        return {name, typeCondition, selections: this.parseSelectionSet()};
    }

    private parseSelectionSet(): GraphQLSelectionNode[] {
        this.expectValue("{");
        const selections: GraphQLSelectionNode[] = [];
        while (!this.peekValue("}")) {
            if (this.eof()) {
                throw new GraphQLError(GRAPHQL_ERROR_CODES.GRAPHQL_PARSE_ERROR, "Unterminated selection set", 400);
            }
            if (this.peekValue("...")) {
                this.next();
                if (this.peekValue("on")) {
                    this.next();
                    const typeCondition = this.expect("name").value;
                    this.skipDirectives();
                    selections.push({
                        kind: "inline-fragment",
                        typeCondition,
                        selections: this.parseSelectionSet(),
                    });
                } else if (this.current().kind === "name") {
                    const fragmentName = this.next().value;
                    this.skipDirectives();
                    selections.push({kind: "fragment", fragmentName});
                } else {
                    selections.push({
                        kind: "inline-fragment",
                        selections: this.parseSelectionSet(),
                    });
                }
                continue;
            }
            selections.push(this.parseField());
        }
        this.expectValue("}");
        return selections;
    }

    private parseField(): GraphQLSelectionNode {
        const first = this.expect("name").value;
        let alias: string | undefined;
        let name = first;
        if (this.peekValue(":")) {
            this.next();
            alias = first;
            name = this.expect("name").value;
        }
        const args = this.peekValue("(") ? this.parseArguments() : undefined;
        const directives = this.skipDirectives();
        const selections = this.peekValue("{") ? this.parseSelectionSet() : undefined;
        return {
            kind: "field",
            name,
            ...(alias ? {alias} : {}),
            ...(args ? {arguments: args} : {}),
            ...(directives ? {directives} : {}),
            ...(selections ? {selections} : {}),
        };
    }

    private parseArguments(): Record<string, any> {
        this.expectValue("(");
        const args: Record<string, any> = {};
        while (!this.peekValue(")")) {
            const name = this.expect("name").value;
            this.expectValue(":");
            args[name] = this.parseValue();
        }
        this.expectValue(")");
        return args;
    }

    private parseValue(): any {
        const token = this.current();
        if (token.kind === "string") {
            this.next();
            return token.value;
        }
        if (token.kind === "number") {
            this.next();
            return Number(token.value);
        }
        if (token.kind === "punctuation" && token.value === "$") {
            this.next();
            return {__variable: this.expect("name").value};
        }
        if (token.kind === "punctuation" && token.value === "[") {
            this.next();
            const values: any[] = [];
            while (!this.peekValue("]")) values.push(this.parseValue());
            this.expectValue("]");
            return values;
        }
        if (token.kind === "punctuation" && token.value === "{") {
            this.next();
            const value: Record<string, any> = {};
            while (!this.peekValue("}")) {
                const key = this.expect("name").value;
                this.expectValue(":");
                value[key] = this.parseValue();
            }
            this.expectValue("}");
            return value;
        }
        if (token.kind === "name") {
            this.next();
            if (token.value === "true") return true;
            if (token.value === "false") return false;
            if (token.value === "null") return null;
            return {__enum: token.value};
        }
        throw new GraphQLError(
            GRAPHQL_ERROR_CODES.GRAPHQL_PARSE_ERROR,
            `Unexpected token "${token.value}"`,
            400,
        );
    }

    private skipDirectives(): Record<string, any> | undefined {
        const directives: Record<string, any> = {};
        let seen = false;
        while (this.peekValue("@")) {
            seen = true;
            this.next();
            const name = this.expect("name").value;
            directives[name] = this.peekValue("(") ? this.parseArguments() : {};
        }
        return seen ? directives : undefined;
    }

    /** Skip a balanced token group, used for variable definitions. */
    private skipBalanced(open: string, close: string): void {
        this.expectValue(open);
        let depth = 1;
        while (depth > 0 && !this.eof()) {
            const token = this.next();
            if (token.value === open) depth += 1;
            else if (token.value === close) depth -= 1;
        }
    }

    private current(): Token {
        return this.tokens[this.index];
    }

    private next(): Token {
        return this.tokens[this.index++];
    }

    private peekValue(value: string): boolean {
        return this.current().value === value;
    }

    private peekName(value: string): boolean {
        return this.current().kind === "name" && this.current().value === value;
    }

    private expectValue(value: string): void {
        if (!this.peekValue(value)) {
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.GRAPHQL_PARSE_ERROR,
                `Expected "${value}" but found "${this.current().value || "EOF"}"`,
                400,
            );
        }
        this.next();
    }

    private expect(kind: Token["kind"]): Token {
        const token = this.current();
        if (token.kind !== kind) {
            throw new GraphQLError(
                GRAPHQL_ERROR_CODES.GRAPHQL_PARSE_ERROR,
                `Expected ${kind} but found "${token.value || "EOF"}"`,
                400,
            );
        }
        return this.next();
    }

    private eof(): boolean {
        return this.current().kind === "eof";
    }
}

export function parseGraphQL(source: string): GraphQLDocumentNode {
    return new Parser(source).parseDocument();
}

/** Resolve variable and enum wrappers against the request variables. */
export function resolveValue(value: any, variables: Record<string, any>): any {
    if (value && typeof value === "object") {
        if ("__variable" in value) return variables[value.__variable];
        if ("__enum" in value) return value.__enum;
        if (Array.isArray(value)) return value.map(item => resolveValue(item, variables));
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveValue(item, variables)]));
    }
    return value;
}

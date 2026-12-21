/**
 * Multi-runtime diff helper (spec 012 FR-051).
 *
 * Uses `Bun.diff.lines` when available (Bun >= 1.5) and falls back to an
 * equivalent Myers line diff on Node.js/Deno. Both paths return the same
 * normalized structured shape so callers never branch on the runtime.
 */

export interface DiffLine {
    value: string;
    added: boolean;
    removed: boolean;
    count: number;
}

export interface DiffHunk {
    oldStart: number;
    oldLines: number;
    newStart: number;
    newLines: number;
    lines: string[];
}

export interface DiffOptions {
    context?: number;
    fromFile?: string;
    toFile?: string;
    /** Include `---`/`+++` headers in unified output. @default true */
    headers?: boolean;
    /** Normalize CRLF/CR line endings to LF before diffing. @default true */
    normalizeLineEndings?: boolean;
}

export interface StructuredDiff {
    equal: boolean;
    lines: DiffLine[];
    hunks: DiffHunk[];
    patch: string;
}

interface Token {
    value: string;
    added: boolean;
    removed: boolean;
}

function normalize(text: string, normalizeLineEndings = true): string {
    if (!normalizeLineEndings) return String(text ?? "");
    return String(text ?? "")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n");
}

function tokenize(text: string): string[] {
    if (!text) return [];
    const tokens = text.match(/[^\n]*\n|[^\n]+$/g);
    return tokens ?? [];
}

function fallbackLines(left: string, right: string): Token[] {
    const a = tokenize(left);
    const b = tokenize(right);
    const n = a.length;
    const m = b.length;

    // Myers O((N+M)D) shortest edit script.
    const max = n + m;
    const offset = max;
    const v = new Int32Array(2 * max + 1);
    const trace: Int32Array[] = [];

    for (let d = 0; d <= max; d++) {
        trace.push(v.slice());
        for (let k = -d; k <= d; k += 2) {
            let x: number;
            if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
                x = v[offset + k + 1];
            } else {
                x = v[offset + k - 1] + 1;
            }
            let y = x - k;
            while (x < n && y < m && a[x] === b[y]) {
                x += 1;
                y += 1;
            }
            v[offset + k] = x;
            if (x >= n && y >= m) {
                return backtrack(trace, a, b, d, offset);
            }
        }
    }
    return [];
}

function backtrack(trace: Int32Array[], a: string[], b: string[], d: number, offset: number): Token[] {
    const reversed: Token[] = [];
    let x = a.length;
    let y = b.length;
    for (let depth = d; depth >= 0; depth--) {
        const v = trace[depth];
        const k = x - y;
        let prevK: number;
        if (k === -depth || (k !== depth && v[offset + k - 1] < v[offset + k + 1])) {
            prevK = k + 1;
        } else {
            prevK = k - 1;
        }
        const prevX = v[offset + prevK];
        const prevY = prevX - prevK;
        while (x > prevX && y > prevY) {
            reversed.push({ value: a[x - 1], added: false, removed: false });
            x -= 1;
            y -= 1;
        }
        if (depth === 0) break;
        if (x === prevX) {
            reversed.push({ value: b[y - 1], added: true, removed: false });
            y -= 1;
        } else {
            reversed.push({ value: a[x - 1], added: false, removed: true });
            x -= 1;
        }
    }
    return reversed.reverse();
}

function coalesce(tokens: Token[]): DiffLine[] {
    const output: DiffLine[] = [];
    for (const token of tokens) {
        const previous = output[output.length - 1];
        if (previous && previous.added === token.added && previous.removed === token.removed) {
            previous.count += 1;
            previous.value += token.value;
        } else {
            output.push({
                value: token.value,
                added: token.added,
                removed: token.removed,
                count: 1,
            });
        }
    }
    return output;
}

function toTokens(lines: DiffLine[]): Token[] {
    return lines.map((line) => ({ value: line.value, added: line.added, removed: line.removed }));
}

function resolveLines(left: string, right: string, normalizeLineEndings: boolean): DiffLine[] {
    const a = normalize(left, normalizeLineEndings);
    const b = normalize(right, normalizeLineEndings);
    if (a === b) {
        return coalesce(tokenize(a).map((value) => ({ value, added: false, removed: false })));
    }

    const BunObject = (globalThis as any).Bun;
    const native = BunObject?.diff?.lines;
    if (typeof native === "function") {
        try {
            const lines = native(a, b);
            if (Array.isArray(lines)) {
                return lines.map((line: any) => ({
                    value: String(line.value ?? ""),
                    added: line.added === true,
                    removed: line.removed === true,
                    count: Number(line.count ?? 1),
                }));
            }
        } catch {
            // Fall through to the portable implementation.
        }
    }

    return coalesce(fallbackLines(a, b));
}

function expandLines(lines: DiffLine[]): Token[] {
    return toTokens(lines).flatMap((token) => {
        const values = tokenize(token.value);
        if (!values.length) return [];
        return values.map((value) => ({ value, added: token.added, removed: token.removed }));
    });
}

function buildHunks(tokens: Token[], context: number): DiffHunk[] {
    const changes = tokens
        .map((token, index) => ({ token, index }))
        .filter((entry) => entry.token.added || entry.token.removed);
    if (!changes.length) return [];

    const ranges: Array<{ start: number; end: number }> = [];
    for (const change of changes) {
        const start = Math.max(0, change.index - context);
        const end = Math.min(tokens.length, change.index + context + 1);
        const last = ranges[ranges.length - 1];
        if (last && start <= last.end) last.end = Math.max(last.end, end);
        else ranges.push({ start, end });
    }

    const hunks: DiffHunk[] = [];
    for (const range of ranges) {
        let oldLine = 0;
        let newLine = 0;
        for (let index = 0; index < range.start; index++) {
            if (!tokens[index].added) oldLine += 1;
            if (!tokens[index].removed) newLine += 1;
        }
        const oldStart = oldLine + 1;
        const newStart = newLine + 1;
        let oldCount = 0;
        let newCount = 0;
        const lines: string[] = [];
        for (let index = range.start; index < range.end; index++) {
            const token = tokens[index];
            const prefix = token.added ? "+" : token.removed ? "-" : " ";
            if (!token.added) oldCount += 1;
            if (!token.removed) newCount += 1;
            const raw = token.value;
            const body = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
            const suffix = raw.endsWith("\n") ? "\n" : "\n\\ No newline at end of file\n";
            lines.push(`${prefix}${body}${suffix}`);
        }
        hunks.push({
            oldStart,
            oldLines: oldCount,
            newStart,
            newLines: newCount,
            lines,
        });
    }
    return hunks;
}

function renderPatch(hunks: DiffHunk[], options: DiffOptions): string {
    if (!hunks.length) return "";
    const output: string[] = [];
    if (options.headers !== false) {
        output.push(`--- ${options.fromFile ?? "a"}\n`);
        output.push(`+++ ${options.toFile ?? "b"}\n`);
    }
    for (const hunk of hunks) {
        output.push(`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@\n`);
        output.push(...hunk.lines);
    }
    return output.join("");
}

export function diffLines(before: string, after: string, options: DiffOptions = {}): DiffLine[] {
    return resolveLines(before, after, options.normalizeLineEndings !== false);
}

export function diffHunks(before: string, after: string, options: DiffOptions = {}): DiffHunk[] {
    const lines = resolveLines(before, after, options.normalizeLineEndings !== false);
    const tokens = expandLines(lines);
    return buildHunks(tokens, Math.max(0, Math.trunc(options.context ?? 3)));
}

export function diffStructured(before: string, after: string, options: DiffOptions = {}): StructuredDiff {
    const lines = resolveLines(before, after, options.normalizeLineEndings !== false);
    const tokens = expandLines(lines);
    const hunks = buildHunks(tokens, Math.max(0, Math.trunc(options.context ?? 3)));
    return {
        equal: hunks.length === 0,
        lines,
        hunks,
        patch: renderPatch(hunks, options),
    };
}

/** Unified diff text. Returns an empty string when both inputs are equal. */
export function diffText(before: string, after: string, options: DiffOptions = {}): string {
    return diffStructured(before, after, options).patch;
}

export const createPatch = diffText;

export function diffJson(before: unknown, after: unknown, options: DiffOptions = {}): string {
    const left = typeof before === "string" ? before : JSON.stringify(before, null, 2);
    const right = typeof after === "string" ? after : JSON.stringify(after, null, 2);
    return diffText(left, right, options);
}

/** Parse a unified diff patch into hunks (portable helper for diagnostics). */
export function parsePatch(
    patch: string,
): Array<{ oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }> {
    const hunks: Array<{ oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }> =
        [];
    for (const line of String(patch ?? "").split(/\r?\n/)) {
        const match = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
        if (match) {
            hunks.push({
                oldStart: Number(match[1]),
                oldLines: Number(match[2] ?? 1),
                newStart: Number(match[3]),
                newLines: Number(match[4] ?? 1),
                lines: [],
            });
        } else if (hunks.length && (line.startsWith(" ") || line.startsWith("+") || line.startsWith("-"))) {
            hunks[hunks.length - 1].lines.push(line.slice(1));
        }
    }
    return hunks;
}

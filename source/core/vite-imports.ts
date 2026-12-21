/**
 * Vite-style import suffix detection (spec 012 FR-057).
 *
 * Bun 1.5 understands the Vite import forms (`?inline`, `?init`, `?worker`,
 * CSS modules and `import source` WASM) when building or running with Bun.
 * The esbuild backend and older runtimes do not: Raiton detects those imports
 * up-front and emits an actionable diagnostic instead of a cryptic resolver
 * error. Detection is pure string scanning and never imports the target.
 */

import fs from "node:fs";

export type ViteImportKind = "inline" | "init" | "worker" | "css-module" | "wasm-source";

export interface ViteImportFinding {
    file: string;
    kind: ViteImportKind;
    specifier: string;
    line: number;
}

export interface ViteImportDiagnostic {
    code: string;
    severity: "info" | "warning" | "error";
    message: string;
    action?: string;
    file?: string;
    line?: number;
    details?: ViteImportFinding[];
}

export const VITE_IMPORT_KINDS: ViteImportKind[] = ["inline", "init", "worker", "css-module", "wasm-source"];

const SCRIPT_EXTENSIONS = /\.(?:[cm]?[jt]sx?|vue|svelte)$/i;

function isScriptFile(filename: string): boolean {
    return SCRIPT_EXTENSIONS.test(filename);
}

function classifySpecifier(specifier: string): ViteImportKind | undefined {
    const queryIndex = specifier.indexOf("?");
    const query = queryIndex >= 0 ? specifier.slice(queryIndex + 1) : "";
    const pathname = queryIndex >= 0 ? specifier.slice(0, queryIndex) : specifier;
    const params = new Set(
        query
            .split("&")
            .map((part) => part.split("=")[0].trim().toLowerCase())
            .filter(Boolean),
    );
    if (params.has("inline")) return "inline";
    if (params.has("init")) return "init";
    if (params.has("worker") || params.has("sharedworker") || params.has("worker_file")) return "worker";
    if (/\.module\.(?:css|scss|sass|less|styl|stylus)$/i.test(pathname)) return "css-module";
    return undefined;
}

/** Scan one source string for Vite-specific imports. */
export function findViteImportsInSource(text: string, file = "<source>"): ViteImportFinding[] {
    const findings: ViteImportFinding[] = [];
    const seen = new Set<string>();
    const lines = String(text ?? "").split(/\r?\n/);
    const modulePattern = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g;
    const wasmSourcePattern = /\bimport\s+source\s+[A-Za-z_$][\w$]*\s+from\s*["']([^"']+\.wasm(?:\?[^"']*)?)["']/;

    lines.forEach((line, index) => {
        const push = (kind: ViteImportKind, specifier: string) => {
            const key = `${index}:${kind}:${specifier}`;
            if (seen.has(key)) return;
            seen.add(key);
            findings.push({ file, kind, specifier, line: index + 1 });
        };

        const sourceMatch = line.match(wasmSourcePattern);
        if (sourceMatch) push("wasm-source", sourceMatch[1]);

        modulePattern.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = modulePattern.exec(line)) !== null) {
            const specifier = match[1];
            const kind = classifySpecifier(specifier);
            if (kind) push(kind, specifier);
        }
    });

    return findings;
}

/** Scan a list of files, skipping non-script files and unreadable entries. */
export function scanViteImports(
    files: Iterable<string>,
    read: (file: string) => string = (file) => fs.readFileSync(file, "utf-8"),
): ViteImportFinding[] {
    const findings: ViteImportFinding[] = [];
    for (const file of files) {
        if (!isScriptFile(file)) continue;
        let text: string;
        try {
            text = read(file);
        } catch {
            continue;
        }
        findings.push(...findViteImportsInSource(text, file));
    }
    return findings;
}

export interface ViteImportSupportContext {
    /** Bundler backend (`esbuild` or `bun`). */
    backend?: string;
    /** True when the active runtime is Bun >= 1.5. */
    bun15?: boolean;
    /** Active runtime name/version for diagnostics. */
    runtime?: string;
}

/** Bun >= 1.5 handles the Vite import forms natively (build and dev). */
export function supportsViteImports(context: ViteImportSupportContext): boolean {
    return context.backend === "bun" && context.bun15 === true;
}

function summarizeKinds(findings: ViteImportFinding[]): string {
    return [...new Set(findings.map((finding) => finding.kind))].sort().join(", ");
}

/**
 * Produce a stable diagnostic for detected Vite imports. Supported Bun 1.5
 * builds get an informational summary; other backends/runtimes get an
 * actionable error pointing to the Bun backend or a pre-transform step.
 */
export function diagnoseViteImports(
    findings: ViteImportFinding[],
    context: ViteImportSupportContext = {},
): ViteImportDiagnostic[] {
    if (!findings.length) return [];
    const kinds = summarizeKinds(findings);
    const first = findings[0];
    if (supportsViteImports(context)) {
        return [
            {
                code: "VITE_IMPORTS_SUPPORTED",
                severity: "info",
                message: `Vite imports (${kinds}) are handled natively by the Bun 1.5 backend.`,
                file: first.file,
                line: first.line,
                details: findings,
            },
        ];
    }

    const runtimeLabel = context.runtime ?? "the active runtime";
    const backendLabel = context.backend ?? "this backend";
    const bunRequirement =
        context.backend === "bun"
            ? "Upgrade to Bun >= 1.5 (`bun upgrade`)."
            : 'Use the Bun backend on Bun >= 1.5 (`build.backend: "bun"` or `raiton build --backend bun`), or pre-transform these imports with Vite/esbuild before building.';
    return [
        {
            code: "VITE_SUFFIX_UNSUPPORTED",
            severity: "error",
            message: `Vite-specific imports (${kinds}) in ${first.file}${first.line ? `:${first.line}` : ""} are not supported by ${backendLabel} on ${runtimeLabel}. ${bunRequirement}`,
            action: bunRequirement,
            file: first.file,
            line: first.line,
            details: findings,
        },
    ];
}

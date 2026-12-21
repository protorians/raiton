/**
 * Deterministic artifact discovery registry (spec 012 Phase 5).
 *
 * `scan` preserves the historical filesystem walk (now deterministic and
 * exclusion-aware). `glob` and `static` use the same classification rules with
 * deterministic relative-path ordering for Bun bundling and AOT compilation.
 */
import fs from "node:fs";
import path from "node:path";
import { Artifacts, type ArtifactClassification } from "../framework/artifacts.ts";

export const ARTIFACT_EXCLUDED_DIRECTORIES = new Set([
    "node_modules",
    ".git",
    ".raiton",
    "build",
    "dist",
    "coverage",
    "tests",
    "test",
    "__tests__",
    "benchmarks",
    "docs",
    "specs",
    ".turbo",
    ".next",
    ".cache",
]);

export interface DiscoveredArtifact {
    /** Absolute file path. */
    filename: string;
    /** Forward-slash path relative to the discovery root. */
    relative: string;
    classification: ArtifactClassification;
}

export interface ArtifactDiscoveryDiagnostic {
    code: string;
    severity: "warning" | "error";
    message: string;
    file?: string;
}

export interface ArtifactDiscoveryResult {
    mode: string;
    root: string;
    artifacts: DiscoveredArtifact[];
    diagnostics: ArtifactDiscoveryDiagnostic[];
}

export interface DiscoverArtifactsOptions {
    mode?: string;
    /** Extra directory names to exclude. */
    exclude?: string[];
    /** Keep only matchable relative paths (for Bun.Glob / glob mode). */
    glob?: string | readonly string[];
    /** Explicit types to register before classifying. */
    types?: string[];
}

function normalizeRelative(value: string): string {
    return value.split(path.sep).join("/").replace(/^\.\//, "");
}

function excluded(name: string, extras: Set<string>): boolean {
    return ARTIFACT_EXCLUDED_DIRECTORIES.has(name) || extras.has(name) || name.startsWith(".");
}

export function isExcludedArtifactPath(value: string, exclude?: Iterable<string>): boolean {
    const extras = new Set(exclude ?? []);
    const parts = normalizeRelative(value).split("/");
    return parts.some((part) => excluded(part, extras));
}

/**
 * Match a relative path against glob patterns. Uses `Bun.Glob` when available
 * (extglob, brace ranges) and a portable equivalent elsewhere.
 */
export function matchArtifactGlob(value: string, pattern: string | readonly string[]): boolean {
    const patterns = Array.isArray(pattern) ? pattern : [pattern];
    if (!patterns.length) return true;
    const normalized = normalizeRelative(value);
    const positive = patterns.filter((entry) => !String(entry).startsWith("!"));
    const negative = patterns.filter((entry) => String(entry).startsWith("!")).map((entry) => String(entry).slice(1));
    const test = (entry: string): boolean => {
        const BunObject = (globalThis as any).Bun;
        if (typeof BunObject?.Glob === "function") {
            try {
                return new BunObject.Glob(entry).match(normalized);
            } catch {
                // Fall back to the portable matcher on invalid patterns.
            }
        }
        const regex = String(entry)
            .replace(/[.+^${}()|[\]\\]/g, "\\$&")
            .replace(/\*\*/g, "§§")
            .replace(/\*/g, "[^/]*")
            .replace(/§§/g, ".*")
            .replace(/\?/g, "[^/]");
        return new RegExp(`^${regex}$`).test(normalized);
    };
    const included = !positive.length || positive.some((entry) => test(String(entry)));
    return included && !negative.some(test);
}

function walk(directory: string, root: string, extras: Set<string>, output: string[]): void {
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
        return;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
        const filename = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            if (excluded(entry.name, extras)) continue;
            walk(filename, root, extras, output);
        } else if (entry.isFile()) {
            output.push(normalizeRelative(path.relative(root, filename)));
        }
    }
}

/** Discover convention artifacts under `rootDir` in a deterministic order. */
export function discoverArtifacts(rootDir: string, options: DiscoverArtifactsOptions = {}): ArtifactDiscoveryResult {
    const root = path.resolve(rootDir);
    const mode = options.mode ?? "scan";
    if (options.types?.length) Artifacts.registerMany(...options.types);

    const artifacts: DiscoveredArtifact[] = [];
    const diagnostics: ArtifactDiscoveryDiagnostic[] = [];
    if (!fs.existsSync(root)) {
        return { mode, root, artifacts, diagnostics };
    }

    // Explicit static registry written by the build/AOT pipeline. The registry
    // may live in an ancestor directory (e.g. project root while scanning
    // `source/`); entries are always relative to the registry owner.
    if (mode === "static") {
        const registryFile = findStaticRegistry(root);
        if (registryFile) {
            const registryBase =
                path.basename(path.dirname(registryFile)) === ".raiton"
                    ? path.dirname(path.dirname(registryFile))
                    : path.dirname(registryFile);
            try {
                const parsed = JSON.parse(fs.readFileSync(registryFile, "utf-8"));
                const entries: string[] = Array.isArray(parsed)
                    ? parsed
                    : Array.isArray(parsed?.artifacts)
                      ? parsed.artifacts
                      : [];
                const seen = new Set<string>();
                for (const raw of entries) {
                    const entry = normalizeRelative(String(raw));
                    const filename = path.resolve(registryBase, entry);
                    const relative = normalizeRelative(path.relative(root, filename));
                    if (seen.has(relative.toLowerCase())) {
                        diagnostics.push({
                            code: "ARTIFACT_DUPLICATE",
                            severity: "error",
                            message: `Duplicate static artifact entry: ${entry}`,
                            file: relative || entry,
                        });
                        continue;
                    }
                    seen.add(relative.toLowerCase());
                    if (!fs.existsSync(filename)) {
                        diagnostics.push({
                            code: "ARTIFACT_FILE_MISSING",
                            severity: "warning",
                            message: `Static artifact entry is missing on disk: ${entry}`,
                            file: relative || entry,
                        });
                        continue;
                    }
                    const classification = Artifacts.classify(filename);
                    if (classification) artifacts.push({ filename, relative, classification });
                }
                artifacts.sort((left, right) => left.relative.localeCompare(right.relative));
                return { mode, root, artifacts, diagnostics };
            } catch (error: any) {
                diagnostics.push({
                    code: "ARTIFACT_REGISTRY_INVALID",
                    severity: "warning",
                    message: `Static artifact registry could not be parsed: ${error?.message ?? error}`,
                    file: registryFile,
                });
            }
        }
    }

    const extras = new Set(options.exclude ?? []);
    const files: string[] = [];
    walk(root, root, extras, files);
    const seen = new Set<string>();

    for (const relative of files) {
        if (isExcludedArtifactPath(relative, options.exclude)) continue;
        if (Artifacts.isBridge(relative)) continue;
        if (options.glob && !matchArtifactGlob(relative, options.glob)) continue;
        const filename = path.resolve(root, relative);
        const classification = Artifacts.classify(filename);
        if (!classification) continue;
        const key = relative.toLowerCase();
        if (seen.has(key)) {
            diagnostics.push({
                code: "ARTIFACT_DUPLICATE",
                severity: "error",
                message: `Duplicate artifact path (case-insensitive): ${relative}`,
                file: relative,
            });
            continue;
        }
        seen.add(key);
        artifacts.push({ filename, relative, classification });
    }

    artifacts.sort((left, right) => left.relative.localeCompare(right.relative));
    return { mode, root, artifacts, diagnostics };
}

export function findStaticRegistry(rootDir: string): string | null {
    let current = path.resolve(rootDir);
    for (let depth = 0; depth < 64; depth++) {
        const candidates = [
            path.join(current, ".raiton", "artifacts.registry.json"),
            path.join(current, "artifacts.registry.json"),
        ];
        const found = candidates.find((candidate) => fs.existsSync(candidate));
        if (found) return found;
        const parent = path.dirname(current);
        if (parent === current) break;
        current = parent;
    }
    return null;
}

/** Write the generated static registry consumed by `artifacts.mode: "static"`. */
export function writeStaticRegistry(
    rootDir: string,
    destination?: string,
    options: DiscoverArtifactsOptions = {},
): { file: string; artifacts: string[] } {
    const discovered = discoverArtifacts(rootDir, { ...options, mode: "scan" });
    const file = destination ?? path.join(path.resolve(rootDir), ".raiton", "artifacts.registry.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const artifacts = discovered.artifacts.map((entry) => entry.relative);
    fs.writeFileSync(file, JSON.stringify({ schemaVersion: "1.0.0", artifacts }, null, 2) + "\n", "utf-8");
    return { file, artifacts };
}

/** Generate a TypeScript module importing every artifact statically (AOT). */
export function generateStaticRegistryModule(rootDir: string, discovered = discoverArtifacts(rootDir)): string {
    const lines = ["// Generated by Raiton. Do not edit by hand.", 'import "reflect-metadata";'];
    discovered.artifacts.forEach((entry, index) => {
        let specifier = `./${entry.relative.replace(/\.[^.]+$/, "")}`;
        if (specifier.startsWith("././")) specifier = specifier.slice(2);
        lines.push(`import * as artifact${index} from ${JSON.stringify(specifier)};`);
    });
    lines.push("export const artifacts = [");
    discovered.artifacts.forEach((entry, index) => {
        lines.push(`  {file: ${JSON.stringify(entry.relative)}, module: artifact${index}},`);
    });
    lines.push("];");
    lines.push("export default artifacts;");
    return lines.join("\n") + "\n";
}

export interface StaticArtifactModule {
    file: string;
    module: any;
}

const STATIC_MODULES_KEY = "__RAITON_STATIC_ARTIFACT_MODULES__";

/** Register statically imported artifact modules for AOT/compiled runtimes. */
export function registerStaticArtifactModules(entries: StaticArtifactModule[]): void {
    (globalThis as any)[STATIC_MODULES_KEY] = Array.isArray(entries) ? entries.slice() : [];
}

export function getStaticArtifactModules(): StaticArtifactModule[] | null {
    const value = (globalThis as any)[STATIC_MODULES_KEY];
    return Array.isArray(value) && value.length ? value : null;
}

export function clearStaticArtifactModules(): void {
    delete (globalThis as any)[STATIC_MODULES_KEY];
}

import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, ExitCode, fail, print, silenceStdout } from "../bin/cli-output.ts";
import { withSpinner } from "../bin/cli-ui.ts";
import { RaitonConfig } from "../core/config/config.ts";
import { errorDocsUrl } from "../framework/errors/catalog.ts";
import { loadProject } from "../bin/project-utils.ts";
import { isBunUsed, isDenoUsed } from "../bin/constants.ts";
import { BridgeLoader } from "../core/bridge/loader.ts";
import { RaitonThread } from "../core/thread.ts";
import type { BridgeDiagnostic } from "../types/bridge.ts";
import {
    detectRuntimeCapabilities,
    runtimeCapabilityDiagnostics,
    versionAtLeast,
} from "../framework/runtime/capabilities.ts";

type Severity = "error" | "warning" | "info";

interface DiagnosticIssue {
    code: string;
    severity: Severity;
    message: string;
    action: string;
    docsUrl: string;
    location?: string;
}

interface DoctorOptions {
    json?: boolean;
    fix?: boolean;
}

function runtimeVersion(): { name: string; version: string } {
    const versions = process.versions as any;
    if (isBunUsed) return { name: "bun", version: versions.bun ?? "unknown" };
    if (isDenoUsed) return { name: "deno", version: versions.deno ?? "unknown" };
    return { name: "node", version: versions.node ?? "unknown" };
}

function portAvailable(port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const server = net.createServer();
        server.once("error", () => resolve(false));
        server.once("listening", () => server.close(() => resolve(true)));
        server.listen(port, "127.0.0.1");
    });
}

export default class DoctorCommand extends RaitonCommand {
    public readonly name = "doctor";
    public readonly description = "Diagnose the runtime, configuration and project prerequisites";

    public register(): void {
        this.cli
            .command("doctor")
            .description(this.description)
            .option("--json", "Emit diagnostics as JSON on stdout")
            .option("--fix", "Apply safe, non-destructive fixes")
            .action((options: DoctorOptions) => this.run(options).catch((error) => fail(error, options.json)));
    }

    private async run(options: DoctorOptions): Promise<void> {
        const execute = async () =>
            options.json ? silenceStdout(() => this.diagnose(options)) : this.diagnose(options);
        const result = await withSpinner("Running diagnostics...", execute, {
            json: options.json,
            successText: "Diagnostics complete.",
        });

        if (options.json) {
            print(result, true);
        } else {
            for (const issue of result.issues) {
                const label = issue.severity.toUpperCase().padEnd(7);
                print(`${label} [${issue.code}] ${issue.message}`);
                print(`        action: ${issue.action}`);
                if (issue.location) print(`        location: ${issue.location}`);
            }
            if (!result.issues.length) print("No issue detected.");
            else
                print(
                    `\n${result.summary.errors} error(s), ${result.summary.warnings} warning(s), ${result.summary.infos} info.`,
                );
            if (result.fixed.length) print(`Applied fixes: ${result.fixed.join(", ")}`);
        }

        if (result.summary.errors > 0) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }

    private async diagnose(options: DoctorOptions): Promise<{
        schemaVersion: string;
        issues: DiagnosticIssue[];
        summary: { errors: number; warnings: number; infos: number };
        fixed: string[];
        runtime: {
            name: string;
            version: string;
            capabilities: ReturnType<typeof detectRuntimeCapabilities>;
            tools: Record<string, boolean>;
            http2: boolean;
            aot: boolean;
            nativeAddon: { argon2: boolean; bcrypt: boolean };
            typesVersion?: string;
            securityRecommendation: string;
        };
    }> {
        const issues: DiagnosticIssue[] = [];
        const fixed: string[] = [];
        const add = (
            code: string,
            severity: Severity,
            message: string,
            action: string,
            docsPath = "user-guide/cli.md",
            location?: string,
        ) => issues.push({ code, severity, message, action, docsUrl: errorDocsUrl(docsPath), location });

        const runtime = runtimeVersion();
        const capabilities = detectRuntimeCapabilities();
        add("RUNTIME", "info", `Runtime: ${runtime.name} ${runtime.version}`, "No action required.");

        // Stable Bun 1.5 diagnostics: actionable, non-blocking for features
        // that remain compatible with older Bun releases.
        let typesVersion: string | undefined;
        let nativeAddon = { argon2: false, bcrypt: false };
        const packageFile = path.join(this.workdir, "package.json");
        if (!fs.existsSync(packageFile)) {
            add(
                "PACKAGE_MISSING",
                "error",
                "package.json not found",
                "Run `raiton new` or create a package.json.",
                "user-guide/getting-started.md",
                packageFile,
            );
        } else {
            try {
                const pkg = JSON.parse(fs.readFileSync(packageFile, "utf-8"));
                const raitonVersion = pkg.dependencies?.raiton ?? pkg.devDependencies?.raiton;
                if (raitonVersion) {
                    add("FRAMEWORK_VERSION", "info", `Raiton dependency: ${raitonVersion}`, "No action required.");
                }
                if (!pkg.dependencies?.raiton && !pkg.devDependencies?.raiton) {
                    add(
                        "RAITON_MISSING",
                        "error",
                        "The `raiton` dependency is not declared",
                        "Run `bun add raiton` in the project.",
                        "user-guide/getting-started.md",
                        packageFile,
                    );
                }
                if (!pkg.dependencies?.["reflect-metadata"] && !pkg.devDependencies?.["reflect-metadata"]) {
                    add(
                        "REFLECT_METADATA_MISSING",
                        "warning",
                        "`reflect-metadata` is not declared",
                        "Run `bun add reflect-metadata` and import it in main.ts.",
                        "user-guide/getting-started.md",
                        packageFile,
                    );
                }
                typesVersion = pkg.devDependencies?.["@types/bun"] ?? pkg.dependencies?.["@types/bun"];
                const manifestText = JSON.stringify(pkg);
                nativeAddon = {
                    argon2: manifestText.includes('"argon2"'),
                    bcrypt: manifestText.includes('"bcrypt"'),
                };
            } catch (error: any) {
                add(
                    "PACKAGE_INVALID",
                    "error",
                    `package.json is invalid JSON: ${error.message}`,
                    "Fix package.json syntax.",
                    "user-guide/getting-started.md",
                    packageFile,
                );
            }
        }

        if (capabilities.isBun) {
            if (!capabilities.bun15) {
                add(
                    "BUN_VERSION",
                    "warning",
                    `Bun ${capabilities.version} is older than the recommended Bun 1.5`,
                    "Upgrade Bun to >= 1.5 to enable integrated tools, HTTP/2, AOT and Bun 1.5 security fixes.",
                    "user-guide/bun-1.5.md",
                );
            } else {
                add(
                    "BUN_VERSION",
                    "info",
                    `Bun ${capabilities.version} detected`,
                    "No action required.",
                    "user-guide/bun-1.5.md",
                );
            }
            const availableTools = Object.entries(capabilities.tools)
                .filter(([, enabled]) => enabled)
                .map(([name]) => name);
            add(
                "BUN_TOOLS",
                "info",
                `Integrated Bun tools: ${availableTools.length ? availableTools.join(", ") : "none"}`,
                "Use `bun check --no-script`, `bun lint --no-script` and `bun fmt --no-script`.",
                "user-guide/bun-1.5.md",
            );
            add(
                "BUN_HTTP2",
                capabilities.http2 ? "info" : "warning",
                capabilities.http2
                    ? "HTTP/2 with TLS is available on Bun.serve(); WebSockets over HTTP/2 are not supported."
                    : "HTTP/2 requires Bun >= 1.5",
                capabilities.http2
                    ? "Enable http2 only with https enabled and a valid certificate."
                    : "Upgrade to Bun >= 1.5 for HTTP/2 support.",
                "user-guide/https.md",
            );
            add(
                "BUN_AOT",
                capabilities.tools.compile ? "info" : "warning",
                capabilities.tools.compile
                    ? "AOT compilation (`raiton build --compile`) is available."
                    : "AOT compilation requires Bun >= 1.5",
                capabilities.tools.compile
                    ? "Use `raiton check --aot` before compiling production executables."
                    : "Upgrade to Bun >= 1.5 to compile AOT executables.",
                "user-guide/build.md",
            );
            add(
                "BUN_NATIVE_ADDON",
                "info",
                `Native addons declared: ${[nativeAddon.argon2 ? "argon2" : null, nativeAddon.bcrypt ? "bcrypt" : null].filter(Boolean).join(", ") || "none"}`,
                "Prebuilt binaries are required on Windows; verify `bun install --frozen-lockfile` in CI.",
                "user-guide/bun-1.5.md",
            );
        }
        if (typesVersion !== undefined) {
            const clean = String(typesVersion).replace(/^[^0-9]*/, "");
            if (!versionAtLeast(clean, "1.5.0")) {
                add(
                    "BUN_TYPES_VERSION",
                    "warning",
                    `@types/bun ${typesVersion} is older than Bun 1.5`,
                    "Upgrade @types/bun to >= 1.5.0 to match Bun 1.5 APIs.",
                    "user-guide/bun-1.5.md",
                    packageFile,
                );
            } else {
                add(
                    "BUN_TYPES_VERSION",
                    "info",
                    `@types/bun ${typesVersion}`,
                    "No action required.",
                    "user-guide/bun-1.5.md",
                );
            }
        } else if (capabilities.isBun) {
            add(
                "BUN_TYPES_VERSION",
                "info",
                "@types/bun is not declared",
                "Add @types/bun >= 1.5.0 in devDependencies for Bun 1.5 typings.",
                "user-guide/bun-1.5.md",
                packageFile,
            );
        }
        add(
            "BUN_SECURITY_RECOMMENDATION",
            capabilities.isBun && capabilities.bun15 ? "info" : "warning",
            capabilities.isBun && capabilities.bun15
                ? "Bun 1.5 security fixes are active; keep Bun up to date for exposed servers."
                : "Bun >= 1.5 is recommended for exposed servers.",
            "Upgrade to Bun >= 1.5 and rotate secrets if earlier versions were exposed to untrusted input.",
            "user-guide/security.md",
        );
        for (const diagnostic of runtimeCapabilityDiagnostics(capabilities)) {
            if (diagnostic.code === "BUN_VERSION") continue;
            add(diagnostic.code, diagnostic.severity, diagnostic.message, diagnostic.action, diagnostic.docsPath);
        }

        await RaitonConfig.sync(this.workdir, { force: true });
        if (!RaitonConfig.source) {
            add(
                "CONFIG_MISSING",
                "warning",
                "No raiton.config.ts/js/json found",
                "Run `raiton new` or add a raiton.config.ts file.",
                "user-guide/config.md",
                this.workdir,
            );
        }
        for (const configError of RaitonConfig.errors) {
            add(
                "CONFIG_FIELD",
                "error",
                `Configuration: ${configError.field} ${configError.message}`,
                "Fix the field in raiton.config.*.",
                "user-guide/config.md",
                RaitonConfig.source ?? undefined,
            );
        }

        // Bridge diagnostics are non-throwing so doctor can report every issue
        // instead of stopping at the first invalid declaration.
        const bridgeDiagnostics: BridgeDiagnostic[] = BridgeLoader.diagnose(this.workdir);
        for (const diagnostic of bridgeDiagnostics) {
            issues.push({
                code: diagnostic.code,
                severity: diagnostic.severity,
                message: diagnostic.message,
                action: diagnostic.action,
                docsUrl: diagnostic.docsUrl,
                location: diagnostic.location,
            });
        }

        const hookDiagnostics = (RaitonThread.current?.application as any)?.artifactHooks?.diagnosticsList?.() ?? [];
        for (const diagnostic of hookDiagnostics) {
            issues.push({
                code: diagnostic.code,
                severity: diagnostic.severity,
                message: diagnostic.message,
                action: diagnostic.action,
                docsUrl: diagnostic.docsUrl,
                ...(diagnostic.location ? { location: diagnostic.location } : {}),
            });
        }

        const root = path.resolve(this.workdir, RaitonConfig.get("rootDir") || "./");
        if (!fs.existsSync(root)) {
            add(
                "SOURCE_MISSING",
                "error",
                `Source directory not found: ${path.relative(this.workdir, root)}`,
                "Create the directory or fix rootDir.",
                "user-guide/config.md",
                root,
            );
        }
        const entry = path.join(root, "main.ts");
        if (!fs.existsSync(entry)) {
            const entryLabel = path.relative(this.workdir, entry) || "main.ts";
            add(
                "ENTRY_MISSING",
                "error",
                `Entry point ${entryLabel} not found`,
                `Create ${entryLabel} exporting a default bootstrapper, or fix rootDir.`,
                "user-guide/getting-started.md",
                entry,
            );
        }

        const tsconfig = path.join(this.workdir, "tsconfig.json");
        if (!fs.existsSync(tsconfig)) {
            add(
                "TSCONFIG_MISSING",
                "warning",
                "tsconfig.json not found",
                "Add a tsconfig with experimentalDecorators and emitDecoratorMetadata.",
                "user-guide/getting-started.md",
                tsconfig,
            );
        } else {
            const content = fs.readFileSync(tsconfig, "utf-8");
            if (!content.includes("experimentalDecorators")) {
                add(
                    "DECORATORS_DISABLED",
                    "warning",
                    "tsconfig.json does not enable experimentalDecorators",
                    "Enable experimentalDecorators for controllers and MCP tools.",
                    "user-guide/getting-started.md",
                    tsconfig,
                );
            }
            if (!content.includes("emitDecoratorMetadata")) {
                add(
                    "DECORATOR_METADATA_DISABLED",
                    "warning",
                    "tsconfig.json does not enable emitDecoratorMetadata",
                    "Enable emitDecoratorMetadata so dependency injection can resolve types.",
                    "user-guide/injection.md",
                    tsconfig,
                );
            }
        }

        const port = RaitonConfig.get("port");
        if (port) {
            if (!(await portAvailable(port))) {
                add(
                    "PORT_IN_USE",
                    "error",
                    `Port ${port} is already in use or unavailable`,
                    `Stop the process using port ${port} or change the port in raiton.config.ts.`,
                    "user-guide/config.md",
                );
            } else {
                add("PORT_AVAILABLE", "info", `Port ${port} is available`, "No action required.");
            }
        }

        const gitignoreIssue = this.fixCliTracking(options.fix, fixed);
        if (gitignoreIssue) add(...gitignoreIssue);

        // Project-level introspection: decorators, routes, MCP and env coverage.
        try {
            const { manifest } = await loadProject(this.workdir, true);

            if (BridgeLoader.state.loaded) {
                const state = BridgeLoader.state;
                add(
                    "BRIDGE_LOADED",
                    "info",
                    `Bridge loaded: ${state.artifacts.length} artifact(s), ${state.packages.length} package(s)`,
                    "No action required.",
                    "user-guide/artifact-bridge.md",
                    state.sourceFile ?? undefined,
                );
                for (const diagnostic of state.diagnostics) {
                    if (issues.some((issue) => issue.code === diagnostic.code && issue.message === diagnostic.message))
                        continue;
                    issues.push({
                        code: diagnostic.code,
                        severity: diagnostic.severity,
                        message: diagnostic.message,
                        action: diagnostic.action,
                        docsUrl: diagnostic.docsUrl,
                        location: diagnostic.location,
                    });
                }
            }

            const envIssue = await this.fixEnv(manifest.env, options.fix, fixed);
            if (envIssue) add(...envIssue);

            const applicationRoutes = manifest.routes.filter((route) => route.controller !== "Application");
            if (applicationRoutes.length === 0) {
                add(
                    "NO_ROUTES",
                    "warning",
                    "No controller route was registered",
                    "Add a `@Controllable` controller in source/.",
                    "user-guide/decorators/controllable.md",
                );
            } else {
                add(
                    "ROUTES",
                    "info",
                    `${applicationRoutes.length} controller route(s) registered`,
                    "No action required.",
                );
            }

            if (manifest.artifacts.length === 0) {
                add(
                    "NO_ARTIFACTS",
                    "warning",
                    "No artifact file was detected",
                    "Use the documented filename suffixes (e.g. `.controller.ts`, `.service.ts`).",
                    "user-guide/architecture.md",
                );
            }

            for (const name of manifest.env) {
                if (process.env[name] === undefined) {
                    add(
                        "ENV_MISSING",
                        "warning",
                        `Environment variable ${name} is not set`,
                        `Add ${name} to .env or the process environment.`,
                        "user-guide/env.md",
                    );
                }
            }

            for (const server of manifest.mcp) {
                const hidden = server.tools.filter((tool) => !tool.exposed);
                if (hidden.length) {
                    add(
                        "MCP_DESTRUCTIVE_HIDDEN",
                        "info",
                        `${hidden.length} destructive MCP tool(s) hidden in ${server.server}`,
                        "Set mcp.exposeDestructive=true or server exposeDestructive:true to expose them.",
                        "user-guide/mcp.md",
                    );
                }
            }
        } catch (error: any) {
            if (error?.code && String(error.code).startsWith("BRIDGE_")) {
                const message = error.message;
                if (!issues.some((issue) => issue.code === error.code && issue.message === message)) {
                    issues.push({
                        code: error.code,
                        severity: "error",
                        message,
                        action: error.diagnostic?.action ?? error.hint ?? "Fix the bridge declaration and retry.",
                        docsUrl:
                            error.diagnostic?.docsUrl ?? error.docsUrl ?? errorDocsUrl("user-guide/artifact-bridge.md"),
                        location: error.diagnostic?.location ?? error.location,
                    });
                }
            } else if (error?.code !== "PREREQUISITE_MISSING") {
                add(
                    "INTROSPECTION_FAILED",
                    "error",
                    `Could not inspect the project: ${error.message}`,
                    "Fix the bootstrapper, then run `raiton doctor` again.",
                    "user-guide/cli.md",
                );
            }
        }

        const summary = {
            errors: issues.filter((issue) => issue.severity === "error").length,
            warnings: issues.filter((issue) => issue.severity === "warning").length,
            infos: issues.filter((issue) => issue.severity === "info").length,
        };

        return {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            issues,
            summary,
            fixed,
            runtime: {
                name: runtime.name,
                version: runtime.version,
                capabilities,
                tools: capabilities.tools as unknown as Record<string, boolean>,
                http2: capabilities.http2,
                aot: capabilities.tools.compile,
                nativeAddon,
                ...(typesVersion !== undefined ? { typesVersion } : {}),
                securityRecommendation:
                    capabilities.isBun && capabilities.bun15
                        ? "Bun 1.5 security fixes are active; keep Bun up to date."
                        : "Upgrade to Bun >= 1.5 for exposed servers.",
            },
        };
    }

    /**
     * The project CLI lives in `.raiton/cli`, while the rest of `.raiton` is
     * build output. Projects created before custom commands used a blanket
     * `.raiton` ignore; warn and optionally repair it so commands are tracked.
     */
    private fixCliTracking(
        fix: boolean | undefined,
        fixed: string[],
    ): [string, Severity, string, string, string, string?] | null {
        const file = path.join(this.workdir, ".gitignore");
        if (!fs.existsSync(file)) return null;

        const lines = fs.readFileSync(file, "utf-8").split(/\r?\n/);
        const entries = lines.map((line) => line.trim());
        const ignoresDirectory = entries.some((entry) => /^\/?\.raiton\/?$/.test(entry));
        const ignoresChildren = entries.some((entry) => /^\/?\.raiton\/\*+$/.test(entry));
        const includesCli = entries.some((entry) => /^!\/?\.raiton\/cli\/?(?:\/\*+)?$/.test(entry));

        if (!ignoresDirectory && !(ignoresChildren && !includesCli)) return null;

        if (fix) {
            const rewritten = lines.filter((line) => !/^\/?\.raiton(?:\/|\/\*+)?$/.test(line.trim()));
            while (rewritten.length && rewritten[rewritten.length - 1] === "") rewritten.pop();
            rewritten.push(".raiton/*", "!.raiton/cli/");
            fs.writeFileSync(file, rewritten.join("\n") + "\n", "utf-8");
            fixed.push(".gitignore");
            return null;
        }

        return [
            "CLI_NOT_VERSIONED",
            "warning",
            ".raiton is ignored as a whole; project CLI commands would not be committed",
            "Run `raiton doctor --fix` to ignore `.raiton/*` but keep `.raiton/cli/` tracked.",
            "user-guide/cli.md",
            file,
        ];
    }

    private async fixEnv(
        names: string[],
        fix: boolean | undefined,
        fixed: string[],
    ): Promise<[string, Severity, string, string, string, string?] | null> {
        if (!names.length) return null;
        const file = path.join(this.workdir, ".env.example");
        if (fs.existsSync(file)) return null;

        if (fix) {
            fs.writeFileSync(file, names.map((name) => `${name}=`).join("\n") + "\n", "utf-8");
            fixed.push(".env.example");
            return null;
        }

        return [
            "ENV_EXAMPLE_MISSING",
            "warning",
            `.env.example is missing (${names.length} variable(s) detected)`,
            "Run `raiton doctor --fix` to generate it.",
            "user-guide/env.md",
            file,
        ];
    }
}

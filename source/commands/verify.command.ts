import path from "node:path";
import fs from "node:fs";
import { RaitonCommand } from "../core/command.ts";
import { CliError, ExitCode, fail, print, silenceStdout } from "../bin/cli-output.ts";
import { createProgressBar, withSpinner } from "../bin/cli-ui.ts";
import { loadProject } from "../bin/project-utils.ts";
import { enableCliDebug } from "../debug/cli.ts";
import { verifyManifest, verifyHuman } from "../debug/verify.ts";
import { defaultExample } from "../debug/examples.ts";
import type { ProjectManifest, ProjectRouteManifest } from "../manifest/schema.ts";
import type { DebugVerificationReport } from "../debug/types.ts";
import { asCliError, parseStatusFilters, parseTimeout } from "./debug.shared.ts";

interface VerifyOptions {
    from?: string;
    route?: string;
    package?: string;
    module?: string;
    origin?: string;
    json?: boolean;
    failOn?: string;
    url?: string;
    token?: string;
    allowUnsafe?: boolean;
    timeout?: string;
}

export default class VerifyCommand extends RaitonCommand {
    public readonly name = "verify";
    public readonly description = "Call route examples and validate status and output contracts";

    public register(): void {
        this.cli
            .command("verify")
            .description(this.description)
            .option("--from <source>", "Route source: manifest (default) or openapi", "manifest")
            .option("--route <path>", "Only verify routes containing this path")
            .option("--package <name>", "Only verify routes owned by this package")
            .option("--module <substring>", "Only verify routes exposed by a matching module")
            .option("--origin <origin>", "Only verify scan, bridge or package routes")
            .option("--fail-on <codes>", "Additional status filters considered failures (e.g. 4xx,5xx)")
            .option("--url <base>", "Target an already running application")
            .option("--token <token>", "Bearer token sent to the target")
            .option("--allow-unsafe", "Verify non-idempotent methods explicitly")
            .option("--timeout <ms>", "Per-route timeout in milliseconds", "10000")
            .option("--json", "Emit one JSON document on stdout")
            .action((options: VerifyOptions) => this.action(options));
    }

    private async action(options: VerifyOptions): Promise<void> {
        const json = options.json === true;
        try {
            const output = json ? await silenceStdout(() => this.run(options, true)) : await this.run(options, false);
            if (json) print(output.report, true);
            else print(output.text);
            if (output.report.summary.failed > 0) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
        } catch (error) {
            fail(asCliError(error), json);
        }
    }

    private async run(
        options: VerifyOptions,
        json: boolean,
    ): Promise<{ report: DebugVerificationReport; text: string }> {
        const source = (options.from ?? "manifest").toLowerCase();
        if (source !== "manifest" && source !== "openapi") {
            throw new CliError(`Unknown verification source: ${options.from}`, {
                code: "INVALID_OPTION",
                hint: "Use --from manifest (default) or --from openapi.",
                exitCode: ExitCode.USAGE,
            });
        }

        const timeoutMs = parseTimeout(options.timeout);
        const failOn = parseStatusFilters(options.failOn);
        const origin = options.origin?.toLowerCase();
        if (origin && !["scan", "bridge", "package"].includes(origin)) {
            throw new CliError(`Unknown route origin: ${options.origin}`, {
                code: "INVALID_OPTION",
                hint: "Use --origin scan, bridge or package.",
                exitCode: ExitCode.USAGE,
            });
        }

        const { application, manifest } = await loadProject(this.workdir, json);
        const runtime = enableCliDebug(application, this.workdir);

        let routes = manifest.routes;
        if (source === "openapi") {
            routes = loadOpenApiRoutes(this.workdir);
        }

        const selectedManifest: ProjectManifest = { ...manifest, routes };
        const baseUrl = options.url?.replace(/\/+$/, "");
        const headers: Record<string, string> = {};
        if (options.token) headers.authorization = `Bearer ${options.token}`;

        const verificationOptions = {
            manifest: selectedManifest,
            application: baseUrl ? undefined : application,
            config: runtime.config,
            baseUrl,
            workdir: this.workdir,
            route: options.route,
            package: options.package,
            module: options.module,
            origin: origin as "scan" | "bridge" | "package" | undefined,
            allowUnsafe: options.allowUnsafe === true,
            failOn,
            timeoutMs,
            headers,
        };

        const useProgress = !json && selectedManifest.routes.length > 1 && Boolean((process.stderr as any)?.isTTY);
        let report: DebugVerificationReport;
        if (useProgress) {
            const progress = createProgressBar({
                total: selectedManifest.routes.length,
                label: "routes",
                json,
            });
            try {
                report = await verifyManifest({
                    ...verificationOptions,
                    onProgress: (completed, total, route) =>
                        progress.update(completed, `${route.method} ${route.path}`),
                });
            } finally {
                progress.stop("done");
            }
        } else {
            report = await withSpinner(
                `Verifying ${selectedManifest.routes.length} route(s)...`,
                () => verifyManifest(verificationOptions),
                { json, successText: "Route verification complete." },
            );
        }

        return { report, text: verifyHuman(report) };
    }
}

/**
 * Minimal OpenAPI baseline reader used by `raiton verify --from openapi`.
 * Schemas are taken from the request/response media types; examples are
 * regenerated from those schemas.
 *
 * OpenAPI path templates use `{id}` while the Raiton manifest uses `:id`; the
 * path is normalized so the same route can be resolved against the live app.
 */
function loadOpenApiRoutes(workdir: string): ProjectRouteManifest[] {
    const candidates = [
        path.join(workdir, "openapi.json"),
        path.join(workdir, ".raiton", "openapi.json"),
        path.join(workdir, "docs", "openapi.json"),
        path.join(workdir, "docs", "generated", "openapi.json"),
    ];
    const filename = candidates.find((candidate) => fs.existsSync(candidate));
    if (!filename) {
        throw new CliError("No OpenAPI document found", {
            code: "OPENAPI_NOT_FOUND",
            hint: "Run `raiton openapi export --out openapi.json` first, or use --from manifest.",
            exitCode: ExitCode.PREREQUISITE_MISSING,
        });
    }

    let document: any;
    try {
        document = JSON.parse(fs.readFileSync(filename, "utf-8"));
    } catch (error: any) {
        throw new CliError(`Invalid OpenAPI document: ${error.message}`, {
            code: "INVALID_OPENAPI",
            location: filename,
            exitCode: ExitCode.PREREQUISITE_MISSING,
        });
    }

    const routes: ProjectRouteManifest[] = [];
    for (const [openApiPath, item] of Object.entries(document.paths ?? {})) {
        const routePath = openApiPath.replace(/\{([A-Za-z0-9_]+)\}/g, ":$1");
        const itemParameters = Array.isArray((item as any)?.parameters) ? (item as any).parameters : [];
        for (const [method, operation] of Object.entries(item as any)) {
            if (!OPENAPI_METHODS.has(method.toLowerCase())) continue;
            const op: any = operation;
            const parameters = [...itemParameters, ...(Array.isArray(op?.parameters) ? op.parameters : [])].map(
                (parameter: any) => dereference(parameter, document),
            );

            const inputSchema = dereference(mediaSchema(op?.requestBody?.content), document);
            const [expectedStatus, outputSchema] = resolveResponse(op?.responses, document);
            const pathSchema = parametersSchema(parameters, "path", document);
            const querySchema = parametersSchema(parameters, "query", document);

            routes.push({
                method: method.toUpperCase(),
                path: routePath,
                controller: "OpenAPI",
                handler: op?.operationId ?? method,
                file: "",
                line: 0,
                ...(inputSchema ? { inputSchema } : {}),
                ...(outputSchema ? { outputSchema } : {}),
                ...(pathSchema ? { paramsSchema: pathSchema } : {}),
                ...(querySchema ? { querySchema } : {}),
                examples: [
                    defaultExample({
                        bodySchema: inputSchema,
                        paramsSchema: pathSchema,
                        querySchema,
                        expectedStatus,
                    }),
                ],
            });
        }
    }
    return routes;
}

const OPENAPI_METHODS = new Set(["get", "post", "put", "patch", "delete", "options", "head", "trace"]);

function mediaSchema(content: any): any {
    if (!content || typeof content !== "object") return undefined;
    const key =
        Object.keys(content).find((type) => type === "application/json") ??
        Object.keys(content).find((type) => type.endsWith("+json") || type === "*/*");
    return key ? (content as any)[key]?.schema : undefined;
}

function resolveResponse(responses: any, document: any): [number, any] {
    if (!responses || typeof responses !== "object") return [200, undefined];
    const keys = Object.keys(responses);
    const status =
        keys.find((key) => key === "200") ??
        keys.find((key) => key === "201") ??
        keys.find((key) => key === "204") ??
        keys.filter((key) => /^2\d\d$/.test(key)).sort()[0];
    if (!status) return [200, undefined];
    return [Number(status), dereference(mediaSchema(responses[status]?.content), document)];
}

function parametersSchema(parameters: any[], location: "path" | "query", document: any): any | undefined {
    const properties = Object.fromEntries(
        parameters
            .filter((parameter) => parameter?.in === location && parameter?.name)
            .map((parameter) => [parameter.name, dereference(parameter.schema ?? {}, document)]),
    );
    if (!Object.keys(properties).length) return undefined;
    const required = parameters
        .filter((parameter) => parameter?.in === location && parameter?.required === true && parameter?.name)
        .map((parameter) => parameter.name);
    return {
        type: "object",
        properties,
        ...(required.length ? { required } : {}),
    };
}

function dereference(schema: any, document: any, seen = new Set<string>()): any {
    if (!schema || typeof schema !== "object") return schema;
    if (typeof schema.$ref === "string" && schema.$ref.startsWith("#/")) {
        if (seen.has(schema.$ref)) return { type: "object" };
        const target = schema.$ref
            .slice(2)
            .split("/")
            .reduce((value: any, key: string) => value?.[key.replace(/~1/g, "/").replace(/~0/g, "~")], document);
        // Copy the chain so sibling `$ref`s to the same schema still resolve.
        return dereference(target ?? { type: "object" }, document, new Set(seen).add(schema.$ref));
    }
    if (Array.isArray(schema)) return schema.map((item) => dereference(item, document, seen));
    const output: Record<string, any> = {};
    for (const [key, value] of Object.entries(schema)) {
        output[key] = dereference(value, document, seen);
    }
    return output;
}

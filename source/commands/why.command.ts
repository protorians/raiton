import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print } from "../bin/cli-output.ts";
import { canPrompt, promptInput, promptSelect } from "../bin/cli-ui.ts";
import { findRoute, loadProject } from "../bin/project-utils.ts";
import { suggestRoute } from "../framework/utilities/route-suggestion.util.ts";

interface WhyOptions {
    json?: boolean;
}

export default class WhyCommand extends RaitonCommand {
    public readonly name = "why";
    public readonly description = "Explain which source registered a route";

    public register(): void {
        this.cli
            .command("why [method] [path]")
            .description(this.description)
            .option("--json", "Emit a machine-readable explanation on stdout")
            .action((method: string | undefined, routePath: string | undefined, options: WhyOptions) =>
                this.run(method, routePath, options).catch((error) => fail(error, options.json)),
            );
    }

    private async run(
        methodInput: string | undefined,
        pathInput: string | undefined,
        options: WhyOptions,
    ): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        let method = methodInput;
        let routePath = pathInput;

        if (!method || !routePath) {
            if (!canPrompt(options)) {
                throw new CliError("Missing route", {
                    code: "MISSING_ARGUMENT",
                    hint: "Pass a method and a path, for example `raiton why GET /api/users`.",
                    exitCode: ExitCode.USAGE,
                });
            }
            if (!method && !routePath) {
                if (!manifest.routes.length) {
                    throw new CliError("No route is mounted", {
                        code: "ROUTE_NOT_FOUND",
                        hint: "Add a controller route, then run `raiton routes`.",
                        exitCode: ExitCode.PREREQUISITE_MISSING,
                    });
                }
                const selected = await promptSelect({
                    message: "Which route do you want to explain?",
                    choices: manifest.routes.map((route) => ({
                        name: `${route.method} ${route.path}`,
                        value: `${route.method} ${route.path}`,
                        description: `${route.controller}.${route.handler} · ${route.file}:${route.line}`,
                    })),
                    pageSize: 12,
                    json: options.json,
                });
                const [selectedMethod, ...rest] = selected.split(" ");
                method = selectedMethod;
                routePath = rest.join(" ");
            } else if (method && !routePath) {
                routePath = await promptInput({
                    message: `Path for ${method.toUpperCase()}`,
                    default: "/",
                    placeholder: "/api/users/:id",
                    validate: (value) => value.startsWith("/") || "A route path must start with /.",
                    json: options.json,
                });
            } else if (!method && routePath) {
                method = await promptSelect({
                    message: `HTTP method for ${routePath}`,
                    choices: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].map((value) => ({
                        name: value,
                        value,
                    })),
                    default: "GET",
                    json: options.json,
                });
            }
        }
        const resolvedMethod = method!;
        const resolvedPath = routePath!;
        const route = findRoute(manifest, resolvedMethod, resolvedPath);

        if (!route) {
            const suggestion = suggestRoute(manifest.routes, resolvedMethod, resolvedPath);
            throw new CliError(`Route ${resolvedMethod.toUpperCase()} ${resolvedPath} was not registered`, {
                code: "ROUTE_NOT_FOUND",
                hint: suggestion ? `Did you mean ${suggestion}?` : "Run `raiton routes` to list mounted routes.",
                exitCode: ExitCode.USAGE,
            });
        }

        const origin = {
            route: `${route.method} ${route.path}`,
            file: route.file,
            line: route.line,
            controller: route.controller,
            handler: route.handler,
            decorator: `@${route.method.charAt(0)}${route.method.slice(1).toLowerCase()}("${route.path}")`,
            artifact: route.controller === "Application" ? "application" : "controller",
            origin: route.origin ?? "scan",
            ...(route.package ? { package: route.package } : {}),
            ...(route.module ? { module: route.module } : {}),
            input: route.input,
            output: route.output,
        };

        if (options.json) {
            print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, ...origin }, true);
            return;
        }

        print(`${origin.route}`);
        print(`  file:       ${origin.file}${origin.line ? `:${origin.line}` : ""}`);
        print(`  controller: ${origin.controller}.${origin.handler}`);
        print(`  decorator:  ${origin.decorator}`);
        print(`  artifact:   ${origin.artifact}`);
        print(`  origin:     ${origin.origin}`);
        if (origin.package) print(`  package:    ${origin.package}`);
        if (origin.module) print(`  module:     ${origin.module}`);
        if (origin.input) print(`  input:      ${origin.input}`);
        if (origin.output) print(`  output:     ${origin.output}`);
    }
}

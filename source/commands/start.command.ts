/// <reference types="deno" />
import { Raiton, RaitonBuilder, RaitonCommand } from "../core/index.ts";
import { ChildProcess } from "node:child_process";
import { LBadge, Logger } from "@protorians/logger";
import { StartCommandOptionsInterface } from "../types/index.ts";
import { CliError, ExitCode, fail, jsonEventStream } from "../bin/cli-output.ts";
import { isNodeUsed } from "../bin/constants.ts";
import { applicationUrls } from "../bin/project-utils.ts";
import { docsUrl } from "../docs.ts";

/** Turn the runtime's raw bind error into an actionable CLI diagnostic. */
function listenError(error: unknown): CliError | null {
    const message = error instanceof Error ? error.message : String(error);
    if (!/EADDRINUSE|address already in use|Is port \d+ in use/i.test(message)) return null;

    const port = Raiton.thread?.application?.config?.port;
    const target = port ? `port ${port}` : "the configured port";
    return new CliError(`Cannot start the server: ${target} is already in use.`, {
        code: "PORT_IN_USE",
        hint: port
            ? `Stop the process listening on ${target}, or change the port in raiton.config.ts (or your bootstrapper).`
            : "Stop the process using the port or change the configured port.",
        docsUrl: docsUrl("user-guide/config.md"),
        details: port ? { port } : undefined,
        exitCode: ExitCode.PREREQUISITE_MISSING,
    });
}

export default class StartCommand extends RaitonCommand {
    public readonly name: string = "start";
    public readonly description: string = "Run the application in production mode";

    private child: Bun.Subprocess<"ignore", "pipe", "inherit"> | ChildProcess | Deno.ChildProcess | null = null;

    public register(): void {
        this.cli
            .command(this.name)
            .alias("run")
            .description("Start the application in production mode")
            .option("--develop, -d", "Enable development mode (no hot reload on Node.js)")
            .option("--worker", "Run the event runtime without an HTTP server")
            .option("--events", "Alias for --worker")
            .option("--json", "Emit newline-delimited JSON lifecycle events")
            .action((options: StartCommandOptionsInterface) =>
                this.run(options).catch((error) => fail(error, options.json)),
            );
    }

    protected async run(options: StartCommandOptionsInterface): Promise<void> {
        const stream = options.json ? jsonEventStream() : undefined;
        let builder: RaitonBuilder | undefined;
        try {
            if (options.develop) {
                Logger.warn(LBadge.log("Dev Mode"));
                if (isNodeUsed) {
                    Logger.warn(
                        "Node.js hot reload is not available with `raiton start --develop`: " +
                            "file watching cannot restart this process. Use `raiton dev` for HMR.",
                    );
                }
            }

            stream?.emit({
                event: "starting",
                command: "start",
                mode: options.develop ? "develop" : "production",
            });

            const worker = Boolean(options.worker || (options as any).events);
            builder = new RaitonBuilder(this.workdir, {
                serve: !worker,
                hmr: options.develop,
                compile: worker ? false : undefined,
                events: worker,
                json: options.json === true,
            });

            await builder.prepare();
            await builder.boot();

            stream?.emit({
                event: "ready",
                command: "start",
                mode: worker ? "worker" : options.develop ? "develop" : "production",
                ...(worker ? {} : applicationUrls(Raiton.thread?.application?.config)),
            });
            // Keep stdout redirected: server logs stay on stderr while the
            // process is alive. The stream is restored only on startup errors.
        } catch (error) {
            // Release the HMR watchers opened by `prepare()` so a failed boot
            // exits instead of leaving a server-less process alive.
            builder?.close();
            stream?.restore();
            throw listenError(error) ?? error;
        }
    }
}

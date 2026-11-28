/// <reference types="deno" />
import {Raiton, RaitonBuilder, RaitonCommand} from "../core/index.ts";
import {ChildProcess} from 'node:child_process';
import {LBadge, Logger} from "@protorians/logger";
import {StartCommandOptionsInterface} from "../types/index.ts";
import {fail, jsonEventStream} from "../bin/cli-output.ts";
import {isNodeUsed} from "../bin/constants.ts";
import {applicationUrls} from "../bin/project-utils.ts";

export default class StartCommand extends RaitonCommand {
    public readonly name: string = 'start';
    public readonly description: string = 'Run the application in production mode';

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
                this.run(options).catch(error => fail(error, options.json)));
    }

    protected async run(options: StartCommandOptionsInterface): Promise<void> {
        const stream = options.json ? jsonEventStream() : undefined;
        try {
            if (options.develop) {
                Logger.warn(LBadge.log("Dev Mode"),);
                if (isNodeUsed) {
                    Logger.warn(
                        "Node.js hot reload is not available with `raiton start --develop`: " +
                        "file watching cannot restart this process. Use `raiton dev` for HMR."
                    );
                }
            }

            stream?.emit({
                event: "starting",
                command: "start",
                mode: options.develop ? "develop" : "production",
            });

            const worker = Boolean(options.worker || (options as any).events);
            const builder = new RaitonBuilder(this.workdir, {
                serve: !worker,
                hmr: options.develop,
                compile: worker ? false : undefined,
                events: worker,
                json: options.json === true,
            });

            await builder.prepare()
            await builder.boot()

            stream?.emit({
                event: "ready",
                command: "start",
                mode: worker ? "worker" : options.develop ? "develop" : "production",
                ...(worker ? {} : applicationUrls(Raiton.thread?.application?.config)),
            });
            // Keep stdout redirected: server logs stay on stderr while the
            // process is alive. The stream is restored only on startup errors.
        } catch (error) {
            stream?.restore();
            throw error;
        }
    }
}

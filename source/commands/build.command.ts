import path from "node:path";
import {Raiton, RaitonBuilder, RaitonCommand} from "../core/index.ts";
import {LBadge, Logger} from "@protorians/logger";
import type {BuildCommandOptionsInterface} from "../types/index.ts";
import {jsonEventStream, fail} from "../bin/cli-output.ts";
import {applicationUrls} from "../bin/project-utils.ts";


export default class BuildCommand extends RaitonCommand {
    public readonly name: string = 'build';
    public readonly description: string = 'Build the application';

    public register(): void {
        this.cli
            .command(this.name)
            .alias("b")
            .description("Build the application")
            .option("--develop, -d", "Build in development mode")
            .option("--bootstrap, -b", "Boot the application without compiling")
            .option("--json", "Emit newline-delimited JSON lifecycle events")
            .action((options: BuildCommandOptionsInterface) =>
                this.run(options).catch(error => fail(error, options.json)));
    }

    protected async run(options: BuildCommandOptionsInterface): Promise<void> {
        const stream = options.json ? jsonEventStream() : undefined;
        let keepStream = false;
        try {
            if (options.develop) Logger.warn(LBadge.log("Dev Mode"),);

            const builder = new RaitonBuilder(this.workdir, {
                serve: options.develop,
                hmr: options.develop,
                // `--bootstrap` boots the application without compiling it.
                compile: !options.bootstrap,
                json: options.json === true,
            });

            stream?.emit({
                event: "starting",
                command: "build",
                mode: options.develop ? "develop" : "production",
                bootstrap: options.bootstrap === true,
            });

            await builder.prepare()
            await builder.boot()

            if (options.develop) {
                // Serving process: keep stdout reserved for future events and
                // send framework logs to stderr for the whole lifetime.
                const urls = applicationUrls(Raiton.thread?.application?.config);
                stream?.emit({event: "ready", command: "build", mode: "develop", ...urls});
                keepStream = true;
            } else {
                stream?.emit({
                    event: "built",
                    command: "build",
                    mode: "production",
                    output: builder.out ? path.relative(this.workdir, builder.out) : null,
                    bootstrapper: builder.bootstrapper ? path.relative(this.workdir, builder.bootstrapper) : null,
                });
            }
        } catch (error) {
            stream?.restore();
            throw error;
        } finally {
            if (!keepStream) stream?.restore();
        }
    }
}

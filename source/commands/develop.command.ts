/// <reference types="deno" />
import { RaitonCommand } from "../core/index.ts";
import { ChildProcess, ChildProcessWithoutNullStreams } from "node:child_process";
import { Logger } from "@protorians/logger";
import { EventMessageEnum } from "../framework/index.ts";
import { CliTools } from "../bin/cli-tools.ts";
import { fail, jsonEventStream, type JsonEventStream } from "../bin/cli-output.ts";
import type { DevelopCommandOptionsInterface } from "../types/index.ts";
import { isDenoUsed } from "../bin/constants.ts";

/**
 * Forward a Node stream or a WHATWG stream to a text target. When `onLine` is
 * provided, complete lines are offered to it first; unhandled lines are kept.
 */
function forwardOutput(stream: any, target: { write(chunk: any): unknown }, onLine?: (line: string) => boolean): void {
    if (!stream) return;

    let buffer = "";
    const consume = (chunk: any) => {
        const text = typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk, { stream: true });
        if (!onLine) {
            target.write(text);
            return;
        }
        buffer += text;
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
            if (!onLine(line)) target.write(`${line}\n`);
        }
    };

    if (typeof stream.on === "function") {
        stream.on("data", consume);
        return;
    }

    if (typeof stream.getReader === "function") {
        const reader = stream.getReader();
        (async () => {
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    consume(value);
                }
            } catch {
                // The child closing its pipe is expected during a restart.
            }
        })();
    }
}

export default class DevelopCommand extends RaitonCommand {
    public readonly name: string = "develop";
    public readonly description: string = "Run the application in development mode";

    private child:
        | Bun.Subprocess<"ignore", "pipe", "inherit">
        | ChildProcess
        | Deno.ChildProcess
        | ChildProcessWithoutNullStreams
        | null = null;
    private jsonMode = false;
    private jsonStream?: JsonEventStream;
    private restarting = false;

    public register(): void {
        this.cli
            .command(this.name)
            .alias("dev")
            .description("Start the application in development mode")
            .option("--json", "Emit newline-delimited JSON lifecycle events")
            .action((options: DevelopCommandOptionsInterface) =>
                this.run(options).catch((error) => fail(error, this.jsonMode)),
            );
    }

    protected async restart(): Promise<void> {
        Logger.info("Reloading...");
        console.clear();
        this.restarting = true;
        this.child?.kill("SIGTERM");
    }

    protected async run(options: DevelopCommandOptionsInterface = {}): Promise<void> {
        if (options.json) this.jsonMode = true;
        if (this.jsonMode && !this.jsonStream) this.jsonStream = jsonEventStream();

        const json = this.jsonMode;
        const entryPoint = CliTools.cliEntry(this.appdir);
        const stdio = json
            ? isDenoUsed
                ? ["inherit", "piped", "piped"]
                : ["inherit", "pipe", "pipe", "ipc"]
            : isDenoUsed
              ? ["inherit", "inherit", "inherit"]
              : ["inherit", "inherit", "inherit", "ipc"];

        try {
            this.child = CliTools.spawn(entryPoint, json ? ["build", "-d", "--json"] : ["build", "-d"], {
                stdio,
                cwd: this.workdir,
            });
        } catch (error) {
            this.jsonStream?.restore();
            this.jsonStream = undefined;
            this.jsonMode = false;
            throw error;
        }

        if (json) {
            const child: any = this.child;
            this.jsonStream!.emit({
                event: "spawned",
                command: "develop",
                pid: child?.pid ?? null,
            });
            forwardOutput(child?.stdout, process.stderr, (line) => this.forwardChildEvent(line));
            forwardOutput(child?.stderr, process.stderr);
        }

        if (this.child && "on" in this.child) {
            this.child.on("message", (msg) => {
                if (msg === EventMessageEnum.RESTART) this.restart();
            });

            this.child.on("exit", (code: number | null, signal?: string | null) =>
                this.handleChildExit(code, signal ?? null),
            );
        } else {
            // Bun exposes `exited`; Deno exposes `status`. Both are promises.
            const anyChild: any = this.child;
            if (anyChild?.exited?.then) {
                anyChild.exited.then((code: number) => this.handleChildExit(code ?? null));
            } else if (anyChild?.status?.then) {
                anyChild.status.then((status: any) =>
                    this.handleChildExit(status?.code ?? null, status?.signal ?? null),
                );
            }
        }

        Logger.log("PID", this.child?.pid);
    }

    /** Re-emit the child build lifecycle events with the parent command name. */
    private forwardChildEvent(line: string): boolean {
        const trimmed = line.trim();
        if (!trimmed.startsWith("{")) return false;
        try {
            const event = JSON.parse(trimmed);
            if (!event || typeof event !== "object" || Array.isArray(event)) return false;
            this.jsonStream?.emit({ ...event, command: "develop" });
            return true;
        } catch {
            return false;
        }
    }

    private handleChildExit(code: number | null, signal: string | null = null): void {
        this.jsonStream?.emit({
            event: "child-exit",
            command: "develop",
            code,
            signal,
        });
        if (this.restarting) {
            this.restarting = false;
            this.run().catch((error) => fail(error, this.jsonMode));
            return;
        }

        // The child owns the server. When it stops, the CLI must stop too and
        // expose the same exit code so CI and scripts can detect the failure.
        this.jsonStream?.restore();
        this.jsonStream = undefined;
        process.exitCode = code ?? (signal ? 1 : 0);
    }
}

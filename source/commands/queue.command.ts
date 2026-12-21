import { RaitonCommand } from "../core/command.ts";
import { CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print, silenceStdout } from "../bin/cli-output.ts";
import { CancelledError, canPrompt, confirmAction, promptInput, promptSelect, withSpinner } from "../bin/cli-ui.ts";
import { loadProject } from "../bin/project-utils.ts";
import { QueueManager } from "../core/queues/manager.ts";

interface CommonOptions {
    json?: boolean;
}

interface ConfirmOptions extends CommonOptions {
    yes?: boolean;
}

interface WorkOptions extends CommonOptions {
    once?: boolean;
    timeout?: string;
}

export default class QueueCommand extends RaitonCommand {
    public readonly name = "queue";
    public readonly description = "Inspect and operate Bull/BullMQ job queues";

    public register(): void {
        const command = this.cli.command("queue").description(this.description);

        command
            .command("list")
            .description("List queues and processors")
            .option("--json", "JSON output")
            .action((options: CommonOptions) => this.list(options).catch((error) => fail(error, options.json)));

        command
            .command("inspect [queue]")
            .description("Inspect a queue")
            .option("--status <status>", "Filter by status")
            .option("--json", "JSON output")
            .action((queue: string | undefined, options: CommonOptions & { status?: string }) =>
                this.inspect(queue, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("counts [queue]")
            .description("Show job counts for a queue")
            .option("--json", "JSON output")
            .action((queue: string | undefined, options: CommonOptions) =>
                this.counts(queue, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("retry [queue] [id]")
            .description("Retry a failed job")
            .option("--json", "JSON output")
            .action((queue: string | undefined, id: string | undefined, options: CommonOptions) =>
                this.retry(queue, id, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("remove [queue] [id]")
            .description("Remove a job")
            .option("--yes", "Confirm removal")
            .option("--json", "JSON output")
            .action((queue: string | undefined, id: string | undefined, options: ConfirmOptions) =>
                this.remove(queue, id, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("pause [queue]")
            .description("Pause a queue")
            .option("--json", "JSON output")
            .action((queue: string | undefined, options: CommonOptions) =>
                this.pause(queue, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("resume [queue]")
            .description("Resume a queue")
            .option("--json", "JSON output")
            .action((queue: string | undefined, options: CommonOptions) =>
                this.resume(queue, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("drain [queue]")
            .description("Remove waiting jobs")
            .option("--yes", "Confirm drain")
            .option("--json", "JSON output")
            .action((queue: string | undefined, options: ConfirmOptions) =>
                this.drain(queue, options).catch((error) => fail(error, options.json)),
            );

        command
            .command("work [queue]")
            .description("Start queue workers")
            .option("--once", "Process once then exit")
            .option("--timeout <ms>", "Stop after a delay")
            .option("--json", "JSON output")
            .action((queue: string | undefined, options: WorkOptions) =>
                this.work(queue, options).catch((error) => fail(error, options.json)),
            );
    }

    private async manager(json?: boolean) {
        return withSpinner(
            "Connecting to the queue backend...",
            async () => {
                await loadProject(this.workdir, json);
                const manager = QueueManager.current;
                await manager.configureFromProject(true);
                return manager;
            },
            { json, successText: "Queue backend ready." },
        );
    }

    /** Ask for the queue when it was omitted from the command line. */
    private async resolveQueue(
        queue: string | undefined,
        options: CommonOptions,
        action: string,
        command = action,
    ): Promise<string> {
        if (queue) return queue;
        if (!canPrompt(options)) {
            throw new CliError(`Missing queue name`, {
                code: "MISSING_ARGUMENT",
                hint: `Pass a queue name, for example \`raiton queue ${command} emails\`.`,
                exitCode: ExitCode.USAGE,
            });
        }

        const { manifest } = await loadProject(this.workdir, false);
        const queues = manifest.queues?.queues ?? {};
        const names = Object.keys(queues);
        if (!names.length) {
            throw new CliError("No queue declared in the project", {
                code: "QUEUE_NOT_FOUND",
                hint: "Declare a queue in raiton.config.ts, then retry.",
                exitCode: ExitCode.PREREQUISITE_MISSING,
            });
        }

        return promptSelect({
            message: `Which queue do you want to ${action}?`,
            choices: names.map((name) => ({
                name,
                value: name,
                description: `${(queues as any)[name]?.concurrency ?? 1} worker(s)`,
            })),
            json: options.json,
        });
    }

    private async resolveJob(
        queue: string | undefined,
        id: string | undefined,
        options: CommonOptions,
        action: string,
    ): Promise<{ queue: string; id: string }> {
        let queueInput = queue;
        let jobId = id;

        // With `[queue] [id]`, a single value could be either. Prefer a declared
        // queue name; otherwise treat it as the job id and prompt for the queue.
        if (!jobId && queueInput && canPrompt(options)) {
            const { manifest } = await loadProject(this.workdir, false);
            const knownQueues = Object.keys(manifest.queues?.queues ?? {});
            if (!knownQueues.includes(queueInput)) {
                jobId = queueInput;
                queueInput = undefined;
            }
        }

        if (!jobId && !canPrompt(options)) {
            throw new CliError("Missing job id", {
                code: "MISSING_ARGUMENT",
                hint: `Pass the queue and job id, for example \`raiton queue ${action} emails 42\`.`,
                exitCode: ExitCode.USAGE,
            });
        }

        const resolvedQueue = await this.resolveQueue(queueInput, options, action);
        const resolvedId =
            jobId ??
            (await promptInput({
                message: `Job id to ${action}`,
                validate: (value) => value.trim().length > 0 || "A job id is required.",
                json: options.json,
            }));
        return { queue: resolvedQueue, id: resolvedId };
    }

    private async list(options: CommonOptions): Promise<void> {
        const { manifest } = await loadProject(this.workdir, options.json);
        const queues = manifest.queues ?? { enabled: false, queues: {}, processors: [], env: [] };
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, ...queues };
        if (options.json) {
            print(payload, true);
            return;
        }
        print(`Queues: ${queues.enabled ? "enabled" : "disabled"} (${queues.backend})`);
        for (const [name, config] of Object.entries(queues.queues)) {
            const processor = queues.processors.find((entry) => entry.queue === name);
            print(
                `  ${name} · concurrency=${(config as any).concurrency ?? 1} · processor=${processor?.name ?? "none"}`,
            );
        }
        if (!Object.keys(queues.queues).length) print("No queue declared.");
    }

    private async inspect(queueInput: string | undefined, options: CommonOptions & { status?: string }): Promise<void> {
        const queue = await this.resolveQueue(queueInput, options, "inspect");
        const manager = await this.manager(options.json);
        const jobs = await manager.service(queue).list(options.status as any);
        const payload = {
            schemaVersion: CLI_JSON_SCHEMA_VERSION,
            queue,
            jobs: jobs.map((job) => ({
                id: job.id,
                name: job.name,
                status: job.status,
                attempts: job.attemptsMade,
                timestamp: job.timestamp,
                failedReason: job.failedReason,
            })),
        };
        if (options.json) print(payload, true);
        else
            for (const job of payload.jobs) print(`  ${job.id} ${job.name} · ${job.status} · attempts=${job.attempts}`);
    }

    private async counts(queueInput: string | undefined, options: CommonOptions): Promise<void> {
        const queue = await this.resolveQueue(queueInput, options, "count", "counts");
        const manager = await this.manager(options.json);
        const counts = await manager.service(queue).counts();
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, counts };
        if (options.json) print(payload, true);
        else print(JSON.stringify(counts, null, 2));
    }

    private async retry(
        queueInput: string | undefined,
        idInput: string | undefined,
        options: CommonOptions,
    ): Promise<void> {
        const { queue, id } = await this.resolveJob(queueInput, idInput, options, "retry");
        const manager = await this.manager(options.json);
        const retried = await manager.service(queue).retry(id);
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, id, retried };
        if (options.json) print(payload, true);
        else print(retried ? `Job ${id} queued for retry.` : `Job ${id} cannot be retried.`);
        if (!retried) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }

    private async confirm(options: ConfirmOptions, action: string, message: string): Promise<void> {
        const confirmed = await confirmAction({
            action,
            message,
            yes: options.yes,
            json: options.json,
        });
        if (!confirmed) throw new CancelledError();
    }

    private async remove(
        queueInput: string | undefined,
        idInput: string | undefined,
        options: ConfirmOptions,
    ): Promise<void> {
        const { queue, id } = await this.resolveJob(queueInput, idInput, options, "remove");
        await this.confirm(options, "remove this job", `Remove job ${id} from queue ${queue}?`);
        const manager = await this.manager(options.json);
        const removed = await manager.service(queue).remove(id);
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, id, removed };
        if (options.json) print(payload, true);
        else print(removed ? `Job ${id} removed from ${queue}.` : `Job ${id} could not be removed.`);
    }

    private async pause(queueInput: string | undefined, options: CommonOptions): Promise<void> {
        const queue = await this.resolveQueue(queueInput, options, "pause");
        const manager = await this.manager(options.json);
        await manager.service(queue).pause();
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, status: "paused" };
        if (options.json) print(payload, true);
        else print(`Queue ${queue} paused.`);
    }

    private async resume(queueInput: string | undefined, options: CommonOptions): Promise<void> {
        const queue = await this.resolveQueue(queueInput, options, "resume");
        const manager = await this.manager(options.json);
        await manager.service(queue).resume();
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, status: "resumed" };
        if (options.json) print(payload, true);
        else print(`Queue ${queue} resumed.`);
    }

    private async drain(queueInput: string | undefined, options: ConfirmOptions): Promise<void> {
        const queue = await this.resolveQueue(queueInput, options, "drain");
        await this.confirm(options, "drain this queue", `Remove every waiting job from queue ${queue}?`);
        const manager = await this.manager(options.json);
        await manager.service(queue).drain();
        const payload = { schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, status: "drained" };
        if (options.json) print(payload, true);
        else print(`Queue ${queue} drained.`);
    }

    private async work(queue: string | undefined, options: WorkOptions): Promise<void> {
        const run = async () => {
            const manager = await this.manager(options.json);
            if (!manager.enabled) {
                throw new CliError("Bull queues are disabled", {
                    code: "QUEUE_UNAVAILABLE",
                    hint: "Set bull.enabled to true in raiton.config.ts.",
                    exitCode: ExitCode.PREREQUISITE_MISSING,
                });
            }
            await withSpinner("Starting queue workers...", () => manager.start(), {
                json: options.json,
                successText: "Queue workers started.",
            });
            const timeout = options.timeout ? Math.max(0, Number(options.timeout)) : 0;
            if (options.once) {
                await new Promise((resolve) => setTimeout(resolve, timeout || 1000));
            } else if (timeout) {
                await new Promise((resolve) => setTimeout(resolve, timeout));
            } else {
                await new Promise((resolve) => {
                    process.once("SIGINT", resolve);
                    process.once("SIGTERM", resolve);
                });
            }
            await manager.stop();
            return { status: "stopped", queue: queue ?? "*" };
        };
        const result = options.json ? await silenceStdout(run) : await run();
        print({ schemaVersion: CLI_JSON_SCHEMA_VERSION, ...result }, options.json ?? false);
    }
}

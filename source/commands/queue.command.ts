import {RaitonCommand} from "../core/command.ts";
import {CLI_JSON_SCHEMA_VERSION, CliError, ExitCode, fail, print, silenceStdout} from "../bin/cli-output.ts";
import {loadProject} from "../bin/project-utils.ts";
import {QueueManager} from "../core/queues/manager.ts";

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

        command.command("list").description("List queues and processors").option("--json", "JSON output")
            .action((options: CommonOptions) => this.list(options).catch(error => fail(error, options.json)));

        command.command("inspect <queue>").description("Inspect a queue").option("--status <status>", "Filter by status").option("--json", "JSON output")
            .action((queue: string, options: CommonOptions & {status?: string}) => this.inspect(queue, options).catch(error => fail(error, options.json)));

        command.command("counts <queue>").description("Show job counts for a queue").option("--json", "JSON output")
            .action((queue: string, options: CommonOptions) => this.counts(queue, options).catch(error => fail(error, options.json)));

        command.command("retry <queue> <id>").description("Retry a failed job").option("--json", "JSON output")
            .action((queue: string, id: string, options: CommonOptions) => this.retry(queue, id, options).catch(error => fail(error, options.json)));

        command.command("remove <queue> <id>").description("Remove a job").option("--yes", "Confirm removal").option("--json", "JSON output")
            .action((queue: string, id: string, options: ConfirmOptions) => this.remove(queue, id, options).catch(error => fail(error, options.json)));

        command.command("pause <queue>").description("Pause a queue").option("--json", "JSON output")
            .action((queue: string, options: CommonOptions) => this.pause(queue, options).catch(error => fail(error, options.json)));

        command.command("resume <queue>").description("Resume a queue").option("--json", "JSON output")
            .action((queue: string, options: CommonOptions) => this.resume(queue, options).catch(error => fail(error, options.json)));

        command.command("drain <queue>").description("Remove waiting jobs").option("--yes", "Confirm drain").option("--json", "JSON output")
            .action((queue: string, options: ConfirmOptions) => this.drain(queue, options).catch(error => fail(error, options.json)));

        command.command("work [queue]").description("Start queue workers").option("--once", "Process once then exit").option("--timeout <ms>", "Stop after a delay").option("--json", "JSON output")
            .action((queue: string | undefined, options: WorkOptions) => this.work(queue, options).catch(error => fail(error, options.json)));
    }

    private async manager(json?: boolean) {
        await loadProject(this.workdir, json);
        const manager = QueueManager.current;
        await manager.configureFromProject(true);
        return manager;
    }

    private async list(options: CommonOptions): Promise<void> {
        const {manifest} = await loadProject(this.workdir, options.json);
        const queues = manifest.queues ?? {enabled: false, queues: {}, processors: [], env: []};
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, ...queues};
        if (options.json) {
            print(payload, true);
            return;
        }
        print(`Queues: ${queues.enabled ? "enabled" : "disabled"} (${queues.backend})`);
        for (const [name, config] of Object.entries(queues.queues)) {
            const processor = queues.processors.find(entry => entry.queue === name);
            print(`  ${name} · concurrency=${(config as any).concurrency ?? 1} · processor=${processor?.name ?? "none"}`);
        }
        if (!Object.keys(queues.queues).length) print("No queue declared.");
    }

    private async inspect(queue: string, options: CommonOptions & {status?: string}): Promise<void> {
        const manager = await this.manager(options.json);
        const jobs = await manager.service(queue).list(options.status as any);
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, jobs: jobs.map(job => ({
            id: job.id,
            name: job.name,
            status: job.status,
            attempts: job.attemptsMade,
            timestamp: job.timestamp,
            failedReason: job.failedReason,
        }))};
        if (options.json) print(payload, true);
        else for (const job of payload.jobs) print(`  ${job.id} ${job.name} · ${job.status} · attempts=${job.attempts}`);
    }

    private async counts(queue: string, options: CommonOptions): Promise<void> {
        const manager = await this.manager(options.json);
        const counts = await manager.service(queue).counts();
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, counts};
        if (options.json) print(payload, true);
        else print(JSON.stringify(counts, null, 2));
    }

    private async retry(queue: string, id: string, options: CommonOptions): Promise<void> {
        const manager = await this.manager(options.json);
        const retried = await manager.service(queue).retry(id);
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, id, retried};
        if (options.json) print(payload, true);
        else print(retried ? `Job ${id} queued for retry.` : `Job ${id} cannot be retried.`);
        if (!retried) process.exitCode = ExitCode.DIAGNOSTIC_FAILED;
    }

    private confirm(options: ConfirmOptions, action: string): void {
        if (!options.yes) {
            throw new CliError(`Refusing to ${action} without --yes`, {
                code: "CONFIRMATION_REQUIRED",
                hint: `Pass --yes to confirm the ${action}.`,
                exitCode: ExitCode.USAGE,
            });
        }
    }

    private async remove(queue: string, id: string, options: ConfirmOptions): Promise<void> {
        this.confirm(options, "remove this job");
        const manager = await this.manager(options.json);
        const removed = await manager.service(queue).remove(id);
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, id, removed};
        print(payload, options.json ?? false);
    }

    private async pause(queue: string, options: CommonOptions): Promise<void> {
        const manager = await this.manager(options.json);
        await manager.service(queue).pause();
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, status: "paused"};
        print(payload, options.json ?? false);
    }

    private async resume(queue: string, options: CommonOptions): Promise<void> {
        const manager = await this.manager(options.json);
        await manager.service(queue).resume();
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, status: "resumed"};
        print(payload, options.json ?? false);
    }

    private async drain(queue: string, options: ConfirmOptions): Promise<void> {
        this.confirm(options, "drain this queue");
        const manager = await this.manager(options.json);
        await manager.service(queue).drain();
        const payload = {schemaVersion: CLI_JSON_SCHEMA_VERSION, queue, status: "drained"};
        print(payload, options.json ?? false);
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
            await manager.start();
            const timeout = options.timeout ? Math.max(0, Number(options.timeout)) : 0;
            if (options.once) {
                await new Promise(resolve => setTimeout(resolve, timeout || 1000));
            } else if (timeout) {
                await new Promise(resolve => setTimeout(resolve, timeout));
            } else {
                await new Promise(resolve => {
                    process.once("SIGINT", resolve);
                    process.once("SIGTERM", resolve);
                });
            }
            await manager.stop();
            return {status: "stopped", queue: queue ?? "*"};
        };
        const result = options.json ? await silenceStdout(run) : await run();
        print({schemaVersion: CLI_JSON_SCHEMA_VERSION, ...result}, options.json ?? false);
    }
}

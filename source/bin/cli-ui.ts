import { CliError, ExitCode, isInteractive } from "./cli-output.ts";

/**
 * Shared interactive layer for the CLI.
 *
 * Every prompt is opt-in: `--json`, `--yes`, a non-TTY stdin or
 * `RAITON_NO_INTERACTIVE=1` keep the command fully scriptable. Prompts are
 * loaded lazily so machine-readable commands never pay for `inquirer`, and a
 * tiny readline fallback keeps Bun, Node.js and Deno usable when the module
 * cannot be resolved.
 */

export interface InteractionOptions {
    /** Machine-readable mode: never prompt, never animate. */
    json?: boolean;
    /** Explicit non-interactive confirmation (accept destructive actions). */
    yes?: boolean;
}

export interface PromptChoice<T = string> {
    name: string;
    value: T;
    description?: string;
    disabled?: boolean | string;
}

export interface InputPromptOptions extends InteractionOptions {
    message: string;
    default?: string;
    placeholder?: string;
    validate?: (value: string) => true | string;
}

export interface SelectPromptOptions<T = string> extends InteractionOptions {
    message: string;
    choices: PromptChoice<T>[];
    default?: T;
    pageSize?: number;
}

export interface ConfirmPromptOptions extends InteractionOptions {
    message: string;
    default?: boolean;
}

export interface ConfirmActionOptions extends InteractionOptions {
    /** Human-readable action used in error hints, e.g. "remove this job". */
    action: string;
    message?: string;
    default?: boolean;
}

export interface OverwritePromptOptions extends InteractionOptions {
    file: string;
    force?: boolean;
    dryRun?: boolean;
}

/** An operation the user declined in an interactive prompt. */
export class CancelledError extends CliError {
    constructor(message = "Operation cancelled.") {
        super(message, {
            code: "CANCELLED",
            hint: "No changes were made.",
            exitCode: ExitCode.SUCCESS,
        });
        this.name = "CancelledError";
    }
}

function noInteractiveEnv(): boolean {
    return process.env.RAITON_NO_INTERACTIVE === "1" || process.env.RAITON_NO_TTY === "1" || process.env.CI === "true";
}

/**
 * Whether a command may ask questions. `--json` and `--yes` always disable
 * prompts so automation stays deterministic.
 */
export function canPrompt(options: InteractionOptions = {}): boolean {
    if (options.json || options.yes) return false;
    if (noInteractiveEnv()) return false;
    return isInteractive();
}

function isPromptCancellation(error: unknown): boolean {
    const name = (error as any)?.name;
    return name === "ExitPromptError" || name === "AbortPromptError" || name === "AbortError";
}

type ReadlineInterface = { question(query: string): Promise<string>; close(): void };

async function withReadline<T>(callable: (readline: ReadlineInterface) => Promise<T>): Promise<T> {
    const { createInterface } = await import("node:readline/promises");
    const readline = createInterface({ input: process.stdin, output: process.stderr });
    try {
        return await callable(readline);
    } finally {
        readline.close();
    }
}

type InquirerModule = typeof import("inquirer");
let inquirerModule: InquirerModule | null | undefined;

async function loadInquirer(): Promise<InquirerModule | null> {
    if (inquirerModule !== undefined) return inquirerModule;
    try {
        inquirerModule = await import("inquirer");
    } catch {
        inquirerModule = null;
    }
    return inquirerModule;
}

function normalizeChoices<T>(choices: PromptChoice<T>[]): PromptChoice<T>[] {
    const enabled = choices.filter((choice) => !choice.disabled);
    if (!enabled.length) {
        throw new CliError("No choice is available for this prompt", {
            code: "PROMPT_UNAVAILABLE",
            hint: "Provide the missing value with a command option.",
            exitCode: ExitCode.USAGE,
        });
    }
    return choices;
}

/** Ask for a free-form value; falls back to readline when inquirer is absent. */
export async function promptInput(options: InputPromptOptions): Promise<string> {
    if (!canPrompt(options)) {
        if (options.default !== undefined) return options.default;
        throw new CliError(options.message, {
            code: "MISSING_OPTION",
            hint: "Provide the missing value on the command line.",
            exitCode: ExitCode.USAGE,
        });
    }

    const inquirer = await loadInquirer();
    if (inquirer) {
        try {
            const answers = (await inquirer.default.prompt([
                {
                    type: "input",
                    name: "value",
                    message: options.message,
                    default: options.default,
                    ...(options.placeholder ? { placeholder: options.placeholder } : {}),
                    ...(options.validate
                        ? {
                              validate: (value: string) => {
                                  const result = options.validate!(String(value ?? ""));
                                  return result === true ? true : result;
                              },
                          }
                        : {}),
                },
            ] as any)) as Record<string, unknown>;
            return String(answers.value ?? "").trim();
        } catch (error) {
            if (isPromptCancellation(error)) throw new CancelledError();
            throw error;
        }
    }

    return withReadline(async (readline) => {
        while (true) {
            const suffix = options.default !== undefined ? ` [${options.default}]` : "";
            const answer = (await readline.question(`${options.message}${suffix}: `)).trim();
            const value = answer || options.default || "";
            const validation = options.validate ? options.validate(value) : true;
            if (validation === true) return value;
            process.stderr.write(`${validation}\n`);
        }
    });
}

/** Propose a fixed set of choices with arrow-key navigation in a TTY. */
export async function promptSelect<T = string>(options: SelectPromptOptions<T>): Promise<T> {
    const choices = normalizeChoices(options.choices);
    if (!canPrompt(options)) {
        if (options.default !== undefined) return options.default;
        throw new CliError(options.message, {
            code: "MISSING_OPTION",
            hint: "Provide the missing value on the command line.",
            exitCode: ExitCode.USAGE,
        });
    }

    const inquirer = await loadInquirer();
    if (inquirer) {
        try {
            const answers = (await inquirer.default.prompt([
                {
                    type: "select",
                    name: "value",
                    message: options.message,
                    choices: choices.map((choice) => ({
                        name: choice.name,
                        value: choice.value,
                        ...(choice.description ? { description: choice.description } : {}),
                    })),
                    default: options.default,
                    pageSize: options.pageSize,
                },
            ] as any)) as Record<string, unknown>;
            return answers.value as T;
        } catch (error) {
            if (isPromptCancellation(error)) throw new CancelledError();
            throw error;
        }
    }

    return withReadline(async (readline) => {
        const selectable = choices.filter((choice) => !choice.disabled);
        process.stderr.write(`${options.message}\n`);
        selectable.forEach((choice, index) => {
            const suffix = choice.description ? ` — ${choice.description}` : "";
            process.stderr.write(`  ${index + 1}. ${choice.name}${suffix}\n`);
        });
        const defaultIndex = Math.max(
            0,
            selectable.findIndex((choice) => choice.value === options.default),
        );
        while (true) {
            const answer = (await readline.question(`Choose [1-${selectable.length}] (${defaultIndex + 1}): `)).trim();
            if (!answer) return selectable[defaultIndex].value;
            const asIndex = Number(answer);
            if (Number.isInteger(asIndex) && asIndex >= 1 && asIndex <= selectable.length) {
                return selectable[asIndex - 1].value;
            }
            const direct = selectable.find((choice) => String(choice.value) === answer);
            if (direct) return direct.value;
            process.stderr.write(`Invalid choice "${answer}".\n`);
        }
    });
}

/** Yes/no question used for confirmations. Defaults to "no" unless stated. */
export async function promptConfirm(options: ConfirmPromptOptions): Promise<boolean> {
    const fallback = options.default ?? false;
    if (!canPrompt(options)) return fallback;

    const inquirer = await loadInquirer();
    if (inquirer) {
        try {
            const answers = (await inquirer.default.prompt([
                {
                    type: "confirm",
                    name: "value",
                    message: options.message,
                    default: fallback,
                },
            ] as any)) as Record<string, unknown>;
            return Boolean(answers.value);
        } catch (error) {
            if (isPromptCancellation(error)) return false;
            throw error;
        }
    }

    return withReadline(async (readline) => {
        while (true) {
            const answer = (await readline.question(`${options.message} ${fallback ? "[Y/n]" : "[y/N]"} `)).trim();
            if (!answer) return fallback;
            if (/^y(es)?$/i.test(answer)) return true;
            if (/^n(o)?$/i.test(answer)) return false;
            process.stderr.write("Answer yes or no.\n");
        }
    });
}

/**
 * Confirmation guard for destructive commands. `--yes` confirms silently and
 * non-interactive runs keep the historical `CONFIRMATION_REQUIRED` error.
 */
export async function confirmAction(options: ConfirmActionOptions): Promise<boolean> {
    if (options.yes) return true;
    if (!canPrompt(options)) {
        throw new CliError(`Refusing to ${options.action} without --yes`, {
            code: "CONFIRMATION_REQUIRED",
            hint: `Pass --yes to confirm the ${options.action}.`,
            exitCode: ExitCode.USAGE,
        });
    }
    return promptConfirm({
        message: options.message ?? `Are you sure you want to ${options.action}?`,
        default: options.default ?? false,
        json: options.json,
    });
}

/**
 * Interactive overwrite guard used by generators. Returns `true` when the
 * caller may write (no conflict, `--force`, dry-run or user consent) and
 * `false` when the user declined.
 */
export async function confirmOverwrite(options: OverwritePromptOptions): Promise<boolean> {
    if (options.force || options.dryRun) return true;
    if (!canPrompt(options)) return false;
    return promptConfirm({
        message: `Overwrite existing file ${options.file}?`,
        default: false,
        json: options.json,
    });
}

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function supportsAnimation(options: InteractionOptions = {}): boolean {
    if (options.json) return false;
    if (process.env.RAITON_NO_SPINNER === "1") return false;
    return Boolean((process.stderr as any)?.isTTY);
}

function clearLine(): void {
    process.stderr.write("\r\x1b[2K");
}

let activeSpinners = 0;

export interface Spinner {
    start(): void;
    update(text: string): void;
    succeed(text?: string): void;
    fail(text?: string): void;
    stop(): void;
}

/**
 * Minimal stderr spinner. It is a no-op when stderr is not a TTY or when the
 * command runs with `--json`, so it can be used unconditionally.
 */
export function createSpinner(text: string, options: InteractionOptions = {}): Spinner {
    const enabled = supportsAnimation(options);
    let current = text;
    let frame = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    let running = false;
    let ownsSlot = false;

    const render = () => {
        if (!enabled || !running) return;
        clearLine();
        process.stderr.write(`${SPINNER_FRAMES[frame % SPINNER_FRAMES.length]} ${current}`);
        frame += 1;
    };

    const finish = (symbol: string, message?: string) => {
        if (!running) return;
        running = false;
        if (timer) clearInterval(timer);
        timer = undefined;
        if (enabled) {
            clearLine();
            process.stderr.write(`${symbol} ${message ?? current}\n`);
        }
        if (ownsSlot) {
            activeSpinners = Math.max(0, activeSpinners - 1);
            ownsSlot = false;
        }
    };

    return {
        start() {
            if (running || !enabled) return;
            running = true;
            ownsSlot = true;
            activeSpinners += 1;
            render();
            timer = setInterval(render, 80);
            if (typeof (timer as any)?.unref === "function") (timer as any).unref();
        },
        update(value: string) {
            current = value;
            render();
        },
        succeed(message?: string) {
            finish("✔", message);
        },
        fail(message?: string) {
            finish("✖", message);
        },
        stop() {
            finish("", current);
        },
    };
}

/**
 * Run a task behind a spinner. Nested calls are flattened so `loadProject()`
 * can animate on its own without fighting an outer command spinner.
 */
export async function withSpinner<T>(
    text: string,
    task: () => Promise<T> | T,
    options: InteractionOptions & { successText?: string; failText?: string } = {},
): Promise<T> {
    const enabled = supportsAnimation(options) && activeSpinners === 0;
    if (!enabled) return task();

    const spinner = createSpinner(text, options);
    spinner.start();
    try {
        const result = await task();
        spinner.succeed(options.successText);
        return result;
    } catch (error) {
        spinner.fail(options.failText);
        throw error;
    }
}

export interface ProgressBarOptions extends InteractionOptions {
    total: number;
    label?: string;
    width?: number;
}

export interface ProgressBar {
    increment(value?: number, label?: string): void;
    update(value: number, label?: string): void;
    stop(label?: string): void;
}

/**
 * Simple stderr progress bar for batch work (verification, imports, ...).
 * Updates are throttled and the bar is disabled outside a TTY.
 */
export function createProgressBar(options: ProgressBarOptions): ProgressBar {
    const enabled = supportsAnimation(options) && options.total > 0;
    const width = Math.max(10, options.width ?? 24);
    const total = Math.max(1, options.total);
    let current = 0;
    let label = options.label ?? "";
    let lastPercent = -1;
    let stopped = false;

    const render = (force = false) => {
        if (!enabled || stopped) return;
        const ratio = Math.min(1, current / total);
        const percent = Math.floor(ratio * 100);
        if (!force && percent === lastPercent) return;
        lastPercent = percent;
        const filled = Math.round(ratio * width);
        const bar = `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
        clearLine();
        process.stderr.write(`${bar} ${String(percent).padStart(3)}% ${current}/${total}${label ? ` ${label}` : ""}`);
    };

    return {
        increment(value = 1, nextLabel?: string) {
            if (nextLabel) label = nextLabel;
            current = Math.min(total, current + value);
            render();
        },
        update(value: number, nextLabel?: string) {
            if (nextLabel) label = nextLabel;
            current = Math.min(total, Math.max(0, value));
            render();
        },
        stop(nextLabel?: string) {
            if (stopped) return;
            if (nextLabel) label = nextLabel;
            render(true);
            stopped = true;
            if (enabled) process.stderr.write("\n");
        },
    };
}

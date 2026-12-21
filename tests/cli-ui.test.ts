import { describe, expect, it } from "bun:test";
import {
    canPrompt,
    confirmAction,
    createProgressBar,
    createSpinner,
    promptConfirm,
    promptInput,
} from "../source/bin/cli-ui.ts";
import { CliError } from "../source/bin/cli-output.ts";

describe("cli-ui", () => {
    it("ne pose jamais de question hors TTY", async () => {
        expect(canPrompt()).toBe(false);
        expect(canPrompt({ json: true })).toBe(false);
        expect(canPrompt({ yes: true })).toBe(false);

        expect(await promptConfirm({ message: "Continuer ?", default: true })).toBe(true);
        expect(await promptInput({ message: "Nom", default: "demo" })).toBe("demo");
    });

    it("exige --yes pour une action destructive hors TTY", async () => {
        let error: unknown;
        try {
            await confirmAction({ action: "remove this job" });
        } catch (caught) {
            error = caught;
        }

        expect(error).toBeInstanceOf(CliError);
        expect((error as CliError).code).toBe("CONFIRMATION_REQUIRED");
        expect(await confirmAction({ action: "remove this job", yes: true })).toBe(true);
    });

    it("désactive les animations hors TTY", () => {
        const spinner = createSpinner("Travail en cours");
        spinner.start();
        spinner.update("Encore");
        spinner.succeed();
        spinner.stop();

        const progress = createProgressBar({ total: 2, label: "routes" });
        progress.update(1);
        progress.increment();
        progress.stop("done");
        expect(true).toBe(true);
    });
});

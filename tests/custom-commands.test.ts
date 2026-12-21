import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterAll, describe, expect, it } from "bun:test";
import { PROJECT_COMMANDS_DIRECTORY } from "../source/core/commands.ts";
import { artifactFiles } from "../source/generators/artifact.templates.ts";
import { projectFiles } from "../source/generators/project.templates.ts";

const REPO = path.resolve(import.meta.dir, "..");
const BIN = path.join(REPO, "source", "bin", "index.ts");
const roots: string[] = [];

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-custom-command-"));
    roots.push(directory);
    return directory;
}

function write(root: string, relative: string, content: string): void {
    const absolute = path.join(root, relative);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content, "utf-8");
}

/** A project shell that resolves the `raiton` package to this checkout. */
function projectWithCommand(): string {
    const root = tempDir();
    write(
        root,
        "package.json",
        JSON.stringify(
            {
                name: "custom-command-fixture",
                private: true,
                type: "module",
            },
            null,
            2,
        ),
    );
    fs.mkdirSync(path.join(root, "node_modules"), { recursive: true });
    fs.symlinkSync(REPO, path.join(root, "node_modules", "raiton"), "dir");

    const [command] = artifactFiles("command", "greet");
    write(root, command.path, command.content);
    return root;
}

function run(root: string, args: string[]) {
    const result = spawnSync(process.execPath, [BIN, ...args], {
        cwd: root,
        encoding: "utf-8",
        env: { ...process.env, NO_COLOR: "1" },
        timeout: 30_000,
    });
    return {
        status: result.status,
        stdout: result.stdout ?? "",
        stderr: result.stderr ?? "",
    };
}

describe("commandes CLI personnalisées", () => {
    afterAll(() => {
        for (const root of roots.splice(0)) {
            fs.rmSync(root, { recursive: true, force: true });
        }
    });

    it("charge et exécute les commandes de .raiton/cli/commands", () => {
        const root = projectWithCommand();

        expect(fs.existsSync(path.join(root, PROJECT_COMMANDS_DIRECTORY, "greet.command.ts"))).toBe(true);

        const result = run(root, ["greet"]);
        expect(result.stderr).not.toContain("Failed to load project command");
        expect(result.status).toBe(0);
        expect(result.stdout).toContain("greet command executed");
    });

    it("charge les packages listés dans main.console.ts et leurs personnalisations", () => {
        const root = projectWithCommand();

        write(
            root,
            "main.console.ts",
            `import {defineCli} from "raiton/core"

export default defineCli({
  packages: ["@acme/tools"],
})
`,
        );
        write(
            root,
            "node_modules/@acme/tools/package.json",
            JSON.stringify(
                {
                    name: "@acme/tools",
                    version: "1.0.0",
                    type: "module",
                },
                null,
                2,
            ),
        );
        write(
            root,
            "node_modules/@acme/tools/main.console.ts",
            `import {defineCli, RaitonCommand} from "raiton/core"

class PackageCommand extends RaitonCommand {
  public readonly name = "package:hello"
  public readonly description = "Package command"

  public register(): void {
    this.cli.command(this.name).action(() => this.run())
  }

  private async run(): Promise<void> {
    console.log("package command executed")
  }
}

export default defineCli({
  commands: [PackageCommand],
  setup(context) {
    context.cli.command("package:setup").action(() => console.log("package setup executed"))
  },
})
`,
        );

        const command = run(root, ["package:hello"]);
        expect(command.stderr).not.toContain("Failed to load CLI package");
        expect(command.status).toBe(0);
        expect(command.stdout).toContain("package command executed");

        const setup = run(root, ["package:setup"]);
        expect(setup.status).toBe(0);
        expect(setup.stdout).toContain("package setup executed");
    });

    it("accepte une entrée CLI explicite dans le manifeste", () => {
        const root = projectWithCommand();

        write(
            root,
            "main.console.ts",
            `import {defineCli} from "raiton/core"

export default defineCli({
  packages: {
    "@acme/custom": {entry: "./cli/custom.ts"},
  },
})
`,
        );
        write(
            root,
            "node_modules/@acme/custom/package.json",
            JSON.stringify(
                {
                    name: "@acme/custom",
                    version: "1.0.0",
                    type: "module",
                },
                null,
                2,
            ),
        );
        write(
            root,
            "node_modules/@acme/custom/cli/custom.ts",
            `import {defineCli} from "raiton/core"

export default defineCli({
  commands: [{
    name: "custom:entry",
    run: () => console.log("custom entry executed"),
  }],
})
`,
        );

        const result = run(root, ["custom:entry"]);
        expect(result.status).toBe(0);
        expect(result.stdout).toContain("custom entry executed");
    });

    it("garde les commandes du framework disponibles en présence d'une commande projet", () => {
        const root = projectWithCommand();
        const result = run(root, ["--help"]);

        expect(result.status).toBe(0);
        expect(result.stdout).toContain("generate");
        expect(result.stdout).toContain("greet");
    });

    it("génère un squelette de commande dans le dossier versionné", () => {
        const files = artifactFiles("command", "seed");
        expect(files.map((file) => file.path)).toEqual([".raiton/cli/commands/seed.command.ts"]);
        expect(files[0].content).toContain('from "raiton/core"');
        expect(files[0].content).toContain("extends RaitonCommand");
        expect(() => new Bun.Transpiler({ loader: "ts" }).transformSync(files[0].content)).not.toThrow();
    });

    it("ignore la sortie de build mais versionne .raiton/cli", () => {
        const files = projectFiles({ name: "custom-cli", template: "minimal", runtime: "bun" });
        const gitignore = files.find((file) => file.path === ".gitignore")!;
        expect(gitignore.content).toContain(".raiton/*");
        expect(gitignore.content).toContain("!.raiton/cli/");
        expect(files.map((file) => file.path)).toContain(".raiton/cli/commands/.gitkeep");
        expect(files.map((file) => file.path)).toContain("main.console.ts");

        const tsconfig = JSON.parse(files.find((file) => file.path === "tsconfig.json")!.content);
        expect(tsconfig.include).toContain(".raiton/cli/commands");
        expect(tsconfig.include).toContain("main.console.ts");
        expect(tsconfig.exclude).toContain(".raiton/server");
    });

    it("git vérifie que .raiton/cli est suivi et que .raiton/server est ignoré", () => {
        const git = spawnSync("git", ["--version"], { encoding: "utf-8" });
        if (git.status !== 0) return;

        const root = tempDir();
        write(root, ".gitignore", "node_modules\n.raiton/*\n!.raiton/cli/\nbuild\n.env\n");
        write(root, ".raiton/cli/commands/seed.command.ts", "export default {}\n");
        write(root, ".raiton/server/main.mjs", "export default 1\n");
        expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);

        const tracked = spawnSync("git", ["check-ignore", "-q", ".raiton/cli/commands/seed.command.ts"], { cwd: root });
        expect(tracked.status).toBe(1);

        const ignored = spawnSync("git", ["check-ignore", "-q", ".raiton/server/main.mjs"], { cwd: root });
        expect(ignored.status).toBe(0);
    });

    it("doctor signale et répare un .gitignore qui ignore tout .raiton", () => {
        const root = projectWithCommand();
        write(root, ".gitignore", "node_modules\n.raiton\nbuild\n.env\n");

        const report = run(root, ["doctor", "--json"]);
        const payload = JSON.parse(report.stdout);
        expect(payload.issues.some((issue: any) => issue.code === "CLI_NOT_VERSIONED")).toBe(true);

        const repaired = run(root, ["doctor", "--fix", "--json"]);
        expect(JSON.parse(repaired.stdout).fixed).toContain(".gitignore");

        const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf-8");
        expect(gitignore).toContain(".raiton/*");
        expect(gitignore).toContain("!.raiton/cli/");
        expect(gitignore).not.toMatch(/^\.raiton$/m);
    });
});

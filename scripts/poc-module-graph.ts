/**
 * Experimental POC for Bun.ModuleGraph (spec 012 FR-062 / T119).
 *
 * This script is intentionally isolated from Raiton's public API. Bun.ModuleGraph
 * is experimental and is NOT a security sandbox: imported modules run with the
 * same privileges as the host process. It must never be used as an isolation
 * boundary or enabled by default.
 *
 * Usage: bun run scripts/poc-module-graph.ts [entry]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NOT_SANDBOX_NOTICE =
    "Bun.ModuleGraph is experimental and is NOT a security sandbox. " +
    "Modules run with host privileges; do not use it for untrusted code.";

async function main() {
    const ModuleGraph = (globalThis as any).Bun?.ModuleGraph;
    if (typeof ModuleGraph !== "function") {
        console.log(
            JSON.stringify(
                {
                    available: false,
                    experimental: true,
                    sandbox: false,
                    notice: NOT_SANDBOX_NOTICE,
                    message: "Bun.ModuleGraph is unavailable in this runtime (Bun >= 1.5 required).",
                },
                null,
                2,
            ),
        );
        return 0;
    }

    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-module-graph-"));
    try {
        const entry = path.resolve(process.argv[2] ?? path.join(temporary, "entry.ts"));
        if (!process.argv[2]) {
            fs.writeFileSync(
                entry,
                [
                    "export const answer = 42;",
                    "export function greet(name: string) { return `hello ${name}`; }",
                    "",
                ].join("\n"),
                "utf-8",
            );
        }

        const graph = new ModuleGraph({
            entrypoints: [entry],
            root: path.dirname(entry),
        });
        const imported = await graph.import(entry);
        const runResult = typeof graph.run === "function" ? await graph.run(() => imported?.answer ?? null) : undefined;
        await graph.dispose?.();

        console.log(
            JSON.stringify(
                {
                    available: true,
                    experimental: true,
                    sandbox: false,
                    notice: NOT_SANDBOX_NOTICE,
                    entry: path.relative(process.cwd(), entry),
                    importedKeys: imported && typeof imported === "object" ? Object.keys(imported) : [],
                    answer: imported?.answer,
                    greet: typeof imported?.greet === "function" ? imported.greet("raiton") : undefined,
                    runResult,
                    disposed: true,
                },
                null,
                2,
            ),
        );
        return 0;
    } finally {
        fs.rmSync(temporary, { recursive: true, force: true });
    }
}

if (import.meta.main) {
    main()
        .then((code) => process.exit(code))
        .catch((error) => {
            console.error(error?.stack ?? String(error));
            process.exit(1);
        });
}

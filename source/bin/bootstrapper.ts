import { Command } from "commander";
import pkg from "../../package.json" with { type: "json" };
import { RaitonCommands, RaitonConfig } from "../core/index.ts";
import { getPackageRoot } from "../framework/index.ts";
import { CliTools } from "./cli-tools.ts";
import { channelFromVersion, maybeNotifyUpdate } from "../core/updater/index.ts";

export default async function bootstrapper(cli: Command) {
    const appdir = getPackageRoot(import.meta.url);
    const workdir = `${CliTools.cwd || "./"}`;
    const capabilities = new RaitonCommands(cli, appdir, workdir);

    // Passive notification: reads the update cache synchronously (no network
    // delay) and schedules a detached refresh when the cache is stale.
    try {
        const currentVersion = String((pkg as any).version ?? "0.0.0");
        maybeNotifyUpdate({
            currentVersion,
            channel: channelFromVersion(currentVersion),
            argv: CliTools.argv,
        });
    } catch {
        // Updates are advisory; never block the actual command.
    }

    await RaitonConfig.sync(workdir);
    await capabilities.harvest();
    return cli.parse(CliTools.argv);
}

import type { PluginInterface } from "../../types/index.ts";
import { definePlugin } from "../../core/plugins/index.ts";
import { RaitonConfig } from "../../core/config/config.ts";
import { QueueManager } from "../../core/queues/manager.ts";
import { QueueRegistry } from "../../core/queues/registry.ts";
import { enforceAuthPolicy } from "../auth/plugin.ts";
import { HttpMethod } from "../enums/http-method.enum.ts";

function escapeHtml(value: unknown): string {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Bull Board replacement (spec 008 T026). Opt-in, protected by spec 006 and
 * never mounted in production by default.
 */
export const queueBoardPlugin = (): PluginInterface =>
    definePlugin((scope) => {
        const config = RaitonConfig.get("bull")?.board;
        if (!config?.enabled) return;
        const path = config.path ?? "/queues";

        const handler = async (context: any) => {
            const policy = {
                strategies: config.strategy ? [config.strategy] : [],
                roles: config.roles,
            };
            const allowed = await enforceAuthPolicy(context, policy);
            if (!allowed) return;
            if (
                config.developmentOnly !== false &&
                !RaitonConfig.get("develop") &&
                process.env.NODE_ENV === "production"
            ) {
                context.reply.status(404);
                return { error: true, code: "NOT_FOUND" };
            }

            const manager = QueueManager.current;
            await manager.configureFromProject();
            const rows: string[] = [];
            for (const name of QueueRegistry.queues()) {
                let counts: Record<string, number> = {};
                try {
                    counts = (await manager.service(name).counts()) as any;
                } catch {
                    counts = {};
                }
                rows.push(
                    `<tr><td>${escapeHtml(name)}</td>${["waiting", "active", "completed", "failed", "delayed"].map((status) => `<td>${escapeHtml(counts[status] ?? 0)}</td>`).join("")}</tr>`,
                );
            }
            context.reply.type("text/html");
            return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Raiton queues</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.4rem .7rem;text-align:left}</style>
</head><body><h1>Queues</h1><table><thead><tr><th>Queue</th><th>Waiting</th><th>Active</th><th>Completed</th><th>Failed</th><th>Delayed</th></tr></thead>
<tbody>${rows.join("")}</tbody></table></body></html>`;
        };
        (handler as any)._raitonInternal = true;
        scope.get(path, handler);
        scope.route(HttpMethod.POST, path, handler);
    }, "queue-board");

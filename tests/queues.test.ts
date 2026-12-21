import "reflect-metadata";
import { describe, expect, it } from "bun:test";
import { createQueueHarness } from "../source/framework/queues/testing.ts";
import { QueueRegistry } from "../source/core/queues/registry.ts";
import { MemoryJobBackend } from "../source/core/queues/memory.backend.ts";

describe("files de jobs Bull", () => {
    it("ajoute, traite et acquitte un job en mémoire", async () => {
        QueueRegistry.clear();
        const harness = createQueueHarness();
        const received: any[] = [];
        await harness.process("emails", async (job) => {
            received.push(job.data);
            return { ok: true };
        });

        const job = await harness.add("emails", "welcome", { userId: "u1" });
        expect(job.status).toBe("waiting");

        await harness.run("emails");
        expect(received).toEqual([{ userId: "u1" }]);

        const counts = await harness.counts("emails");
        expect(counts.completed).toBe(1);
    });

    it("déduplique par jobId et applique les tentatives", async () => {
        const backend = new MemoryJobBackend();
        await backend.connect();
        const first = await backend.add("q", "task", { a: 1 }, { jobId: "fixed", attempts: 2 });
        const second = await backend.add("q", "task", { a: 2 }, { jobId: "fixed", attempts: 2 });
        expect(second.id).toBe(first.id);

        const claimed = await backend.claim("q", 1);
        expect(claimed).toHaveLength(1);
        await backend.fail("q", first.id, "boom", true);
        const retried = await backend.claim("q", 1);
        expect(retried).toHaveLength(1);
        expect(retried[0].attemptsMade).toBe(2);

        await backend.fail("q", first.id, "boom", false);
        const counts = await backend.counts("q");
        expect(counts.failed).toBe(1);
    });

    it("met en pause et reprend une file", async () => {
        const backend = new MemoryJobBackend();
        await backend.connect();
        await backend.add("q", "task", {}, {});
        await backend.pause("q");
        expect(await backend.claim("q", 1)).toHaveLength(0);
        await backend.resume("q");
        expect(await backend.claim("q", 1)).toHaveLength(1);
    });

    it("expose les compteurs de file", async () => {
        QueueRegistry.clear();
        const harness = createQueueHarness();
        await harness.add("reports", "build", { id: 1 });
        const counts = await harness.counts("reports");
        expect(counts.waiting).toBe(1);
    });
});

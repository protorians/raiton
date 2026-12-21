import { describe, expect, it } from "bun:test";
import { diffStructured, diffText } from "../source/core/helpers/diff.ts";
import { allKeyed, allSettledKeyed } from "../source/core/helpers/async.ts";
import { parseVersion, versionAtLeast } from "../source/framework/runtime/capabilities.ts";

/**
 * AOT-compatible subset (spec 012 T090): no dynamic imports, no filesystem
 * discovery, no module mocking. Run with `bun test --aot`.
 */
describe("AOT-compiled tests (spec 012)", () => {
    it("runs pure helpers compiled to machine code", async () => {
        expect(parseVersion("1.5.2")).toEqual([1, 5, 2]);
        expect(versionAtLeast("1.5.0", "1.5.0")).toBe(true);
        expect(versionAtLeast("1.4.9", "1.5.0")).toBe(false);

        const diff = diffStructured("a\nb\n", "a\nc\n");
        expect(diff.equal).toBe(false);
        expect(diffText("a\nb\n", "a\nc\n")).toContain("-b");
        expect(await allKeyed({ a: Promise.resolve(1), b: Promise.resolve(2) })).toEqual({ a: 1, b: 2 });
        const settled = await allSettledKeyed({
            ok: Promise.resolve("yes"),
            bad: Promise.reject(new Error("no")),
        });
        expect(settled.ok).toEqual({ status: "fulfilled", value: "yes" });
        expect(settled.bad.status).toBe("rejected");
    });
});

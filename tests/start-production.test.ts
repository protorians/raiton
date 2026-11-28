import "reflect-metadata";
import fs from "node:fs";
import path from "node:path";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {RaitonBuilder} from "../source/core/builder.ts";
import {RaitonConfig} from "../source/core/config/config.ts";
import {Runtime} from "../source/framework/runtime/index.ts";
import {RuntimeType} from "../source/framework/enums/runtime.enum.ts";

const temporary: string[] = [];

class TestBuilder extends RaitonBuilder {
    public entries() {
        return this.artifactEntries();
    }

    public missingOutputs() {
        return this.missingArtifactOutputs();
    }

    public staleOutputs() {
        return this.hasStaleArtifacts();
    }

    public compileNow() {
        return this.compile();
    }

    public latestSource() {
        return this.latestSourceTimestamp();
    }

    public buildOutput() {
        return this.buildOutputTimestamp();
    }
}

function write(root: string, files: Record<string, string>) {
    for (const [name, content] of Object.entries(files)) {
        const filename = path.join(root, name);
        fs.mkdirSync(path.dirname(filename), {recursive: true});
        fs.writeFileSync(filename, content, "utf-8");
    }
}

function fixture(files: Record<string, string>): string {
    const root = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "raiton-start-"));
    temporary.push(root);
    write(root, files);
    return root;
}

function output(root: string, name: string): string {
    return path.join(root, ".raiton", "server", name);
}

describe("start — build de production", () => {
    beforeEach(() => {
        RaitonConfig.reset();
        RaitonConfig.current.set("rootDir", "./source");
    });

    afterEach(() => {
        RaitonConfig.reset();
        for (const root of temporary.splice(0)) {
            fs.rmSync(root, {recursive: true, force: true});
        }
    });

    it("charge l'adaptateur runtime de façon paresseuse", async () => {
        const runtime = new Runtime(RuntimeType.Node);
        expect(runtime.ready).toBe(false);

        await runtime.prepare();
        expect(runtime.ready).toBe(true);
    });

    it("compile chaque artefact conventionnel dans .raiton/server", async () => {
        const root = fixture({
            "source/main.ts": "export default async () => ({ok: true})\n",
            "source/controllers/users.controller.ts":
                "export class UsersController { list() { return [] } }\n",
            "source/services/users.service.ts":
                "export class UsersService { readonly name = 'users' }\n",
            "source/dto/user.dto.ts": "export const User = {id: 1}\n",
            "source/artifacts.bridge.ts":
                "export default {artifacts: []}\n",
        });

        const builder = new TestBuilder(root, {serve: true, hmr: false});
        await builder.prepare();

        expect(builder.entries().map(entry => entry.out).sort()).toEqual([
            "controllers/users.controller",
            "dto/user.dto",
            "services/users.service",
        ]);

        await builder.compileNow();

        expect(fs.existsSync(output(root, "main.mjs"))).toBe(true);
        expect(fs.existsSync(output(root, "artifacts.bridge.mjs"))).toBe(true);
        expect(fs.existsSync(output(root, "controllers/users.controller.mjs"))).toBe(true);
        expect(fs.existsSync(output(root, "services/users.service.mjs"))).toBe(true);
        expect(fs.existsSync(output(root, "dto/user.dto.mjs"))).toBe(true);
        expect(builder.missingOutputs()).toBe(false);
    });

    it("supprime les artefacts compilés qui n'existent plus dans les sources", async () => {
        const root = fixture({
            "source/main.ts": "export default async () => ({ok: true})\n",
            "source/controllers/users.controller.ts":
                "export class UsersController { list() { return [] } }\n",
        });

        const builder = new TestBuilder(root, {serve: true, hmr: false});
        await builder.prepare();
        await builder.compileNow();

        const legacy = output(root, "controllers/removed.controller.mjs");
        fs.mkdirSync(path.dirname(legacy), {recursive: true});
        fs.writeFileSync(legacy, "export const removed = true\n");

        await builder.compileNow();

        expect(fs.existsSync(legacy)).toBe(false);
        expect(fs.existsSync(output(root, "controllers/users.controller.mjs"))).toBe(true);
    });

    it("détecte un build plus ancien que les sources", async () => {
        const root = fixture({
            "source/main.ts": "export default async () => ({ok: true})\n",
            "source/controllers/users.controller.ts":
                "export class UsersController { list() { return [] } }\n",
        });

        const builder = new TestBuilder(root, {serve: true, hmr: false});
        await builder.prepare();
        await builder.compileNow();

        expect(builder.latestSource()).toBeLessThanOrEqual(builder.buildOutput());

        const future = new Date(Date.now() + 5_000);
        fs.utimesSync(path.join(root, "source/controllers/users.controller.ts"), future, future);

        expect(builder.latestSource()).toBeGreaterThan(builder.buildOutput());
    });

    it("signale un artefact conventionnel non encore compilé", async () => {
        const root = fixture({
            "source/main.ts": "export default async () => ({ok: true})\n",
            "source/controllers/users.controller.ts":
                "export class UsersController { list() { return [] } }\n",
        });

        const builder = new TestBuilder(root, {serve: true, hmr: false});
        await builder.prepare();
        await builder.compileNow();

        fs.rmSync(output(root, "controllers/users.controller.mjs"));
        expect(builder.missingOutputs()).toBe(true);

        await builder.compileNow();
        expect(builder.missingOutputs()).toBe(false);
    });

    it("détecte et nettoie un artefact dont la source a été supprimée", async () => {
        const root = fixture({
            "source/main.ts": "export default async () => ({ok: true})\n",
            "source/controllers/users.controller.ts":
                "export class UsersController { list() { return [] } }\n",
        });

        const builder = new TestBuilder(root, {serve: true, hmr: false});
        await builder.prepare();
        await builder.compileNow();
        expect(builder.staleOutputs()).toBe(false);

        fs.rmSync(path.join(root, "source/controllers/users.controller.ts"));
        expect(builder.staleOutputs()).toBe(true);

        await builder.compileNow();
        expect(builder.staleOutputs()).toBe(false);
        expect(fs.existsSync(output(root, "controllers/users.controller.mjs"))).toBe(false);
    });
});

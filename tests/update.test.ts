import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "bun:test";
import {
    channelFromVersion,
    compareVersions,
    isNewerVersion,
    isPotentiallyBreakingUpdate,
    matchesChannel,
    normalizeChannel,
    parseVersion,
    releaseNotesHaveBreakingChanges,
    updateKind,
} from "../source/core/updater/version.ts";
import {
    checkReleaseUpdate,
    findReleaseByVersion,
    mapGithubRelease,
    releaseChannel,
    selectLatestRelease,
} from "../source/core/updater/releases.ts";
import { checkForUpdates, readUpdateCache, writeUpdateCache } from "../source/core/updater/index.ts";
import { notifyCachedUpdate } from "../source/core/updater/notify.ts";
import {
    detectPackageManager,
    inspectProjectCompatibility,
    planInstall,
    satisfiesRange,
} from "../source/core/updater/project.ts";

const REPO = path.resolve(import.meta.dir, "..");
const BIN = path.join(REPO, "source", "bin", "index.ts");
const roots: string[] = [];
const servers: Array<{ stop: (force?: boolean) => void }> = [];

function tempDir(): string {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-update-"));
    roots.push(directory);
    return directory;
}

function write(root: string, relative: string, content: string): void {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf-8");
}

function release(
    tag: string,
    options: {
        prerelease?: boolean;
        draft?: boolean;
        body?: string;
        publishedAt?: string;
    } = {},
) {
    return mapGithubRelease({
        tag_name: tag,
        name: tag,
        prerelease: options.prerelease ?? tag.includes("-"),
        draft: options.draft ?? false,
        body: options.body ?? "",
        published_at: options.publishedAt ?? "2026-01-01T00:00:00Z",
        html_url: `https://github.com/protorians/raiton/releases/tag/${tag}`,
    })!;
}

async function run(root: string, args: string[], env: Record<string, string> = {}) {
    const child = Bun.spawn([process.execPath, BIN, ...args], {
        cwd: root,
        env: {
            ...process.env,
            RAITON_NO_UPDATE_CHECK: "1",
            NO_COLOR: "1",
            ...env,
        },
        stdout: "pipe",
        stderr: "pipe",
    });
    const [stdout, stderr, status] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
    ]);
    return { stdout, stderr, status };
}

afterAll(() => {
    for (const server of servers.splice(0)) server.stop(true);
    for (const root of roots.splice(0)) {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

describe("updater — canaux et semver", () => {
    it("déduit le canal du préfixe de pré-release", () => {
        expect(channelFromVersion("6.16.0-beta.35")).toBe("beta");
        expect(channelFromVersion("6.16.0-alpha.4")).toBe("alpha");
        expect(channelFromVersion("6.16.0")).toBe("stable");
        expect(channelFromVersion("6.16.0-rc.1")).toBe("beta");
    });

    it("normalise les noms de canaux", () => {
        expect(normalizeChannel("main")).toBe("stable");
        expect(normalizeChannel("release")).toBe("stable");
        expect(normalizeChannel("alpha")).toBe("alpha");
        expect(normalizeChannel("beta")).toBe("beta");
        expect(normalizeChannel("rc")).toBe("beta");
        expect(normalizeChannel("nope")).toBeNull();
    });

    it("compare correctement les versions stables et pré-releases", () => {
        expect(parseVersion("v6.16.0-beta.35")?.prerelease).toEqual(["beta", "35"]);
        expect(compareVersions("6.16.0-beta.35", "6.16.0-beta.36")).toBeLessThan(0);
        expect(compareVersions("6.16.0-beta.99", "6.16.0")).toBeLessThan(0);
        expect(compareVersions("6.16.0", "6.16.0")).toBe(0);
        expect(isNewerVersion("6.17.0-beta.1", "6.16.0-beta.35")).toBe(true);
        expect(updateKind("6.16.0-beta.35", "6.17.0-beta.36")).toBe("minor");
        expect(updateKind("6.16.0", "6.16.1")).toBe("patch");
    });

    it("filtre les versions par canal", () => {
        expect(matchesChannel("6.16.0-beta.1", "beta")).toBe(true);
        expect(matchesChannel("6.16.0-beta.1", "stable")).toBe(false);
        expect(matchesChannel("6.16.0", "stable")).toBe(true);
        expect(matchesChannel("6.16.0-alpha.1", "alpha")).toBe(true);
    });

    it("détecte les notes de version cassantes", () => {
        expect(releaseNotesHaveBreakingChanges("### Breaking Changes\n\n* remove API")).toBe(true);
        expect(releaseNotesHaveBreakingChanges("BREAKING CHANGE: remove API")).toBe(true);
        expect(releaseNotesHaveBreakingChanges("### Features\n\n* add API")).toBe(false);
        expect(isPotentiallyBreakingUpdate("6.16.0", "7.0.0")).toBe(true);
        expect(isPotentiallyBreakingUpdate("0.4.0", "0.5.0")).toBe(true);
        expect(isPotentiallyBreakingUpdate("6.16.0", "6.17.0")).toBe(false);
    });
});

describe("updater — sélection des releases GitHub", () => {
    const releases = [
        release("v6.16.0-beta.35"),
        release("v6.17.0-beta.36"),
        release("v6.17.0-alpha.9"),
        release("v6.16.0"),
        release("v6.18.0-beta.1", { draft: true }),
    ];

    it("déduit le canal depuis le tag", () => {
        expect(releaseChannel(releases[0])).toBe("beta");
        expect(releaseChannel(releases[2])).toBe("alpha");
        expect(releaseChannel(releases[3])).toBe("stable");
        expect(releaseChannel(release("nightly"))).toBeNull();
    });

    it("sélectionne la dernière release de chaque canal", () => {
        expect(selectLatestRelease(releases, "beta")?.version).toBe("6.17.0-beta.36");
        expect(selectLatestRelease(releases, "alpha")?.version).toBe("6.17.0-alpha.9");
        expect(selectLatestRelease(releases, "stable")?.version).toBe("6.16.0");
    });

    it("compare la release au canal courant", () => {
        const check = checkReleaseUpdate("6.16.0-beta.35", releases, "beta");
        expect(check.updateAvailable).toBe(true);
        expect(check.latest?.version).toBe("6.17.0-beta.36");

        const stable = checkReleaseUpdate("6.17.0", releases, "stable");
        expect(stable.updateAvailable).toBe(false);
    });

    it("retrouve une version explicite sans les préfixes v", () => {
        expect(findReleaseByVersion(releases, "v6.17.0-beta.36")?.tagName).toBe("v6.17.0-beta.36");
        expect(findReleaseByVersion(releases, "6.18.0-beta.1")).toBeNull();
    });
});

describe("updater — cache et vérification", () => {
    it("écrit et relit le cache", () => {
        const root = tempDir();
        const file = path.join(root, "cache.json");
        writeUpdateCache(
            {
                schema: 1,
                checkedAt: Date.now(),
                repo: "protorians/raiton",
                channel: "beta",
                currentVersion: "6.16.0-beta.35",
                latest: {
                    version: "6.17.0-beta.36",
                    tagName: "v6.17.0-beta.36",
                    name: "v6.17.0-beta.36",
                    url: "https://example.test/release",
                    publishedAt: "2026-01-01T00:00:00Z",
                    prerelease: true,
                    breaking: false,
                },
            },
            file,
        );

        const cache = readUpdateCache(file);
        expect(cache?.latest?.version).toBe("6.17.0-beta.36");
        expect(cache?.channel).toBe("beta");
    });

    it("utilise le cache quand le réseau est indisponible", async () => {
        const root = tempDir();
        const file = path.join(root, "cache.json");
        const payload = [
            {
                tag_name: "v6.17.0-beta.36",
                name: "v6.17.0-beta.36",
                prerelease: true,
                draft: false,
                body: "",
                published_at: "2026-01-01T00:00:00Z",
                html_url: "https://example.test/release",
            },
        ];

        const first = await checkForUpdates({
            currentVersion: "6.16.0-beta.35",
            channel: "beta",
            repo: "protorians/raiton",
            cacheFile: file,
            fetchImpl: async () => new Response(JSON.stringify(payload), { status: 200 }),
        });
        expect(first.status).toBe("update-available");
        expect(first.latest?.version).toBe("6.17.0-beta.36");

        const second = await checkForUpdates({
            currentVersion: "6.16.0-beta.35",
            channel: "beta",
            repo: "protorians/raiton",
            cacheFile: file,
            fetchImpl: async () => {
                throw new Error("offline");
            },
        });
        expect(second.fromCache).toBe(true);
        expect(second.status).toBe("update-available");
    });

    it("affiche un rappel passif depuis le cache", () => {
        const root = tempDir();
        const file = path.join(root, "cache.json");
        const messages: string[] = [];
        writeUpdateCache(
            {
                schema: 1,
                checkedAt: Date.now(),
                repo: "protorians/raiton",
                channel: "beta",
                currentVersion: "6.16.0-beta.35",
                latest: {
                    version: "6.17.0-beta.36",
                    tagName: "v6.17.0-beta.36",
                    name: "v6.17.0-beta.36",
                    url: "https://example.test/release",
                    publishedAt: "2026-01-01T00:00:00Z",
                    prerelease: true,
                    breaking: false,
                },
            },
            file,
        );

        const result = notifyCachedUpdate({
            currentVersion: "6.16.0-beta.35",
            channel: "beta",
            repo: "protorians/raiton",
            cacheFile: file,
            stdout: { isTTY: true, write: (chunk: string) => messages.push(chunk) > 0 },
        });

        expect(result.notified).toBe(true);
        expect(result.needsRefresh).toBe(false);
        expect(messages.join("")).toContain("6.17.0-beta.36");
        expect(messages.join("")).toContain("raiton update");
    });
});

describe("updater — projet et audit de compatibilité", () => {
    it("détecte le gestionnaire de paquets", () => {
        const root = tempDir();
        write(root, "package.json", JSON.stringify({ name: "app", dependencies: { raiton: "^1.0.0" } }));
        write(root, "bun.lock", "");
        expect(detectPackageManager(root)).toBe("bun");

        write(root, "pnpm-lock.yaml", "");
        fs.rmSync(path.join(root, "bun.lock"));
        expect(detectPackageManager(root)).toBe("pnpm");
    });

    it("construit la commande d'installation avec la bonne section", () => {
        const root = tempDir();
        write(
            root,
            "package.json",
            JSON.stringify({
                name: "app",
                devDependencies: { raiton: "^6.16.0-beta.35" },
            }),
        );
        write(root, "bun.lock", "");

        const plan = planInstall(root, "6.17.0-beta.36", "raiton", { manager: "bun" });
        expect(plan.dev).toBe(true);
        expect(plan.command).toBe("bun");
        expect(plan.args).toEqual(["add", "raiton@6.17.0-beta.36", "--dev", "--exact"]);
    });

    it("audite les versions et les peer dependencies", () => {
        const root = tempDir();
        write(
            root,
            "package.json",
            JSON.stringify({
                name: "app",
                dependencies: { raiton: "^6.16.0-beta.35" },
            }),
        );
        write(root, "bun.lock", "");
        write(
            root,
            "node_modules/raiton/package.json",
            JSON.stringify({
                name: "raiton",
                version: "6.17.0-beta.36",
                peerDependencies: { "reflect-metadata": "*" },
            }),
        );

        const audit = inspectProjectCompatibility(root, { expectedVersion: "6.17.0-beta.36" });
        expect(audit.installedVersion).toBe("6.17.0-beta.36");
        expect(audit.issues.some((issue) => issue.code === "PEER_DEPENDENCY_MISSING")).toBe(true);
        expect(audit.issues.some((issue) => issue.code === "RAITON_VERSION_MISMATCH")).toBe(false);
    });

    it("évalue les plages engines usuelles", () => {
        expect(satisfiesRange("22.20.0", ">=20")).toBe(true);
        expect(satisfiesRange("18.0.0", ">=20")).toBe(false);
        expect(satisfiesRange("6.17.0", "^6.16.0")).toBe(true);
        expect(satisfiesRange("7.0.0", "^6.16.0")).toBe(false);
        expect(satisfiesRange("1.4.2", "~1.4.0")).toBe(true);
    });
});

describe("updater — commande CLI", () => {
    it("vérifie les releases GitHub et émet un document JSON unique", async () => {
        // `update` compares the releases to the version of the installed CLI,
        // which is the repository version. Deriving both values keeps the test
        // valid after every release bump.
        const currentVersion = String(JSON.parse(fs.readFileSync(path.join(REPO, "package.json"), "utf-8")).version);
        const parsed = parseVersion(currentVersion)!;
        const targetVersion = `${parsed.major}.${parsed.minor + 1}.0-beta.1`;
        const tag = `v${targetVersion}`;

        const root = tempDir();
        write(
            root,
            "package.json",
            JSON.stringify({
                name: "update-fixture",
                private: true,
                type: "module",
                dependencies: { raiton: `^${currentVersion}` },
            }),
        );
        write(root, "bun.lock", "");

        const server = Bun.serve({
            port: 0,
            fetch() {
                return Response.json([
                    {
                        tag_name: tag,
                        name: tag,
                        prerelease: true,
                        draft: false,
                        body: "### Features\n\n* add updater",
                        published_at: "2026-01-01T00:00:00Z",
                        html_url: `https://github.com/protorians/raiton/releases/tag/${tag}`,
                    },
                ]);
            },
        });
        servers.push(server);

        const result = await run(root, ["update", "check", "--channel", "beta", "--json"], {
            RAITON_UPDATE_API_URL: server.url.toString(),
            RAITON_UPDATE_CACHE_FILE: path.join(root, "cache.json"),
        });

        expect(result.status).toBe(0);
        const payload = JSON.parse(result.stdout);
        expect(payload.schemaVersion).toBe("1.0.0");
        expect(payload.status).toBe("update-available");
        expect(payload.channel).toBe("beta");
        expect(payload.currentVersion).toBe(currentVersion);
        expect(payload.targetVersion).toBe(targetVersion);
    });

    it("retourne une erreur JSON pour un canal inconnu", async () => {
        const root = tempDir();
        write(root, "package.json", JSON.stringify({ name: "app", private: true }));

        const result = await run(root, ["update", "check", "--channel", "nightly-lts", "--json"]);
        expect(result.status).toBe(1);
        const payload = JSON.parse(result.stdout);
        expect(payload.code).toBe("INVALID_CHANNEL");
    });
});

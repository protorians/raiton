import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isBunUsed, isDenoUsed } from "../../bin/constants.ts";
import { UpdateError } from "./errors.ts";
import { stripVersionPrefix } from "./releases.ts";
import { compareVersions, parseVersion } from "./version.ts";

export type PackageManager = "bun" | "npm" | "pnpm" | "yarn" | "deno";
export type AuditSeverity = "error" | "warning" | "info";

export interface ProjectPackage {
    file: string;
    packageJson: any;
    dependency: { name: string; spec: string; type: "dependencies" | "devDependencies" } | null;
}

export interface AuditIssue {
    code: string;
    severity: AuditSeverity;
    message: string;
    action: string;
    location?: string;
}

export interface DoctorAudit {
    executed: boolean;
    ok: boolean;
    exitCode: number | null;
    command: string | null;
    summary: { errors: number; warnings: number; infos: number } | null;
    issues: AuditIssue[];
    error?: string;
}

export interface CompatibilityAudit {
    executed: boolean;
    skipped: boolean;
    reason?: string;
    packageName: string;
    packageManager: PackageManager;
    declaredSpec: string | null;
    installedVersion: string | null;
    expectedVersion: string | null;
    runtime: { name: string; version: string };
    issues: AuditIssue[];
    doctor: DoctorAudit;
    summary: { errors: number; warnings: number; infos: number };
}

export interface InstallPlan {
    manager: PackageManager;
    command: string;
    args: string[];
    dev: boolean;
    exact: boolean;
    packageName: string;
    version: string;
}

export function readProjectPackage(workdir: string, packageName = "raiton"): ProjectPackage | null {
    const file = path.join(workdir, "package.json");
    if (!fs.existsSync(file)) return null;

    let packageJson: any;
    try {
        packageJson = JSON.parse(fs.readFileSync(file, "utf-8"));
    } catch {
        return null;
    }

    const dependencies = packageJson?.dependencies;
    const devDependencies = packageJson?.devDependencies;
    const dependency =
        typeof dependencies?.[packageName] === "string"
            ? { name: packageName, spec: dependencies[packageName], type: "dependencies" as const }
            : typeof devDependencies?.[packageName] === "string"
              ? { name: packageName, spec: devDependencies[packageName], type: "devDependencies" as const }
              : null;

    return { file, packageJson, dependency };
}

/** Read the installed copy of a package from `node_modules`. */
export function readInstalledPackage(workdir: string, packageName = "raiton"): any | null {
    const file = path.join(workdir, "node_modules", ...packageName.split("/"), "package.json");
    try {
        return JSON.parse(fs.readFileSync(file, "utf-8"));
    } catch {
        return null;
    }
}

export function readInstalledVersion(workdir: string, packageName = "raiton"): string | null {
    return readInstalledPackage(workdir, packageName)?.version ?? null;
}

export function detectPackageManager(workdir: string): PackageManager {
    const forced = (process.env.RAITON_PACKAGE_MANAGER ?? "").trim().toLowerCase();
    if (["bun", "npm", "pnpm", "yarn", "deno"].includes(forced)) {
        return forced as PackageManager;
    }

    const packageJson = readProjectPackage(workdir)?.packageJson;
    const declared = String(packageJson?.packageManager ?? "")
        .trim()
        .toLowerCase();
    const declaredManager = declared.split("@")[0];
    if (["bun", "npm", "pnpm", "yarn", "deno"].includes(declaredManager)) {
        return declaredManager as PackageManager;
    }

    const has = (file: string) => fs.existsSync(path.join(workdir, file));

    if (has("bun.lock") || has("bun.lockb")) return "bun";
    if (has("pnpm-lock.yaml") || has("pnpm-lock.yml")) return "pnpm";
    if (has("yarn.lock")) return "yarn";
    if (has("package-lock.json") || has("npm-shrinkwrap.json")) return "npm";
    if (has("deno.lock")) return "deno";
    if (has("deno.json") || has("deno.jsonc")) return "deno";

    if (isDenoUsed) return "deno";
    return isBunUsed ? "bun" : "npm";
}

export function planInstall(
    workdir: string,
    version: string,
    packageName = "raiton",
    options: { exact?: boolean; manager?: PackageManager } = {},
): InstallPlan {
    const project = readProjectPackage(workdir, packageName);
    if (!project) {
        throw new UpdateError("package.json not found in the current project", {
            code: "PACKAGE_MISSING",
            hint: "Run the command from the project root or install the dependency first.",
        });
    }
    if (!project.dependency) {
        throw new UpdateError(`The "${packageName}" dependency is not declared in ${project.file}`, {
            code: "RAITON_NOT_DECLARED",
            hint: `Run \`${detectPackageManager(workdir)} add ${packageName}\` first.`,
        });
    }

    const manager = options.manager ?? detectPackageManager(workdir);
    const dev = project.dependency.type === "devDependencies";
    const exact = options.exact !== false;
    const target = `${packageName}@${stripVersionPrefix(version)}`;
    let command = manager;
    let args: string[] = [];

    switch (manager) {
        case "bun":
            args = ["add", target, ...(dev ? ["--dev"] : []), ...(exact ? ["--exact"] : [])];
            break;
        case "pnpm":
            args = ["add", target, ...(dev ? ["--save-dev"] : []), ...(exact ? ["--save-exact"] : [])];
            break;
        case "yarn":
            args = ["add", target, ...(dev ? ["--dev"] : []), ...(exact ? ["--exact"] : [])];
            break;
        case "deno":
            command = "deno";
            args = ["add", `npm:${target}`, ...(dev ? ["--dev"] : [])];
            break;
        case "npm":
        default:
            command = "npm";
            args = ["install", target, ...(dev ? ["--save-dev"] : []), ...(exact ? ["--save-exact"] : [])];
            break;
    }

    return { manager, command, args, dev, exact, packageName, version: stripVersionPrefix(version) };
}

export interface InstallResult {
    plan: InstallPlan;
    status: number;
    stdout: string;
    stderr: string;
}

export function executeInstall(
    plan: InstallPlan,
    options: { workdir: string; timeoutMs?: number } = { workdir: process.cwd() },
): InstallResult {
    const result = spawnSync(plan.command, plan.args, {
        cwd: options.workdir,
        encoding: "utf-8",
        timeout: options.timeoutMs ?? 300_000,
        env: { ...process.env, NO_COLOR: process.env.NO_COLOR ?? "1" },
    });

    if (result.error) {
        const code = (result.error as any)?.code === "ENOENT" ? "PACKAGE_MANAGER_MISSING" : "UPDATE_INSTALL_FAILED";
        throw new UpdateError(`Could not run ${plan.command}: ${result.error.message}`, {
            code,
            hint:
                code === "PACKAGE_MANAGER_MISSING"
                    ? `Install ${plan.command} or run \`raiton update --manager npm\`.`
                    : "Check the package manager output and retry.",
        });
    }

    return {
        plan,
        status: result.status ?? 1,
        stdout: result.stdout ?? "",
        stderr: result.stderr ?? "",
    };
}

/** Current runtime, matching the keys used by npm `engines`. */
export function currentRuntime(): { name: string; version: string } {
    const versions = process.versions as any;
    if (isBunUsed) return { name: "bun", version: versions.bun ?? "unknown" };
    if (isDenoUsed) return { name: "deno", version: versions.deno ?? "unknown" };
    return { name: "node", version: versions.node ?? "unknown" };
}

/** Small `engines` range evaluator; enough for `>=`, `^`, `~` and exact pins. */
export function satisfiesRange(version: string, range: string): boolean {
    const parsed = parseVersion(version);
    if (!parsed || !range.trim()) return true;

    const alternatives = range
        .split("||")
        .map((part) => part.trim())
        .filter(Boolean);
    return alternatives.some((alternative) =>
        alternative.split(/\s+/).every((token) => {
            const match = token.match(/^(>=|<=|>|<|\^|~|=)?\s*v?(.+)$/);
            if (!match) return true;
            const operator = match[1] ?? "=";
            const rawTarget = match[2].trim();
            const target =
                parseVersion(rawTarget) ??
                (/^\d+$/.test(rawTarget) ? parseVersion(`${rawTarget}.0.0`) : null) ??
                (/^\d+\.\d+$/.test(rawTarget) ? parseVersion(`${rawTarget}.0`) : null);
            if (!target) return true;

            const comparison = compareVersions(version, target.raw);
            switch (operator) {
                case ">=":
                    return comparison >= 0;
                case ">":
                    return comparison > 0;
                case "<=":
                    return comparison <= 0;
                case "<":
                    return comparison < 0;
                case "^": {
                    if (comparison < 0) return false;
                    if (target.major > 0) return parsed.major === target.major;
                    if (target.minor > 0) return parsed.major === 0 && parsed.minor === target.minor;
                    return parsed.major === 0 && parsed.minor === 0 && parsed.patch === target.patch;
                }
                case "~":
                    return comparison >= 0 && parsed.major === target.major && parsed.minor === target.minor;
                case "=":
                default:
                    return comparison === 0;
            }
        }),
    );
}

function packageNamesFrom(value: any): string[] {
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

/** Internal, offline checks run before spawning the installed CLI doctor. */
export function inspectProjectCompatibility(
    workdir: string,
    options: { expectedVersion?: string | null; packageName?: string } = {},
): Pick<
    CompatibilityAudit,
    "packageName" | "packageManager" | "declaredSpec" | "installedVersion" | "expectedVersion" | "runtime" | "issues"
> {
    const packageName = options.packageName ?? "raiton";
    const runtime = currentRuntime();
    const issues: AuditIssue[] = [];
    const manager = detectPackageManager(workdir);
    const project = readProjectPackage(workdir, packageName);
    const installedPackage = readInstalledPackage(workdir, packageName);
    const installedVersion = installedPackage?.version ?? null;
    const expectedVersion = options.expectedVersion ? stripVersionPrefix(options.expectedVersion) : null;

    if (!project) {
        issues.push({
            code: "PACKAGE_MISSING",
            severity: "error",
            message: "package.json not found",
            action: "Run the command from the project root.",
            location: path.join(workdir, "package.json"),
        });
    } else if (!project.dependency) {
        issues.push({
            code: "RAITON_NOT_DECLARED",
            severity: "error",
            message: `The "${packageName}" dependency is not declared`,
            action: `Run \`${manager} add ${packageName}\` in the project.`,
            location: project.file,
        });
    }

    if (!installedPackage) {
        issues.push({
            code: "RAITON_NOT_INSTALLED",
            severity: "error",
            message: `The installed "${packageName}" package could not be found in node_modules`,
            action: `Run \`${manager} install\` to restore dependencies.`,
            location: path.join(workdir, "node_modules", ...packageName.split("/")),
        });
    }

    if (expectedVersion && installedVersion) {
        try {
            if (compareVersions(installedVersion, expectedVersion) !== 0) {
                issues.push({
                    code: "RAITON_VERSION_MISMATCH",
                    severity: "warning",
                    message: `Installed ${packageName} is ${installedVersion}, expected ${expectedVersion}`,
                    action: "Run `raiton update` again or check the package manager output.",
                });
            }
        } catch {
            // Invalid custom versions are reported by the doctor/config layers.
        }
    }

    if (installedPackage) {
        const engines = installedPackage.engines ?? {};
        const engineRange = engines[runtime.name];
        if (typeof engineRange === "string" && runtime.version !== "unknown") {
            if (!satisfiesRange(runtime.version, engineRange)) {
                issues.push({
                    code: "RUNTIME_UNSUPPORTED",
                    severity: "error",
                    message: `${packageName} requires ${runtime.name} ${engineRange}; current runtime is ${runtime.version}`,
                    action: `Upgrade ${runtime.name} or use an older Raiton release.`,
                });
            }
        }

        const peerDependencies = installedPackage.peerDependencies ?? {};
        const peerMeta = installedPackage.peerDependenciesMeta ?? {};
        for (const name of packageNamesFrom(Object.keys(peerDependencies))) {
            if (peerMeta?.[name]?.optional === true) continue;
            const declared =
                project?.packageJson?.dependencies?.[name] ?? project?.packageJson?.devDependencies?.[name];
            if (!declared) {
                issues.push({
                    code: "PEER_DEPENDENCY_MISSING",
                    severity: "warning",
                    message: `Peer dependency "${name}" required by ${packageName} is not declared`,
                    action: `Run \`${manager} add ${name}\` in the project.`,
                });
            }
        }
    }

    return {
        packageName,
        packageManager: manager,
        declaredSpec: project?.dependency?.spec ?? null,
        installedVersion,
        expectedVersion,
        runtime,
        issues,
    };
}

interface DoctorInvocation {
    command: string;
    args: string[];
    display: string;
}

function resolveDoctorInvocation(workdir: string, packageName: string): DoctorInvocation | null {
    const root = path.join(workdir, "node_modules", ...packageName.split("/"));
    const candidates = [
        path.join(root, "build", "bin", "index.mjs"),
        path.join(root, "bin", "index.mjs"),
        path.join(root, "source", "bin", "index.ts"),
        path.join(root, "bin", "index.ts"),
    ].filter((file) => fs.existsSync(file));

    for (const file of candidates) {
        const isTypeScript = file.endsWith(".ts");
        const isJavaScript = /\.(?:mjs|cjs|js)$/i.test(file);

        if (isJavaScript) {
            if (isDenoUsed) {
                return {
                    command: "deno",
                    args: ["run", "-A", file, "doctor", "--json"],
                    display: `deno run -A ${path.relative(workdir, file)} doctor --json`,
                };
            }
            const runtime = process.execPath || (isBunUsed ? "bun" : "node");
            return {
                command: runtime,
                args: [file, "doctor", "--json"],
                display: `${path.basename(runtime)} ${path.relative(workdir, file)} doctor --json`,
            };
        }

        if (isTypeScript) {
            if (isBunUsed) {
                return {
                    command: process.execPath || "bun",
                    args: [file, "doctor", "--json"],
                    display: `bun ${path.relative(workdir, file)} doctor --json`,
                };
            }
            if (isDenoUsed) {
                return {
                    command: "deno",
                    args: ["run", "-A", file, "doctor", "--json"],
                    display: `deno run -A ${path.relative(workdir, file)} doctor --json`,
                };
            }
            // Node cannot execute the TypeScript CLI directly. The installed
            // package normally ships build/bin/index.mjs, which is tried first.
        }
    }

    return null;
}

/**
 * Run the freshly installed CLI's `doctor --json` so the audit exercises the
 * new framework code, not the process that performed the update.
 */
export function runDoctorAudit(
    workdir: string,
    options: { packageName?: string; timeoutMs?: number } = {},
): DoctorAudit {
    const packageName = options.packageName ?? "raiton";
    const invocation = resolveDoctorInvocation(workdir, packageName);

    if (!invocation) {
        return {
            executed: false,
            ok: true,
            exitCode: null,
            command: null,
            summary: null,
            issues: [],
            error: "No runnable Raiton CLI was found in node_modules; install/build the dependency and run `raiton doctor`.",
        };
    }

    const result = spawnSync(invocation.command, invocation.args, {
        cwd: workdir,
        encoding: "utf-8",
        timeout: options.timeoutMs ?? 120_000,
        env: {
            ...process.env,
            RAITON_UPDATE_REFRESH: "1",
            NO_COLOR: process.env.NO_COLOR ?? "1",
        },
    });

    if (result.error) {
        return {
            executed: false,
            ok: false,
            exitCode: null,
            command: invocation.display,
            summary: null,
            issues: [],
            error: result.error.message,
        };
    }

    const stdout = result.stdout ?? "";
    const stderr = result.stderr ?? "";
    let payload: any = null;
    try {
        payload = JSON.parse(stdout);
    } catch {
        const start = stdout.indexOf("{");
        const end = stdout.lastIndexOf("}");
        if (start !== -1 && end > start) {
            try {
                payload = JSON.parse(stdout.slice(start, end + 1));
            } catch {
                payload = null;
            }
        }
    }

    if (!payload) {
        return {
            executed: true,
            ok: false,
            exitCode: result.status ?? 1,
            command: invocation.display,
            summary: null,
            issues: [],
            error: (stderr || stdout).trim().slice(0, 1_000) || "The doctor command did not emit JSON.",
        };
    }

    const issues: AuditIssue[] = Array.isArray(payload.issues)
        ? payload.issues
              .filter((issue: any) => issue && typeof issue.code === "string")
              .map((issue: any) => ({
                  code: String(issue.code),
                  severity: ["error", "warning", "info"].includes(issue.severity) ? issue.severity : "info",
                  message: String(issue.message ?? issue.code),
                  action: String(issue.action ?? "Review the diagnostic."),
                  ...(issue.location ? { location: String(issue.location) } : {}),
              }))
        : [];

    return {
        executed: true,
        ok: (result.status ?? 1) === 0,
        exitCode: result.status ?? 1,
        command: invocation.display,
        summary: {
            errors: Number(payload?.summary?.errors ?? issues.filter((issue) => issue.severity === "error").length),
            warnings: Number(
                payload?.summary?.warnings ?? issues.filter((issue) => issue.severity === "warning").length,
            ),
            infos: Number(payload?.summary?.infos ?? issues.filter((issue) => issue.severity === "info").length),
        },
        issues,
    };
}

/** Full audit: offline project checks + installed CLI doctor. */
export function auditCompatibility(
    workdir: string,
    options: {
        expectedVersion?: string | null;
        packageName?: string;
        runDoctor?: boolean;
        timeoutMs?: number;
    } = {},
): CompatibilityAudit {
    const offline = inspectProjectCompatibility(workdir, options);
    const doctor =
        options.runDoctor === false
            ? {
                  executed: false,
                  ok: true,
                  exitCode: null,
                  command: null,
                  summary: null,
                  issues: [] as AuditIssue[],
                  error: "Compatibility audit disabled with --no-audit.",
              }
            : runDoctorAudit(workdir, {
                  packageName: options.packageName,
                  timeoutMs: options.timeoutMs,
              });

    const doctorIssues = [...doctor.issues];
    if (options.runDoctor !== false && !doctor.executed && doctor.error) {
        doctorIssues.push({
            code: "AUDIT_DOCTOR_SKIPPED",
            severity: "warning",
            message: doctor.error,
            action: "Run `raiton doctor` manually after checking the installation.",
        });
    }

    const allIssues = [...offline.issues, ...doctorIssues];
    const summary = {
        errors: allIssues.filter((issue) => issue.severity === "error").length,
        warnings: allIssues.filter((issue) => issue.severity === "warning").length,
        infos: allIssues.filter((issue) => issue.severity === "info").length,
    };

    return {
        executed: true,
        skipped: false,
        packageName: offline.packageName,
        packageManager: offline.packageManager,
        declaredSpec: offline.declaredSpec,
        installedVersion: offline.installedVersion,
        expectedVersion: offline.expectedVersion,
        runtime: offline.runtime,
        issues: allIssues,
        doctor,
        summary,
    };
}

import type { ConfigurableInterface } from "../../types/config.ts";
import { ORM_TYPES } from "../../types/orm.ts";
import { PQC_SCHEME_IDS, PQC_SIGNATURE_ALGORITHMS, isPqcScheme, isSignatureAlgorithm } from "../pqc/constants.ts";

export interface ConfigFieldError {
    field: string;
    message: string;
    expected?: string;
    received?: string;
}

export interface ConfigValidationResult {
    valid: boolean;
    errors: ConfigFieldError[];
}

function describe(value: unknown): string {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    return typeof value;
}

function checkBoolean(errors: ConfigFieldError[], config: any, field: string) {
    if (config[field] !== undefined && typeof config[field] !== "boolean") {
        errors.push({
            field,
            message: `${field} must be a boolean`,
            expected: "boolean",
            received: describe(config[field]),
        });
    }
}

function checkString(errors: ConfigFieldError[], config: any, field: string) {
    if (config[field] !== undefined && typeof config[field] !== "string") {
        errors.push({
            field,
            message: `${field} must be a string`,
            expected: "string",
            received: describe(config[field]),
        });
    }
}

function checkNonEmptyString(errors: ConfigFieldError[], container: any, field: string, path: string) {
    if (container[field] !== undefined && (typeof container[field] !== "string" || !container[field].trim())) {
        errors.push({
            field: path,
            message: `${path} must be a non-empty string`,
            expected: "string",
            received: describe(container[field]),
        });
    }
}

function checkOrm(errors: ConfigFieldError[], config: any) {
    const orm = config.orm;
    if (orm === undefined) return;

    if (typeof orm === "string") {
        if (!(ORM_TYPES as readonly string[]).includes(orm)) {
            errors.push({
                field: "orm",
                message: `orm must be one of ${ORM_TYPES.join(", ")}`,
                expected: ORM_TYPES.join("|"),
                received: orm,
            });
        }
        return;
    }

    if (typeof orm !== "object" || orm === null || Array.isArray(orm)) {
        errors.push({
            field: "orm",
            message: "orm must be an ORM name or an object",
            expected: `${ORM_TYPES.join("|")}|object`,
            received: describe(orm),
        });
        return;
    }

    if (orm.type === undefined) {
        errors.push({
            field: "orm.type",
            message: "orm.type is required when orm is an object",
            expected: ORM_TYPES.join("|"),
        });
    } else if (!(ORM_TYPES as readonly string[]).includes(orm.type)) {
        errors.push({
            field: "orm.type",
            message: `orm.type must be one of ${ORM_TYPES.join(", ")}`,
            expected: ORM_TYPES.join("|"),
            received: String(orm.type),
        });
    }

    checkNonEmptyString(errors, orm, "token", "orm.token");
    checkNonEmptyString(errors, orm, "connectionStringEnv", "orm.connectionStringEnv");

    if (orm.directory !== undefined) {
        const directory = typeof orm.directory === "string" ? orm.directory.replace(/\\/g, "/") : "";
        const invalid =
            typeof orm.directory !== "string" ||
            !directory.trim() ||
            directory.startsWith("/") ||
            directory.startsWith("~") ||
            /^[a-zA-Z]:/.test(directory) ||
            directory.split("/").some((segment: string) => segment === ".." || segment === "");
        if (invalid) {
            errors.push({
                field: "orm.directory",
                message: "orm.directory must be a relative directory inside the project",
                expected: "relative path",
                received: describe(orm.directory),
            });
        }
    }
}

/**
 * Validate a project configuration loaded from `raiton.config.*`.
 * Errors are field-scoped so startup can fail with actionable messages.
 */
export function validateConfig(input: Partial<ConfigurableInterface> | any): ConfigValidationResult {
    const errors: ConfigFieldError[] = [];
    const config = input ?? {};

    if (config.rootDir !== undefined) {
        if (typeof config.rootDir !== "string" || !config.rootDir.trim()) {
            errors.push({
                field: "rootDir",
                message: "rootDir must be a non-empty string",
                expected: "string",
                received: describe(config.rootDir),
            });
        }
    }

    checkString(errors, config, "version");
    checkString(errors, config, "hostname");
    checkString(errors, config, "pathname");
    checkString(errors, config, "prefix");
    checkBoolean(errors, config, "develop");
    checkBoolean(errors, config, "verbose");
    checkOrm(errors, config);

    if (config.port !== undefined) {
        if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
            errors.push({
                field: "port",
                message: "port must be an integer between 1 and 65535",
                expected: "integer(1..65535)",
                received: String(config.port),
            });
        }
    }

    if (config.protocole !== undefined && !["http", "https"].includes(config.protocole)) {
        errors.push({
            field: "protocole",
            message: "protocole must be 'http' or 'https'",
            expected: "http|https",
            received: String(config.protocole),
        });
    }

    if (config.artifacts !== undefined) {
        if (typeof config.artifacts !== "object" || config.artifacts === null) {
            errors.push({ field: "artifacts", message: "artifacts must be an object" });
        } else {
            if (
                config.artifacts.types !== undefined &&
                (!Array.isArray(config.artifacts.types) ||
                    config.artifacts.types.some((type: any) => typeof type !== "string"))
            ) {
                errors.push({
                    field: "artifacts.types",
                    message: "artifacts.types must be an array of strings",
                    expected: "string[]",
                    received: describe(config.artifacts.types),
                });
            }
            if (config.artifacts.mode !== undefined && !["scan", "glob", "static"].includes(config.artifacts.mode)) {
                errors.push({
                    field: "artifacts.mode",
                    message: "artifacts.mode must be 'scan', 'glob' or 'static'",
                    expected: "scan|glob",
                    received: String(config.artifacts.mode),
                });
            }
            if (
                config.artifacts.bridge !== undefined &&
                config.artifacts.bridge !== false &&
                (typeof config.artifacts.bridge !== "string" || !config.artifacts.bridge.trim())
            ) {
                errors.push({
                    field: "artifacts.bridge",
                    message: "artifacts.bridge must be a non-empty string or false",
                    expected: "string|false",
                    received: describe(config.artifacts.bridge),
                });
            }
            if (config.artifacts.packages !== undefined && typeof config.artifacts.packages !== "boolean") {
                errors.push({
                    field: "artifacts.packages",
                    message: "artifacts.packages must be a boolean",
                    expected: "boolean",
                    received: describe(config.artifacts.packages),
                });
            }
            if (
                config.artifacts.packageAllowlist !== undefined &&
                (!Array.isArray(config.artifacts.packageAllowlist) ||
                    config.artifacts.packageAllowlist.some((name: any) => typeof name !== "string" || !name.trim()))
            ) {
                errors.push({
                    field: "artifacts.packageAllowlist",
                    message: "artifacts.packageAllowlist must be an array of non-empty strings",
                    expected: "string[]",
                    received: describe(config.artifacts.packageAllowlist),
                });
            }
        }
    }

    if (
        config.devPage !== undefined &&
        config.devPage.path !== undefined &&
        (typeof config.devPage.path !== "string" || !config.devPage.path.startsWith("/"))
    ) {
        errors.push({
            field: "devPage.path",
            message: "devPage.path must be an absolute path",
            expected: "string starting with /",
        });
    }

    if (config.observability !== undefined) {
        if (typeof config.observability !== "object" || config.observability === null) {
            errors.push({ field: "observability", message: "observability must be an object" });
        } else {
            const mode = config.observability.mode;
            if (mode !== undefined && !["off", "metrics", "traces", "all"].includes(mode)) {
                errors.push({
                    field: "observability.mode",
                    message: "observability.mode must be off, metrics, traces, or all",
                    expected: "off|metrics|traces|all",
                    received: String(mode),
                });
            }
            if (
                config.observability.metricsPath !== undefined &&
                (typeof config.observability.metricsPath !== "string" ||
                    !config.observability.metricsPath.startsWith("/"))
            ) {
                errors.push({
                    field: "observability.metricsPath",
                    message: "observability.metricsPath must be an absolute path",
                    expected: "string starting with /",
                });
            }
        }
    }

    if (config.validation !== undefined) {
        if (typeof config.validation !== "object" || config.validation === null) {
            errors.push({ field: "validation", message: "validation must be an object" });
        } else if (
            config.validation.responses !== undefined &&
            typeof config.validation.responses !== "boolean" &&
            config.validation.responses !== "auto"
        ) {
            errors.push({
                field: "validation.responses",
                message: "validation.responses must be a boolean or 'auto'",
                expected: "boolean|auto",
                received: String(config.validation.responses),
            });
        }
    }

    if (config.shutdown !== undefined) {
        const timeout = config.shutdown?.timeoutMs;
        if (timeout !== undefined && (!Number.isInteger(timeout) || timeout < 0)) {
            errors.push({
                field: "shutdown.timeoutMs",
                message: "shutdown.timeoutMs must be a positive integer",
                expected: "integer >= 0",
                received: String(timeout),
            });
        }
    }

    if (config.devPage !== undefined) {
        checkBoolean(errors, config.devPage, "enabled");
        checkString(errors, config.devPage, "path");
    }

    if (config.mcp !== undefined) {
        checkBoolean(errors, config.mcp, "exposeDestructive");
        const rate = config.mcp?.rateLimitPerMinute;
        if (rate !== undefined && (!Number.isInteger(rate) || rate < 0)) {
            errors.push({
                field: "mcp.rateLimitPerMinute",
                message: "mcp.rateLimitPerMinute must be a non-negative integer",
                expected: "integer >= 0",
                received: String(rate),
            });
        }
    }

    if (config.debug !== undefined) {
        if (typeof config.debug !== "object" || config.debug === null) {
            errors.push({ field: "debug", message: "debug must be an object" });
        } else {
            checkBoolean(errors, config.debug, "enabled");
            const journal = config.debug.journal;
            if (journal !== undefined) {
                if (typeof journal !== "object" || journal === null) {
                    errors.push({ field: "debug.journal", message: "debug.journal must be an object" });
                } else {
                    checkBoolean(errors, journal, "enabled");
                    const capacity = journal.capacity;
                    if (capacity !== undefined && (!Number.isInteger(capacity) || capacity < 1)) {
                        errors.push({
                            field: "debug.journal.capacity",
                            message: "debug.journal.capacity must be a positive integer",
                            expected: "integer >= 1",
                            received: String(capacity),
                        });
                    }
                    const maxBody = journal.maxBodyBytes;
                    if (maxBody !== undefined && (!Number.isInteger(maxBody) || maxBody < 0)) {
                        errors.push({
                            field: "debug.journal.maxBodyBytes",
                            message: "debug.journal.maxBodyBytes must be a non-negative integer",
                            expected: "integer >= 0",
                            received: String(maxBody),
                        });
                    }
                    if (journal.capture !== undefined && !["off", "metadata", "full"].includes(journal.capture)) {
                        errors.push({
                            field: "debug.journal.capture",
                            message: "debug.journal.capture must be off, metadata or full",
                            expected: "off|metadata|full",
                            received: String(journal.capture),
                        });
                    }
                    if (journal.ttlMs !== undefined && (!Number.isInteger(journal.ttlMs) || journal.ttlMs < 0)) {
                        errors.push({
                            field: "debug.journal.ttlMs",
                            message: "debug.journal.ttlMs must be a non-negative integer",
                            expected: "integer >= 0",
                            received: String(journal.ttlMs),
                        });
                    }
                    if (
                        journal.sampleRate !== undefined &&
                        (typeof journal.sampleRate !== "number" || journal.sampleRate < 0 || journal.sampleRate > 1)
                    ) {
                        errors.push({
                            field: "debug.journal.sampleRate",
                            message: "debug.journal.sampleRate must be between 0 and 1",
                            expected: "number(0..1)",
                            received: String(journal.sampleRate),
                        });
                    }
                    if (
                        journal.redact !== undefined &&
                        (!Array.isArray(journal.redact) || journal.redact.some((key: any) => typeof key !== "string"))
                    ) {
                        errors.push({
                            field: "debug.journal.redact",
                            message: "debug.journal.redact must be an array of strings",
                            expected: "string[]",
                            received: describe(journal.redact),
                        });
                    }
                }
            }
            const http = config.debug.http;
            if (http !== undefined) {
                if (typeof http !== "object" || http === null) {
                    errors.push({ field: "debug.http", message: "debug.http must be an object" });
                } else {
                    checkBoolean(errors, http, "enabled");
                    checkBoolean(errors, http, "loopbackOnly");
                    if (
                        http.basePath !== undefined &&
                        (typeof http.basePath !== "string" || !http.basePath.startsWith("/"))
                    ) {
                        errors.push({
                            field: "debug.http.basePath",
                            message: "debug.http.basePath must be an absolute path",
                            expected: "string starting with /",
                        });
                    }
                    checkString(errors, http, "tokenEnv");
                }
            }
            const mcp = config.debug.mcp;
            if (mcp !== undefined) {
                if (typeof mcp !== "object" || mcp === null) {
                    errors.push({ field: "debug.mcp", message: "debug.mcp must be an object" });
                } else {
                    checkBoolean(errors, mcp, "enabled");
                    if (mcp.path !== undefined && (typeof mcp.path !== "string" || !mcp.path.startsWith("/"))) {
                        errors.push({
                            field: "debug.mcp.path",
                            message: "debug.mcp.path must be an absolute path",
                            expected: "string starting with /",
                        });
                    }
                }
            }
            if (config.debug.replay !== undefined) {
                checkBoolean(errors, config.debug.replay, "allowUnsafeMethods");
            }
        }
    }

    if (config.events !== undefined) {
        const events = config.events;
        if (typeof events !== "object" || events === null) {
            errors.push({ field: "events", message: "events must be an object" });
        } else {
            checkBoolean(errors, events, "enabled");
            checkBoolean(errors, events, "failFast");
            checkString(errors, events, "defaultTransport");
            checkString(errors, events, "serviceName");
            const positive = (field: string, value: any, minimum = 1) => {
                if (value !== undefined && (!Number.isInteger(value) || value < minimum)) {
                    errors.push({
                        field: `events.${field}`,
                        message: `events.${field} must be an integer >= ${minimum}`,
                        expected: `integer >= ${minimum}`,
                        received: String(value),
                    });
                }
            };
            positive("defaultConcurrency", events.defaultConcurrency);
            positive("prefetch", events.prefetch, 0);
            positive("maxInFlight", events.maxInFlight);
            positive("payloadLimitBytes", events.payloadLimitBytes);
            if (events.retry !== undefined) {
                if (typeof events.retry !== "object" || events.retry === null) {
                    errors.push({ field: "events.retry", message: "events.retry must be an object" });
                } else {
                    positive("retry.attempts", events.retry.attempts, 0);
                    positive("retry.baseDelayMs", events.retry.baseDelayMs, 0);
                    positive("retry.maxDelayMs", events.retry.maxDelayMs, 0);
                    if (
                        events.retry.backoff !== undefined &&
                        !["fixed", "linear", "exponential"].includes(events.retry.backoff)
                    ) {
                        errors.push({
                            field: "events.retry.backoff",
                            message: "events.retry.backoff must be fixed, linear or exponential",
                            expected: "fixed|linear|exponential",
                            received: String(events.retry.backoff),
                        });
                    }
                    checkBoolean(errors, events.retry, "jitter");
                }
            }
            if (events.dlq !== undefined) {
                if (typeof events.dlq !== "object" || events.dlq === null) {
                    errors.push({ field: "events.dlq", message: "events.dlq must be an object" });
                } else {
                    checkBoolean(errors, events.dlq, "enabled");
                    checkString(errors, events.dlq, "suffix");
                }
            }
            if (events.idempotency !== undefined) {
                if (typeof events.idempotency !== "object" || events.idempotency === null) {
                    errors.push({ field: "events.idempotency", message: "events.idempotency must be an object" });
                } else {
                    checkBoolean(errors, events.idempotency, "enabled");
                    positive("idempotency.ttlMs", events.idempotency.ttlMs);
                }
            }
            if (events.outbox !== undefined) {
                if (typeof events.outbox !== "object" || events.outbox === null) {
                    errors.push({ field: "events.outbox", message: "events.outbox must be an object" });
                } else {
                    checkBoolean(errors, events.outbox, "enabled");
                    positive("outbox.intervalMs", events.outbox.intervalMs);
                    positive("outbox.batchSize", events.outbox.batchSize);
                }
            }
            if (events.shutdown !== undefined) {
                if (typeof events.shutdown !== "object" || events.shutdown === null) {
                    errors.push({ field: "events.shutdown", message: "events.shutdown must be an object" });
                } else {
                    positive("shutdown.drainTimeoutMs", events.shutdown.drainTimeoutMs, 0);
                }
            }
            if (events.transports !== undefined) {
                if (typeof events.transports !== "object" || events.transports === null) {
                    errors.push({ field: "events.transports", message: "events.transports must be an object" });
                } else {
                    for (const [name, transport] of Object.entries(events.transports as Record<string, any>)) {
                        if (!transport || typeof transport !== "object") {
                            errors.push({
                                field: `events.transports.${name}`,
                                message: `events.transports.${name} must be an object`,
                            });
                            continue;
                        }
                        if (typeof transport.type !== "string" || !transport.type.trim()) {
                            errors.push({
                                field: `events.transports.${name}.type`,
                                message: `events.transports.${name}.type must be a non-empty string`,
                            });
                        }
                        if (transport.urlEnv !== undefined && typeof transport.urlEnv !== "string") {
                            errors.push({
                                field: `events.transports.${name}.urlEnv`,
                                message: `events.transports.${name}.urlEnv must be an environment variable name`,
                            });
                        }
                    }
                }
            }
        }
    }

    if (config.auth !== undefined) {
        const auth = config.auth;
        if (typeof auth !== "object" || auth === null) {
            errors.push({ field: "auth", message: "auth must be an object" });
        } else {
            checkBoolean(errors, auth, "enabled");
            checkString(errors, auth, "defaultStrategy");
            if (auth.challenge !== undefined && !["bearer", "basic", "none"].includes(auth.challenge)) {
                errors.push({
                    field: "auth.challenge",
                    message: "auth.challenge must be bearer, basic or none",
                    expected: "bearer|basic|none",
                    received: String(auth.challenge),
                });
            }
            if (auth.strategies !== undefined) {
                if (typeof auth.strategies !== "object" || auth.strategies === null) {
                    errors.push({ field: "auth.strategies", message: "auth.strategies must be an object" });
                } else {
                    for (const [name, strategy] of Object.entries(auth.strategies as Record<string, any>)) {
                        if (!strategy || typeof strategy !== "object") {
                            errors.push({
                                field: `auth.strategies.${name}`,
                                message: `auth.strategies.${name} must be an object`,
                            });
                            continue;
                        }
                        if (
                            !["jwt", "bearer", "local", "api-key", "oauth2", "oidc", "custom"].includes(strategy.type)
                        ) {
                            errors.push({
                                field: `auth.strategies.${name}.type`,
                                message: `auth.strategies.${name}.type must be a supported strategy`,
                                expected: "jwt|bearer|local|api-key|oauth2|oidc|custom",
                                received: String(strategy.type),
                            });
                        }
                        if (
                            strategy.secretEnv !== undefined &&
                            (typeof strategy.secretEnv !== "string" || !strategy.secretEnv.trim())
                        ) {
                            errors.push({
                                field: `auth.strategies.${name}.secretEnv`,
                                message: `auth.strategies.${name}.secretEnv must be an environment variable name`,
                            });
                        }
                    }
                }
            }
            if (auth.session !== undefined) {
                const session = auth.session;
                if (!session || typeof session !== "object") {
                    errors.push({ field: "auth.session", message: "auth.session must be an object" });
                } else {
                    checkBoolean(errors, session, "enabled");
                    checkBoolean(errors, session, "rotate");
                    checkBoolean(errors, session, "csrf");
                    if (
                        session.store !== undefined &&
                        typeof session.store !== "string" &&
                        typeof session.store !== "object"
                    ) {
                        errors.push({
                            field: "auth.session.store",
                            message: "auth.session.store must be a name or a store object",
                        });
                    }
                    const ttl = session.ttlSec;
                    if (ttl !== undefined && (!Number.isInteger(ttl) || ttl < 1)) {
                        errors.push({
                            field: "auth.session.ttlSec",
                            message: "auth.session.ttlSec must be a positive integer",
                            expected: "integer >= 1",
                            received: String(ttl),
                        });
                    }
                    if (session.enabled && !session.cookie?.secretEnv) {
                        errors.push({
                            field: "auth.session.cookie.secretEnv",
                            message: "auth.session.cookie.secretEnv is required when sessions are enabled",
                            expected: "environment variable name",
                        });
                    }
                }
            }
        }
    }

    if (config.graphql !== undefined) {
        const graphql = config.graphql;
        if (typeof graphql !== "object" || graphql === null) {
            errors.push({ field: "graphql", message: "graphql must be an object" });
        } else {
            checkBoolean(errors, graphql, "enabled");
            checkString(errors, graphql, "path");
            if (graphql.path !== undefined && (typeof graphql.path !== "string" || !graphql.path.startsWith("/"))) {
                errors.push({
                    field: "graphql.path",
                    message: "graphql.path must be an absolute path",
                    expected: "string starting with /",
                });
            }
            if (graphql.limits !== undefined) {
                const limits = graphql.limits;
                if (!limits || typeof limits !== "object") {
                    errors.push({ field: "graphql.limits", message: "graphql.limits must be an object" });
                } else {
                    for (const key of [
                        "depth",
                        "complexity",
                        "aliases",
                        "documentBytes",
                        "variableBytes",
                        "timeoutMs",
                        "rateLimitPerMinute",
                    ]) {
                        const value = (limits as any)[key];
                        if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
                            errors.push({
                                field: `graphql.limits.${key}`,
                                message: `graphql.limits.${key} must be a non-negative integer`,
                                expected: "integer >= 0",
                                received: String(value),
                            });
                        }
                    }
                }
            }
            if (graphql.subscriptions !== undefined) {
                const subscriptions = graphql.subscriptions;
                if (!subscriptions || typeof subscriptions !== "object") {
                    errors.push({ field: "graphql.subscriptions", message: "graphql.subscriptions must be an object" });
                } else if (
                    subscriptions.transports !== undefined &&
                    (!Array.isArray(subscriptions.transports) ||
                        subscriptions.transports.some((transport: any) => !["sse", "websocket"].includes(transport)))
                ) {
                    errors.push({
                        field: "graphql.subscriptions.transports",
                        message: "graphql.subscriptions.transports must contain sse and/or websocket",
                    });
                }
            }
        }
    }

    if (config.bull !== undefined) {
        const bull = config.bull;
        if (typeof bull !== "object" || bull === null) {
            errors.push({ field: "bull", message: "bull must be an object" });
        } else {
            checkBoolean(errors, bull, "enabled");
            checkString(errors, bull, "prefix");
            if (bull.queues !== undefined) {
                if (typeof bull.queues !== "object" || bull.queues === null) {
                    errors.push({ field: "bull.queues", message: "bull.queues must be an object" });
                } else {
                    for (const [name, queue] of Object.entries(bull.queues as Record<string, any>)) {
                        if (!queue || typeof queue !== "object") {
                            errors.push({
                                field: `bull.queues.${name}`,
                                message: `bull.queues.${name} must be an object`,
                            });
                            continue;
                        }
                        if (
                            queue.concurrency !== undefined &&
                            (!Number.isInteger(queue.concurrency) || queue.concurrency < 1)
                        ) {
                            errors.push({
                                field: `bull.queues.${name}.concurrency`,
                                message: `bull.queues.${name}.concurrency must be a positive integer`,
                                expected: "integer >= 1",
                            });
                        }
                    }
                }
            }
            if (bull.board?.enabled && bull.board.strategy === undefined) {
                errors.push({
                    field: "bull.board.strategy",
                    message: "bull.board.strategy is required when the board is enabled",
                });
            }
        }
    }

    if (config.cqrs !== undefined) {
        const cqrs = config.cqrs;
        if (typeof cqrs !== "object" || cqrs === null) {
            errors.push({ field: "cqrs", message: "cqrs must be an object" });
        } else {
            checkBoolean(errors, cqrs, "enabled");
            checkBoolean(errors, cqrs, "allowCommandDispatchFromQuery");
            for (const key of ["maxDepth", "timeoutMs"]) {
                const value = (cqrs as any)[key];
                if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
                    errors.push({
                        field: `cqrs.${key}`,
                        message: `cqrs.${key} must be a non-negative integer`,
                        expected: "integer >= 0",
                        received: String(value),
                    });
                }
            }
            if (cqrs.idempotency !== undefined) {
                checkBoolean(errors, cqrs.idempotency, "enabled");
                const ttl = cqrs.idempotency?.ttlMs;
                if (ttl !== undefined && (!Number.isInteger(ttl) || ttl < 1)) {
                    errors.push({
                        field: "cqrs.idempotency.ttlMs",
                        message: "cqrs.idempotency.ttlMs must be a positive integer",
                        expected: "integer >= 1",
                    });
                }
            }
        }
    }

    if (config.modules !== undefined) {
        if (typeof config.modules !== "object" || config.modules === null) {
            errors.push({ field: "modules", message: "modules must be an object" });
        } else {
            checkBoolean(errors, config.modules, "enabled");
            checkBoolean(errors, config.modules, "strict");
            if (
                config.modules.install !== undefined &&
                (!Array.isArray(config.modules.install) ||
                    config.modules.install.some((name: any) => typeof name !== "string" || !name.trim()))
            ) {
                errors.push({
                    field: "modules.install",
                    message: "modules.install must be an array of non-empty strings",
                    expected: "string[]",
                });
            }
            if (
                config.modules.modules !== undefined &&
                (typeof config.modules.modules !== "object" || config.modules.modules === null)
            ) {
                errors.push({ field: "modules.modules", message: "modules.modules must be an object" });
            }
        }
    }

    if (config.ai !== undefined) {
        if (typeof config.ai !== "object" || config.ai === null) {
            errors.push({ field: "ai", message: "ai must be an object" });
        } else {
            checkBoolean(errors, config.ai, "enabled");
            checkNonEmptyString(errors, config.ai, "provider", "ai.provider");
            checkNonEmptyString(errors, config.ai, "model", "ai.model");
            if (
                config.ai.providers !== undefined &&
                (typeof config.ai.providers !== "object" || config.ai.providers === null)
            ) {
                errors.push({ field: "ai.providers", message: "ai.providers must be an object" });
            }
        }
    }

    if (config.agents !== undefined) {
        if (typeof config.agents !== "object" || config.agents === null) {
            errors.push({ field: "agents", message: "agents must be an object" });
        } else {
            checkBoolean(errors, config.agents, "enabled");
            for (const key of ["maxSteps", "timeoutMs"]) {
                const value = (config.agents as any)[key];
                if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
                    errors.push({
                        field: `agents.${key}`,
                        message: `agents.${key} must be a non-negative integer`,
                        expected: "integer >= 0",
                        received: String(value),
                    });
                }
            }
        }
    }

    if (config.vault !== undefined) {
        if (typeof config.vault !== "object" || config.vault === null) {
            errors.push({ field: "vault", message: "vault must be an object" });
        } else {
            checkBoolean(errors, config.vault, "enabled");
            checkNonEmptyString(errors, config.vault, "provider", "vault.provider");
            checkNonEmptyString(errors, config.vault, "masterKeyEnv", "vault.masterKeyEnv");
            checkNonEmptyString(errors, config.vault, "defaultKeyId", "vault.defaultKeyId");
            const rotationDays = config.vault.rotationDays;
            if (rotationDays !== undefined && (!Number.isInteger(rotationDays) || rotationDays < 0)) {
                errors.push({
                    field: "vault.rotationDays",
                    message: "vault.rotationDays must be a non-negative integer",
                    expected: "integer >= 0",
                });
            }
        }
    }

    if (config.pqc !== undefined) {
        if (typeof config.pqc !== "object" || config.pqc === null) {
            errors.push({ field: "pqc", message: "pqc must be an object" });
        } else {
            for (const field of ["enabled", "enforceHybrid", "allowLegacyDecrypt"]) {
                if (config.pqc[field] !== undefined && typeof config.pqc[field] !== "boolean") {
                    errors.push({
                        field: `pqc.${field}`,
                        message: `pqc.${field} must be a boolean`,
                        expected: "boolean",
                        received: describe(config.pqc[field]),
                    });
                }
            }
            checkNonEmptyString(errors, config.pqc, "provider", "pqc.provider");
            checkNonEmptyString(errors, config.pqc, "defaultKeyId", "pqc.defaultKeyId");
            if (config.pqc.defaultScheme !== undefined && !isPqcScheme(config.pqc.defaultScheme)) {
                errors.push({
                    field: "pqc.defaultScheme",
                    message: `pqc.defaultScheme must be one of ${PQC_SCHEME_IDS.join(", ")}`,
                    expected: PQC_SCHEME_IDS.join("|"),
                    received: String(config.pqc.defaultScheme),
                });
            }
            if (config.pqc.defaultSignature !== undefined && !isSignatureAlgorithm(config.pqc.defaultSignature)) {
                errors.push({
                    field: "pqc.defaultSignature",
                    message: `pqc.defaultSignature must be one of ${PQC_SIGNATURE_ALGORITHMS.join(", ")}`,
                    expected: PQC_SIGNATURE_ALGORITHMS.join("|"),
                    received: String(config.pqc.defaultSignature),
                });
            }
            const maxPayloadBytes = config.pqc.maxPayloadBytes;
            if (maxPayloadBytes !== undefined && (!Number.isInteger(maxPayloadBytes) || maxPayloadBytes < 1)) {
                errors.push({
                    field: "pqc.maxPayloadBytes",
                    message: "pqc.maxPayloadBytes must be a positive integer",
                    expected: "integer >= 1",
                    received: String(maxPayloadBytes),
                });
            }
        }
    }

    if (config.kits !== undefined) {
        if (typeof config.kits !== "object" || config.kits === null) {
            errors.push({ field: "kits", message: "kits must be an object" });
        } else {
            checkBoolean(errors, config.kits, "enabled");
            if (
                config.kits.install !== undefined &&
                (!Array.isArray(config.kits.install) ||
                    config.kits.install.some((name: any) => typeof name !== "string" || !name.trim()))
            ) {
                errors.push({
                    field: "kits.install",
                    message: "kits.install must be an array of non-empty strings",
                    expected: "string[]",
                });
            }
        }
    }

    if (config.http2 !== undefined) checkBoolean(errors, config, "http2");
    if (config.reusePort !== undefined) checkBoolean(errors, config, "reusePort");
    if (config.idleTimeout !== undefined) {
        if (!Number.isInteger(config.idleTimeout) || config.idleTimeout < 0 || config.idleTimeout > 960) {
            errors.push({
                field: "idleTimeout",
                message: "idleTimeout must be an integer between 0 and 960 seconds",
                expected: "integer(0..960)",
                received: String(config.idleTimeout),
            });
        }
    }
    if (config.http2 === true) {
        const sources = Array.isArray(config.https) ? config.https : config.https ? [config.https] : [];
        const tls =
            sources.find((entry: any) => entry?.enabled === true && entry?.certificate) ??
            sources.find((entry: any) => entry?.enabled === true);
        const certificate = tls?.certificate;
        const validCertificate = Boolean(
            tls?.enabled === true &&
            certificate &&
            typeof certificate.cert === "string" &&
            certificate.cert.trim() &&
            typeof certificate.key === "string" &&
            certificate.key.trim(),
        );
        if (!validCertificate) {
            errors.push({
                field: "http2",
                message: "http2 requires https.enabled with a non-empty certificate and key on Bun",
                expected: "https.enabled=true with certificate.cert and certificate.key",
                received: certificate ? "incomplete certificate" : "no TLS certificate",
            });
        }
    }

    if (config.compression !== undefined) {
        if (typeof config.compression !== "object" || config.compression === null) {
            errors.push({ field: "compression", message: "compression must be an object" });
        } else {
            const compression = config.compression;
            checkBoolean(errors, compression, "enabled");
            const threshold = compression.threshold ?? compression.minBytes;
            if (threshold !== undefined && (!Number.isInteger(threshold) || threshold < 0)) {
                errors.push({
                    field: "compression.threshold",
                    message: "compression.threshold must be a non-negative integer",
                    expected: "integer >= 0",
                    received: String(threshold),
                });
            }
            if (compression.encodings !== undefined) {
                const allowed = ["br", "gzip", "deflate"];
                if (
                    !Array.isArray(compression.encodings) ||
                    compression.encodings.some((encoding: any) => !allowed.includes(encoding))
                ) {
                    errors.push({
                        field: "compression.encodings",
                        message: "compression.encodings must be an array of br, gzip or deflate",
                        expected: "array(br|gzip|deflate)",
                        received: describe(compression.encodings),
                    });
                }
            }
            if (
                compression.level !== undefined &&
                (!Number.isInteger(compression.level) || compression.level < 0 || compression.level > 11)
            ) {
                errors.push({
                    field: "compression.level",
                    message: "compression.level must be an integer between 0 and 11",
                    expected: "integer(0..11)",
                    received: String(compression.level),
                });
            }
        }
    }

    if (config.build !== undefined) {
        if (typeof config.build !== "object" || config.build === null) {
            errors.push({ field: "build", message: "build must be an object" });
        } else {
            const build = config.build;
            if (build.backend !== undefined && !["esbuild", "bun"].includes(build.backend)) {
                errors.push({
                    field: "build.backend",
                    message: "build.backend must be 'esbuild' or 'bun'",
                    expected: "esbuild|bun",
                    received: String(build.backend),
                });
            }
            for (const field of [
                "aot",
                "trim",
                "obfuscate",
                "allowCodeFromDisk",
                "noCompileRuntime",
                "development",
                "autoloadBunfig",
                "autoloadDotenv",
                "dts",
                "library",
                "keepNames",
                "preserveSymlinks",
                "absPaths",
                "inputSourcemaps",
                "splitting",
                "allowOverwrite",
            ]) {
                if (build[field] !== undefined && typeof build[field] !== "boolean") {
                    errors.push({
                        field: `build.${field}`,
                        message: `build.${field} must be a boolean`,
                        expected: "boolean",
                        received: describe(build[field]),
                    });
                }
            }
            if (build.sourcemap !== undefined && !["none", "inline", "external", "linked"].includes(build.sourcemap)) {
                errors.push({
                    field: "build.sourcemap",
                    message: "build.sourcemap must be none, inline, external or linked",
                    expected: "none|inline|external|linked",
                    received: String(build.sourcemap),
                });
            }
            if (
                build.explain !== undefined &&
                typeof build.explain !== "boolean" &&
                !["trim", "json", "guards", "allocations"].includes(String(build.explain))
            ) {
                errors.push({
                    field: "build.explain",
                    message: "build.explain must be a boolean or trim/json/guards/allocations",
                    expected: "boolean|trim|json|guards|allocations",
                    received: String(build.explain),
                });
            }
            if (
                build.disallowCodeGeneration !== undefined &&
                typeof build.disallowCodeGeneration !== "boolean" &&
                build.disallowCodeGeneration !== "strict"
            ) {
                errors.push({
                    field: "build.disallowCodeGeneration",
                    message: "build.disallowCodeGeneration must be a boolean or 'strict'",
                    expected: "boolean|strict",
                    received: String(build.disallowCodeGeneration),
                });
            }
            if (
                build.assets !== undefined &&
                (!Array.isArray(build.assets) ||
                    build.assets.some((asset: any) => typeof asset !== "string" || !asset.trim()))
            ) {
                errors.push({
                    field: "build.assets",
                    message: "build.assets must be an array of non-empty strings",
                    expected: "string[]",
                });
            }
            if (
                build.archive !== undefined &&
                build.archive !== false &&
                !["zip", "tar", "tar.gz"].includes(String(build.archive))
            ) {
                errors.push({
                    field: "build.archive",
                    message: "build.archive must be zip, tar, tar.gz or false",
                    expected: "zip|tar|tar.gz|false",
                    received: String(build.archive),
                });
            }
            if (
                build.legalComments !== undefined &&
                !["none", "inline", "eof", "linked", "external"].includes(build.legalComments)
            ) {
                errors.push({
                    field: "build.legalComments",
                    message: "build.legalComments must be none, inline, eof, linked or external",
                    expected: "none|inline|eof|linked|external",
                });
            }
            if (build.jsxRuntime !== undefined && !["automatic", "classic", "preserve"].includes(build.jsxRuntime)) {
                errors.push({
                    field: "build.jsxRuntime",
                    message: "build.jsxRuntime must be automatic, classic or preserve",
                    expected: "automatic|classic|preserve",
                });
            }
            for (const field of ["outfile", "outdir", "cssTarget", "jsxFactory", "jsxFragment", "jsxImportSource"]) {
                if (build[field] !== undefined && typeof build[field] !== "string") {
                    errors.push({
                        field: `build.${field}`,
                        message: `build.${field} must be a string`,
                        expected: "string",
                    });
                }
            }
            if (build.lineLimit !== undefined && (!Number.isInteger(build.lineLimit) || build.lineLimit < 1)) {
                errors.push({
                    field: "build.lineLimit",
                    message: "build.lineLimit must be a positive integer",
                    expected: "integer >= 1",
                    received: String(build.lineLimit),
                });
            }
            for (const field of ["aotOrder", "entrypoints", "entries", "external", "drop"]) {
                if (
                    build[field] !== undefined &&
                    (!Array.isArray(build[field]) ||
                        build[field].some((item: any) => typeof item !== "string" || !item.trim()))
                ) {
                    errors.push({
                        field: `build.${field}`,
                        message: `build.${field} must be an array of non-empty strings`,
                        expected: "string[]",
                    });
                }
            }
            if (build.define !== undefined) {
                if (
                    typeof build.define !== "object" ||
                    build.define === null ||
                    Array.isArray(build.define) ||
                    Object.values(build.define).some((value: any) => typeof value !== "string")
                ) {
                    errors.push({
                        field: "build.define",
                        message: "build.define must be an object with string values",
                        expected: "Record<string, string>",
                    });
                }
            }
            if (build.loaders !== undefined) {
                if (typeof build.loaders !== "object" || build.loaders === null || Array.isArray(build.loaders)) {
                    errors.push({
                        field: "build.loaders",
                        message: "build.loaders must be an object mapping extensions to Bun loaders",
                        expected: 'Record<".ext", string>',
                    });
                } else {
                    for (const [extension, loader] of Object.entries(build.loaders)) {
                        if (!extension.startsWith(".")) {
                            errors.push({
                                field: `build.loaders.${extension}`,
                                message: "Bun loader extensions must start with a dot",
                                expected: ".ext",
                                received: extension,
                            });
                        }
                        if (typeof loader !== "string" || !loader.trim()) {
                            errors.push({
                                field: `build.loaders.${extension}`,
                                message: "Bun loader names must be non-empty strings",
                                expected: "string",
                                received: describe(loader),
                            });
                        }
                    }
                }
            }
            if (
                build.tsconfigRaw !== undefined &&
                typeof build.tsconfigRaw !== "string" &&
                (typeof build.tsconfigRaw !== "object" ||
                    build.tsconfigRaw === null ||
                    Array.isArray(build.tsconfigRaw))
            ) {
                errors.push({
                    field: "build.tsconfigRaw",
                    message: "build.tsconfigRaw must be a JSON string or an object",
                    expected: "string|object",
                    received: describe(build.tsconfigRaw),
                });
            }
            if (build.target !== undefined && !["bun", "node"].includes(String(build.target))) {
                errors.push({
                    field: "build.target",
                    message: "build.target must be 'bun' or 'node'",
                    expected: "bun|node",
                    received: String(build.target),
                });
            }
            if (build.minify !== undefined) {
                if (
                    typeof build.minify !== "boolean" &&
                    (typeof build.minify !== "object" || build.minify === null || Array.isArray(build.minify))
                ) {
                    errors.push({
                        field: "build.minify",
                        message: "build.minify must be a boolean or an object",
                        expected: "boolean|object",
                        received: describe(build.minify),
                    });
                }
            }
        }
    }

    if (config.http !== undefined) {
        if (typeof config.http !== "object" || config.http === null) {
            errors.push({ field: "http", message: "http must be an object" });
        } else {
            if (
                config.http.allowedHosts !== undefined &&
                (!Array.isArray(config.http.allowedHosts) ||
                    config.http.allowedHosts.some((host: any) => typeof host !== "string" || !host.trim()))
            ) {
                errors.push({
                    field: "http.allowedHosts",
                    message: "http.allowedHosts must be an array of non-empty strings",
                    expected: "string[]",
                });
            }
            const session = config.http.session;
            if (session !== undefined) {
                if (typeof session !== "object" || session === null) {
                    errors.push({ field: "http.session", message: "http.session must be an object" });
                } else {
                    if (
                        session.proxy !== undefined &&
                        session.proxy !== false &&
                        typeof session.proxy !== "string" &&
                        (typeof session.proxy !== "object" || session.proxy === null)
                    ) {
                        errors.push({
                            field: "http.session.proxy",
                            message: "http.session.proxy must be a URL string, false or an object",
                            expected: "string|false|object",
                            received: describe(session.proxy),
                        });
                    }
                    if (session.keepAlive !== undefined && typeof session.keepAlive !== "boolean") {
                        if (typeof session.keepAlive !== "object" || session.keepAlive === null) {
                            errors.push({
                                field: "http.session.keepAlive",
                                message: "http.session.keepAlive must be a boolean or an object",
                                expected: "boolean|object",
                            });
                        } else {
                            const idle = session.keepAlive.idleTimeout;
                            if (
                                idle !== undefined &&
                                (typeof idle !== "number" || !Number.isFinite(idle) || idle < 0)
                            ) {
                                errors.push({
                                    field: "http.session.keepAlive.idleTimeout",
                                    message: "http.session.keepAlive.idleTimeout must be a non-negative number",
                                    expected: "number >= 0",
                                });
                            }
                            const maxIdle = session.keepAlive.maxIdleSockets;
                            if (maxIdle !== undefined && (!Number.isInteger(maxIdle) || maxIdle < 0)) {
                                errors.push({
                                    field: "http.session.keepAlive.maxIdleSockets",
                                    message: "http.session.keepAlive.maxIdleSockets must be a non-negative integer",
                                    expected: "integer >= 0",
                                });
                            }
                        }
                    }
                    if (session.unix !== undefined && (typeof session.unix !== "string" || !session.unix.trim())) {
                        errors.push({
                            field: "http.session.unix",
                            message: "http.session.unix must be a non-empty path string",
                            expected: "string",
                            received: describe(session.unix),
                        });
                    }
                    if (
                        session.tls !== undefined &&
                        (typeof session.tls !== "object" || session.tls === null || Array.isArray(session.tls))
                    ) {
                        errors.push({
                            field: "http.session.tls",
                            message: "http.session.tls must be an object",
                            expected: "object",
                        });
                    }
                    if (session.proxy !== undefined && typeof session.proxy === "object" && session.proxy !== null) {
                        const proxyUrl = (session.proxy as any).url;
                        if (
                            proxyUrl !== undefined &&
                            proxyUrl !== false &&
                            (typeof proxyUrl !== "string" || !proxyUrl.trim())
                        ) {
                            errors.push({
                                field: "http.session.proxy.url",
                                message: "http.session.proxy.url must be a URL string or false",
                                expected: "string|false",
                                received: describe(proxyUrl),
                            });
                        }
                    }
                }
            }
        }
    }

    if (config.security !== undefined) {
        if (typeof config.security !== "object" || config.security === null) {
            errors.push({ field: "security", message: "security must be an object" });
        } else {
            const value = config.security.disallowCodeGeneration;
            if (value !== undefined && typeof value !== "boolean" && value !== "strict") {
                errors.push({
                    field: "security.disallowCodeGeneration",
                    message: "security.disallowCodeGeneration must be a boolean or 'strict'",
                    expected: "boolean|strict",
                    received: describe(value),
                });
            }
            if (
                config.security.allowedHosts !== undefined &&
                (!Array.isArray(config.security.allowedHosts) ||
                    config.security.allowedHosts.some((host: any) => typeof host !== "string" || !host.trim()))
            ) {
                errors.push({
                    field: "security.allowedHosts",
                    message: "security.allowedHosts must be an array of non-empty strings",
                    expected: "string[]",
                });
            }
        }
    }

    if (config.websocket !== undefined) {
        if (typeof config.websocket !== "object" || config.websocket === null) {
            errors.push({ field: "websocket", message: "websocket must be an object" });
        } else {
            const backpressure = config.websocket.backpressure;
            if (backpressure !== undefined && typeof backpressure !== "boolean") {
                if (typeof backpressure !== "object" || backpressure === null) {
                    errors.push({
                        field: "websocket.backpressure",
                        message: "websocket.backpressure must be a boolean or an object",
                        expected: "boolean|object",
                    });
                } else {
                    const highWaterMark = backpressure.highWaterMark;
                    if (highWaterMark !== undefined && (!Number.isInteger(highWaterMark) || highWaterMark < 1)) {
                        errors.push({
                            field: "websocket.backpressure.highWaterMark",
                            message: "websocket.backpressure.highWaterMark must be a positive integer",
                            expected: "integer >= 1",
                        });
                    }
                    const maxBytes = backpressure.maxBytes;
                    if (maxBytes !== undefined && (!Number.isInteger(maxBytes) || maxBytes < 1)) {
                        errors.push({
                            field: "websocket.backpressure.maxBytes",
                            message: "websocket.backpressure.maxBytes must be a positive integer",
                            expected: "integer >= 1",
                        });
                    }
                    if (backpressure.enabled !== undefined && typeof backpressure.enabled !== "boolean") {
                        errors.push({
                            field: "websocket.backpressure.enabled",
                            message: "websocket.backpressure.enabled must be a boolean",
                            expected: "boolean",
                        });
                    }
                }
            }
        }
    }

    return { valid: errors.length === 0, errors };
}

export class ConfigValidationError extends Error {
    constructor(public readonly errors: ConfigFieldError[]) {
        super(
            `Invalid Raiton configuration:\n${errors.map((error) => `- ${error.field}: ${error.message}`).join("\n")}`,
        );
        this.name = "ConfigValidationError";
    }
}

/**
 * JSON Schema published for editors (autocomplete) and external validators.
 */
export function getConfigJsonSchema(): Record<string, any> {
    return {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        $id: "https://raiton.protorians.dev/schemas/config-1.0.0.json",
        title: "Raiton project configuration",
        type: "object",
        additionalProperties: true,
        properties: {
            rootDir: { type: "string", minLength: 1, default: "./source" },
            version: { type: "string" },
            port: { type: "integer", minimum: 1, maximum: 65535 },
            hostname: { type: "string" },
            protocole: { enum: ["http", "https"] },
            pathname: { type: "string" },
            prefix: { type: "string" },
            develop: { type: "boolean" },
            verbose: { type: "boolean" },
            http2: { type: "boolean", default: false, description: "Enable HTTP/2 on Bun (requires TLS)." },
            reusePort: { type: "boolean", default: false, description: "Explicitly reuse the listening port." },
            idleTimeout: { type: "integer", minimum: 0, maximum: 960, description: "Idle timeout in seconds." },
            compression: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    threshold: { type: "integer", minimum: 0, default: 1024 },
                    encodings: { type: "array", items: { enum: ["br", "gzip", "deflate"] }, default: ["br", "gzip"] },
                    level: { type: "integer", minimum: 0, maximum: 11 },
                    minBytes: { type: "integer", minimum: 0 },
                },
            },
            build: {
                type: "object",
                properties: {
                    backend: { enum: ["esbuild", "bun"], default: "esbuild" },
                    aot: { type: "boolean", default: false },
                    trim: { type: "boolean", default: false },
                    outfile: { type: "string" },
                    outdir: { type: "string" },
                    assets: { type: "array", items: { type: "string" } },
                    sourcemap: { enum: ["none", "inline", "external", "linked"] },
                    obfuscate: { type: "boolean", default: false },
                    allowCodeFromDisk: { type: "boolean", default: false },
                    explain: { oneOf: [{ type: "boolean" }, { enum: ["trim", "json", "guards", "allocations"] }] },
                    noCompileRuntime: { type: "boolean", default: false },
                    aotOrder: { type: "array", items: { type: "string" } },
                    development: { type: "boolean" },
                    autoloadBunfig: { type: "boolean", default: false },
                    autoloadDotenv: { type: "boolean", default: false },
                    disallowCodeGeneration: { oneOf: [{ type: "boolean" }, { const: "strict" }] },
                    dts: { type: "boolean", default: false },
                    library: { type: "boolean", default: false },
                    loaders: { type: "object", additionalProperties: { type: "string" } },
                    cssTarget: { type: "string" },
                    keepNames: { type: "boolean" },
                    drop: { type: "array", items: { type: "string" } },
                    legalComments: { enum: ["none", "inline", "eof", "linked", "external"] },
                    jsxRuntime: { enum: ["automatic", "classic", "preserve"] },
                    jsxFactory: { type: "string" },
                    jsxFragment: { type: "string" },
                    jsxImportSource: { type: "string" },
                    lineLimit: { type: "integer", minimum: 1 },
                    tsconfigRaw: { oneOf: [{ type: "string" }, { type: "object" }] },
                    preserveSymlinks: { type: "boolean" },
                    absPaths: { type: "boolean" },
                    inputSourcemaps: { type: "boolean" },
                    entrypoints: { type: "array", items: { type: "string" } },
                    external: { type: "array", items: { type: "string" } },
                    define: { type: "object", additionalProperties: { type: "string" } },
                    minify: { oneOf: [{ type: "boolean" }, { type: "object" }] },
                    splitting: { type: "boolean" },
                    target: { enum: ["bun", "node"] },
                    archive: { oneOf: [{ type: "boolean" }, { enum: ["zip", "tar", "tar.gz"] }] },
                    archiveOutfile: { type: "string" },
                },
            },
            http: {
                type: "object",
                properties: {
                    allowedHosts: { type: "array", items: { type: "string" } },
                    session: {
                        type: "object",
                        properties: {
                            proxy: { oneOf: [{ type: "string" }, { type: "boolean" }, { type: "object" }] },
                            tls: { type: "object" },
                            keepAlive: {
                                oneOf: [
                                    { type: "boolean" },
                                    {
                                        type: "object",
                                        properties: {
                                            enabled: { type: "boolean" },
                                            idleTimeout: { type: "number", minimum: 0 },
                                            maxIdleSockets: { type: "integer", minimum: 0 },
                                        },
                                    },
                                ],
                            },
                            unix: { type: "string" },
                        },
                    },
                },
            },
            security: {
                type: "object",
                properties: {
                    disallowCodeGeneration: { oneOf: [{ type: "boolean" }, { const: "strict" }], default: false },
                    allowedHosts: { type: "array", items: { type: "string" } },
                },
            },
            websocket: {
                type: "object",
                properties: {
                    backpressure: {
                        oneOf: [
                            { type: "boolean" },
                            {
                                type: "object",
                                properties: {
                                    enabled: { type: "boolean", default: true },
                                    highWaterMark: { type: "integer", minimum: 1, default: 64 },
                                    maxBytes: { type: "integer", minimum: 1 },
                                },
                            },
                        ],
                    },
                },
            },
            orm: {
                description: "Persistence layer used by the project: an ORM name or detailed options.",
                oneOf: [
                    { enum: [...ORM_TYPES] },
                    {
                        type: "object",
                        required: ["type"],
                        properties: {
                            type: { enum: [...ORM_TYPES] },
                            directory: {
                                type: "string",
                                minLength: 1,
                                description: "Relative directory containing the generated integration kit.",
                                default: "source/database",
                            },
                            token: { type: "string", minLength: 1 },
                            connectionStringEnv: { type: "string", minLength: 1, default: "DATABASE_URL" },
                        },
                    },
                ],
            },
            artifacts: {
                type: "object",
                properties: {
                    types: { type: "array", items: { type: "string" }, uniqueItems: true },
                    mode: {
                        enum: ["scan", "glob", "static"],
                        default: "scan",
                        description:
                            "Artifact discovery mode: filesystem scan (default) or deterministic glob registry.",
                    },
                    bridge: {
                        oneOf: [{ type: "string", minLength: 1 }, { const: false }],
                        description: "Bridge file path relative to the workdir or rootDir; false disables discovery.",
                    },
                    packages: {
                        type: "boolean",
                        default: true,
                        description: "Discover direct dependencies declaring package.json#raiton.artifacts.",
                    },
                    packageAllowlist: {
                        type: "array",
                        items: { type: "string", minLength: 1 },
                        uniqueItems: true,
                        description: "Restrict package discovery to these direct dependencies.",
                    },
                },
            },
            observability: {
                type: "object",
                properties: {
                    mode: { enum: ["off", "metrics", "traces", "all"], default: "off" },
                    metricsPath: { type: "string", pattern: "^/" },
                    otelEndpoint: { type: "string", format: "uri" },
                    requestIdHeader: { type: "string" },
                    serviceName: { type: "string" },
                },
            },
            validation: {
                type: "object",
                properties: {
                    responses: { oneOf: [{ type: "boolean" }, { const: "auto" }] },
                },
            },
            shutdown: {
                type: "object",
                properties: { timeoutMs: { type: "integer", minimum: 0, default: 10000 } },
            },
            devPage: {
                type: "object",
                properties: {
                    enabled: { type: "boolean" },
                    path: { type: "string", pattern: "^/" },
                },
            },
            mcp: {
                type: "object",
                properties: {
                    exposeDestructive: { type: "boolean", default: false },
                    rateLimitPerMinute: { type: "integer", minimum: 0 },
                },
            },
            debug: {
                type: "object",
                properties: {
                    enabled: { type: "boolean" },
                    journal: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean" },
                            capacity: { type: "integer", minimum: 1, default: 1000 },
                            maxBodyBytes: { type: "integer", minimum: 0, default: 65536 },
                            capture: { enum: ["off", "metadata", "full"] },
                            ttlMs: { type: "integer", minimum: 0, default: 900000 },
                            sampleRate: { type: "number", minimum: 0, maximum: 1 },
                            redact: { type: "array", items: { type: "string" }, uniqueItems: true },
                        },
                    },
                    http: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean" },
                            basePath: { type: "string", pattern: "^/", default: "/__raiton" },
                            loopbackOnly: { type: "boolean", default: true },
                            tokenEnv: { type: "string", default: "RAITON_DEBUG_TOKEN" },
                        },
                    },
                    mcp: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean" },
                            path: { type: "string", pattern: "^/", default: "/__raiton/mcp" },
                        },
                    },
                    replay: {
                        type: "object",
                        properties: {
                            allowUnsafeMethods: { type: "boolean", default: false },
                        },
                    },
                },
            },
            events: {
                type: "object",
                properties: {
                    enabled: { type: "boolean" },
                    defaultTransport: { type: "string", minLength: 1 },
                    serviceName: { type: "string" },
                    defaultConcurrency: { type: "integer", minimum: 1 },
                    prefetch: { type: "integer", minimum: 0 },
                    maxInFlight: { type: "integer", minimum: 1 },
                    payloadLimitBytes: { type: "integer", minimum: 1 },
                    failFast: { type: "boolean" },
                    retry: {
                        type: "object",
                        properties: {
                            attempts: { type: "integer", minimum: 0 },
                            backoff: { enum: ["fixed", "linear", "exponential"] },
                            baseDelayMs: { type: "integer", minimum: 0 },
                            maxDelayMs: { type: "integer", minimum: 0 },
                            jitter: { type: "boolean" },
                        },
                    },
                    dlq: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean" },
                            suffix: { type: "string" },
                        },
                    },
                    idempotency: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean" },
                            ttlMs: { type: "integer", minimum: 1 },
                        },
                    },
                    outbox: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean" },
                            intervalMs: { type: "integer", minimum: 1 },
                            batchSize: { type: "integer", minimum: 1 },
                        },
                    },
                    shutdown: {
                        type: "object",
                        properties: {
                            drainTimeoutMs: { type: "integer", minimum: 0 },
                        },
                    },
                    transports: {
                        type: "object",
                        additionalProperties: {
                            type: "object",
                            required: ["type"],
                            properties: {
                                type: { type: "string", minLength: 1 },
                                urlEnv: { type: "string" },
                                prefix: { type: "string" },
                                exchange: { type: "string" },
                                streamMaxLength: { type: "integer", minimum: 1 },
                            },
                        },
                    },
                },
            },
            auth: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    defaultStrategy: { type: "string" },
                    challenge: { enum: ["bearer", "basic", "none"] },
                    strategies: {
                        type: "object",
                        additionalProperties: {
                            type: "object",
                            required: ["type"],
                            properties: {
                                type: { enum: ["jwt", "bearer", "local", "api-key", "oauth2", "oidc", "custom"] },
                                enabled: { type: "boolean" },
                                order: { type: "integer" },
                                header: { type: "string" },
                                query: { type: "string" },
                                secretEnv: { type: "string" },
                                jwksUrlEnv: { type: "string" },
                                jwksUrl: { type: "string", format: "uri" },
                                issuer: { type: "string" },
                                audience: { oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] },
                                algorithms: { type: "array", items: { type: "string" } },
                                verify: { type: "string" },
                                usernameField: { type: "string" },
                                passwordField: { type: "string" },
                                authorizationUrl: { type: "string" },
                                tokenUrl: { type: "string" },
                                userInfoUrl: { type: "string" },
                                clientIdEnv: { type: "string" },
                                clientSecretEnv: { type: "string" },
                                redirectUrl: { type: "string" },
                                scopes: { type: "array", items: { type: "string" } },
                            },
                        },
                    },
                    session: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: false },
                            store: { oneOf: [{ type: "string" }, { type: "object" }] },
                            storeToken: { type: "string" },
                            rotate: { type: "boolean", default: true },
                            rotateEverySec: { type: "integer", minimum: 0 },
                            ttlSec: { type: "integer", minimum: 1 },
                            csrf: { type: "boolean", default: true },
                            csrfHeader: { type: "string" },
                            csrfCookie: { type: "string" },
                            cookie: {
                                type: "object",
                                properties: {
                                    name: { type: "string" },
                                    secretEnv: { type: "string" },
                                    httpOnly: { type: "boolean", default: true },
                                    secure: { oneOf: [{ type: "boolean" }, { const: "auto" }] },
                                    sameSite: { enum: ["lax", "strict", "none"] },
                                    path: { type: "string" },
                                    domain: { type: "string" },
                                    maxAgeSec: { type: "integer", minimum: 0 },
                                },
                            },
                        },
                    },
                    roles: {
                        type: "object",
                        properties: {
                            source: { type: "string" },
                            match: { enum: ["exact", "case-insensitive"] },
                        },
                    },
                    scopes: {
                        type: "object",
                        properties: {
                            source: { type: "string" },
                            separator: { type: "string" },
                            match: { enum: ["exact", "case-insensitive"] },
                        },
                    },
                    realm: { type: "string" },
                },
            },
            graphql: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    path: { type: "string", pattern: "^/", default: "/graphql" },
                    graphiql: { oneOf: [{ type: "boolean" }, { const: "auto" }] },
                    introspection: { oneOf: [{ type: "boolean" }, { const: "auto" }] },
                    maxBodyBytes: { type: "integer", minimum: 0 },
                    timeoutMs: { type: "integer", minimum: 0 },
                    limits: {
                        type: "object",
                        properties: {
                            depth: { type: "integer", minimum: 0, default: 10 },
                            complexity: { type: "integer", minimum: 0, default: 1000 },
                            aliases: { type: "integer", minimum: 0, default: 50 },
                            documentBytes: { type: "integer", minimum: 0 },
                            variableBytes: { type: "integer", minimum: 0 },
                            timeoutMs: { type: "integer", minimum: 0 },
                            rateLimitPerMinute: { type: "integer", minimum: 0 },
                        },
                    },
                    subscriptions: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: false },
                            transports: { type: "array", items: { enum: ["sse", "websocket"] } },
                            maxConnections: { type: "integer", minimum: 1 },
                            heartbeatMs: { type: "integer", minimum: 0 },
                        },
                    },
                },
            },
            bull: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    connection: {
                        type: "object",
                        properties: {
                            url: { type: "string" },
                            urlEnv: { type: "string", default: "REDIS_URL" },
                            prefix: { type: "string" },
                        },
                    },
                    prefix: { type: "string", default: "raiton:jobs" },
                    defaultJobOptions: {
                        type: "object",
                        properties: {
                            attempts: { type: "integer", minimum: 0 },
                            delay: { type: "integer", minimum: 0 },
                            priority: { type: "integer" },
                            backoff: {
                                type: "object",
                                properties: {
                                    type: { enum: ["fixed", "linear", "exponential"] },
                                    delay: { type: "integer", minimum: 0 },
                                },
                            },
                        },
                    },
                    queues: {
                        type: "object",
                        additionalProperties: {
                            type: "object",
                            properties: {
                                concurrency: { type: "integer", minimum: 1, default: 1 },
                                timeoutMs: { type: "integer", minimum: 0 },
                                maxPayloadBytes: { type: "integer", minimum: 1 },
                                rateLimit: {
                                    type: "object",
                                    properties: {
                                        max: { type: "integer", minimum: 1 },
                                        duration: { type: "integer", minimum: 1 },
                                    },
                                },
                            },
                        },
                    },
                    health: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: true },
                            timeoutMs: { type: "integer", minimum: 0 },
                        },
                    },
                    board: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: false },
                            path: { type: "string", pattern: "^/" },
                            developmentOnly: { type: "boolean", default: true },
                            strategy: { type: "string" },
                            roles: { type: "array", items: { type: "string" } },
                        },
                    },
                    shutdownTimeoutMs: { type: "integer", minimum: 0, default: 10000 },
                },
            },
            cqrs: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    maxDepth: { type: "integer", minimum: 0, default: 8 },
                    timeoutMs: { type: "integer", minimum: 0 },
                    allowCommandDispatchFromQuery: { type: "boolean", default: false },
                    idempotency: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: false },
                            ttlMs: { type: "integer", minimum: 1 },
                            token: { type: "string" },
                        },
                    },
                    async: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: false },
                            transport: { type: "string" },
                            queue: { type: "string" },
                        },
                    },
                    events: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: true },
                            outbox: { type: "boolean", default: false },
                        },
                    },
                },
            },
            modules: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: true },
                    install: { type: "array", items: { type: "string", minLength: 1 }, uniqueItems: true },
                    strict: { type: "boolean", default: false },
                    modules: {
                        type: "object",
                        additionalProperties: {
                            oneOf: [
                                { type: "boolean" },
                                {
                                    type: "object",
                                    properties: {
                                        enabled: { type: "boolean" },
                                        capabilities: {
                                            oneOf: [
                                                { type: "array", items: { type: "string" }, uniqueItems: true },
                                                { type: "object", additionalProperties: { type: "boolean" } },
                                            ],
                                        },
                                        adapter: { type: "string" },
                                        options: { type: "object" },
                                    },
                                },
                            ],
                        },
                    },
                },
            },
            ai: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    provider: { type: "string" },
                    model: { type: "string" },
                    providers: {
                        type: "object",
                        additionalProperties: {
                            type: "object",
                            properties: {
                                type: { type: "string" },
                                apiKeyEnv: { type: "string" },
                                baseUrl: { type: "string", format: "uri" },
                                model: { type: "string" },
                                options: { type: "object" },
                            },
                        },
                    },
                    defaults: {
                        type: "object",
                        properties: {
                            temperature: { type: "number", minimum: 0 },
                            maxTokens: { type: "integer", minimum: 1 },
                            timeoutMs: { type: "integer", minimum: 0 },
                        },
                    },
                    usage: {
                        type: "object",
                        properties: {
                            enabled: { type: "boolean", default: true },
                            currency: { type: "string" },
                        },
                    },
                },
            },
            agents: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: true },
                    maxSteps: { type: "integer", minimum: 1, default: 8 },
                    timeoutMs: { type: "integer", minimum: 0 },
                    defaultProvider: { type: "string" },
                    defaultModel: { type: "string" },
                    expose: {
                        type: "object",
                        properties: {
                            http: { type: "boolean", default: false },
                            mcp: { type: "boolean", default: false },
                        },
                    },
                },
            },
            vault: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    provider: { type: "string", default: "local" },
                    masterKeyEnv: { type: "string", default: "RAITON_VAULT_MASTER_KEY" },
                    defaultKeyId: { type: "string" },
                    rotationDays: { type: "integer", minimum: 0 },
                    keyPrefix: { type: "string" },
                },
            },
            pqc: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: false },
                    provider: { type: "string", default: "auto" },
                    defaultScheme: { enum: [...PQC_SCHEME_IDS], default: "hybrid-x25519-ml-kem-768" },
                    defaultSignature: { enum: [...PQC_SIGNATURE_ALGORITHMS], default: "ml-dsa-65" },
                    enforceHybrid: { type: "boolean", default: false },
                    allowLegacyDecrypt: { type: "boolean", default: false },
                    defaultKeyId: { type: "string", minLength: 1 },
                    maxPayloadBytes: { type: "integer", minimum: 1, default: 16 * 1024 * 1024 },
                },
            },
            kits: {
                type: "object",
                properties: {
                    enabled: { type: "boolean", default: true },
                    install: { type: "array", items: { type: "string", minLength: 1 }, uniqueItems: true },
                    kits: {
                        type: "object",
                        additionalProperties: {
                            type: "object",
                            properties: {
                                enabled: { type: "boolean" },
                                capabilities: {
                                    oneOf: [
                                        { type: "array", items: { type: "string" }, uniqueItems: true },
                                        { type: "object", additionalProperties: { type: "boolean" } },
                                    ],
                                },
                            },
                        },
                    },
                },
            },
            docs: {
                type: "object",
                properties: {
                    dir: { type: "string" },
                    lang: { enum: ["fr", "en"] },
                },
            },
        },
        required: ["rootDir"],
    };
}

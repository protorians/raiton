import type {ConfigurableInterface} from "../../types/config.ts";
import {ORM_TYPES} from "../../types/orm.ts";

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
        const invalid = typeof orm.directory !== "string"
            || !directory.trim()
            || directory.startsWith("/")
            || directory.startsWith("~")
            || /^[a-zA-Z]:/.test(directory)
            || directory.split("/").some((segment: string) => segment === ".." || segment === "");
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
            errors.push({field: "artifacts", message: "artifacts must be an object"});
        } else {
            if (config.artifacts.types !== undefined
                && (!Array.isArray(config.artifacts.types)
                    || config.artifacts.types.some((type: any) => typeof type !== "string"))) {
                errors.push({
                    field: "artifacts.types",
                    message: "artifacts.types must be an array of strings",
                    expected: "string[]",
                    received: describe(config.artifacts.types),
                });
            }
            if (config.artifacts.bridge !== undefined
                && config.artifacts.bridge !== false
                && (typeof config.artifacts.bridge !== "string" || !config.artifacts.bridge.trim())) {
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
            if (config.artifacts.packageAllowlist !== undefined
                && (!Array.isArray(config.artifacts.packageAllowlist)
                    || config.artifacts.packageAllowlist.some((name: any) => typeof name !== "string" || !name.trim()))) {
                errors.push({
                    field: "artifacts.packageAllowlist",
                    message: "artifacts.packageAllowlist must be an array of non-empty strings",
                    expected: "string[]",
                    received: describe(config.artifacts.packageAllowlist),
                });
            }
        }
    }

    if (config.devPage !== undefined && config.devPage.path !== undefined
        && (typeof config.devPage.path !== "string" || !config.devPage.path.startsWith("/"))) {
        errors.push({
            field: "devPage.path",
            message: "devPage.path must be an absolute path",
            expected: "string starting with /",
        });
    }

    if (config.observability !== undefined) {
        if (typeof config.observability !== "object" || config.observability === null) {
            errors.push({field: "observability", message: "observability must be an object"});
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
            if (config.observability.metricsPath !== undefined
                && (typeof config.observability.metricsPath !== "string"
                    || !config.observability.metricsPath.startsWith("/"))) {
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
            errors.push({field: "validation", message: "validation must be an object"});
        } else if (config.validation.responses !== undefined
            && typeof config.validation.responses !== "boolean"
            && config.validation.responses !== "auto") {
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
            errors.push({field: "debug", message: "debug must be an object"});
        } else {
            checkBoolean(errors, config.debug, "enabled");
            const journal = config.debug.journal;
            if (journal !== undefined) {
                if (typeof journal !== "object" || journal === null) {
                    errors.push({field: "debug.journal", message: "debug.journal must be an object"});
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
                    if (journal.sampleRate !== undefined
                        && (typeof journal.sampleRate !== "number" || journal.sampleRate < 0 || journal.sampleRate > 1)) {
                        errors.push({
                            field: "debug.journal.sampleRate",
                            message: "debug.journal.sampleRate must be between 0 and 1",
                            expected: "number(0..1)",
                            received: String(journal.sampleRate),
                        });
                    }
                    if (journal.redact !== undefined
                        && (!Array.isArray(journal.redact) || journal.redact.some((key: any) => typeof key !== "string"))) {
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
                    errors.push({field: "debug.http", message: "debug.http must be an object"});
                } else {
                    checkBoolean(errors, http, "enabled");
                    checkBoolean(errors, http, "loopbackOnly");
                    if (http.basePath !== undefined && (typeof http.basePath !== "string" || !http.basePath.startsWith("/"))) {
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
                    errors.push({field: "debug.mcp", message: "debug.mcp must be an object"});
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
            errors.push({field: "events", message: "events must be an object"});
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
                    errors.push({field: "events.retry", message: "events.retry must be an object"});
                } else {
                    positive("retry.attempts", events.retry.attempts, 0);
                    positive("retry.baseDelayMs", events.retry.baseDelayMs, 0);
                    positive("retry.maxDelayMs", events.retry.maxDelayMs, 0);
                    if (events.retry.backoff !== undefined
                        && !["fixed", "linear", "exponential"].includes(events.retry.backoff)) {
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
                    errors.push({field: "events.dlq", message: "events.dlq must be an object"});
                } else {
                    checkBoolean(errors, events.dlq, "enabled");
                    checkString(errors, events.dlq, "suffix");
                }
            }
            if (events.idempotency !== undefined) {
                if (typeof events.idempotency !== "object" || events.idempotency === null) {
                    errors.push({field: "events.idempotency", message: "events.idempotency must be an object"});
                } else {
                    checkBoolean(errors, events.idempotency, "enabled");
                    positive("idempotency.ttlMs", events.idempotency.ttlMs);
                }
            }
            if (events.outbox !== undefined) {
                if (typeof events.outbox !== "object" || events.outbox === null) {
                    errors.push({field: "events.outbox", message: "events.outbox must be an object"});
                } else {
                    checkBoolean(errors, events.outbox, "enabled");
                    positive("outbox.intervalMs", events.outbox.intervalMs);
                    positive("outbox.batchSize", events.outbox.batchSize);
                }
            }
            if (events.shutdown !== undefined) {
                if (typeof events.shutdown !== "object" || events.shutdown === null) {
                    errors.push({field: "events.shutdown", message: "events.shutdown must be an object"});
                } else {
                    positive("shutdown.drainTimeoutMs", events.shutdown.drainTimeoutMs, 0);
                }
            }
            if (events.transports !== undefined) {
                if (typeof events.transports !== "object" || events.transports === null) {
                    errors.push({field: "events.transports", message: "events.transports must be an object"});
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

    return {valid: errors.length === 0, errors};
}

export class ConfigValidationError extends Error {
    constructor(public readonly errors: ConfigFieldError[]) {
        super(`Invalid Raiton configuration:\n${errors.map(error => `- ${error.field}: ${error.message}`).join("\n")}`);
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
            rootDir: {type: "string", minLength: 1, default: "./source"},
            version: {type: "string"},
            port: {type: "integer", minimum: 1, maximum: 65535},
            hostname: {type: "string"},
            protocole: {enum: ["http", "https"]},
            pathname: {type: "string"},
            prefix: {type: "string"},
            develop: {type: "boolean"},
            verbose: {type: "boolean"},
            orm: {
                description: "Persistence layer used by the project: an ORM name or detailed options.",
                oneOf: [
                    {enum: [...ORM_TYPES]},
                    {
                        type: "object",
                        required: ["type"],
                        properties: {
                            type: {enum: [...ORM_TYPES]},
                            directory: {
                                type: "string",
                                minLength: 1,
                                description: "Relative directory containing the generated integration kit.",
                                default: "source/database",
                            },
                            token: {type: "string", minLength: 1},
                            connectionStringEnv: {type: "string", minLength: 1, default: "DATABASE_URL"},
                        },
                    },
                ],
            },
            artifacts: {
                type: "object",
                properties: {
                    types: {type: "array", items: {type: "string"}, uniqueItems: true},
                    bridge: {
                        oneOf: [{type: "string", minLength: 1}, {const: false}],
                        description: "Bridge file path relative to the workdir or rootDir; false disables discovery.",
                    },
                    packages: {
                        type: "boolean",
                        default: true,
                        description: "Discover direct dependencies declaring package.json#raiton.artifacts.",
                    },
                    packageAllowlist: {
                        type: "array",
                        items: {type: "string", minLength: 1},
                        uniqueItems: true,
                        description: "Restrict package discovery to these direct dependencies.",
                    },
                },
            },
            observability: {
                type: "object",
                properties: {
                    mode: {enum: ["off", "metrics", "traces", "all"], default: "off"},
                    metricsPath: {type: "string", pattern: "^/"},
                    otelEndpoint: {type: "string", format: "uri"},
                    requestIdHeader: {type: "string"},
                    serviceName: {type: "string"},
                },
            },
            validation: {
                type: "object",
                properties: {
                    responses: {oneOf: [{type: "boolean"}, {const: "auto"}]},
                },
            },
            shutdown: {
                type: "object",
                properties: {timeoutMs: {type: "integer", minimum: 0, default: 10000}},
            },
            devPage: {
                type: "object",
                properties: {
                    enabled: {type: "boolean"},
                    path: {type: "string", pattern: "^/"},
                },
            },
            mcp: {
                type: "object",
                properties: {
                    exposeDestructive: {type: "boolean", default: false},
                    rateLimitPerMinute: {type: "integer", minimum: 0},
                },
            },
            debug: {
                type: "object",
                properties: {
                    enabled: {type: "boolean"},
                    journal: {
                        type: "object",
                        properties: {
                            enabled: {type: "boolean"},
                            capacity: {type: "integer", minimum: 1, default: 1000},
                            maxBodyBytes: {type: "integer", minimum: 0, default: 65536},
                            capture: {enum: ["off", "metadata", "full"]},
                            ttlMs: {type: "integer", minimum: 0, default: 900000},
                            sampleRate: {type: "number", minimum: 0, maximum: 1},
                            redact: {type: "array", items: {type: "string"}, uniqueItems: true},
                        },
                    },
                    http: {
                        type: "object",
                        properties: {
                            enabled: {type: "boolean"},
                            basePath: {type: "string", pattern: "^/", default: "/__raiton"},
                            loopbackOnly: {type: "boolean", default: true},
                            tokenEnv: {type: "string", default: "RAITON_DEBUG_TOKEN"},
                        },
                    },
                    mcp: {
                        type: "object",
                        properties: {
                            enabled: {type: "boolean"},
                            path: {type: "string", pattern: "^/", default: "/__raiton/mcp"},
                        },
                    },
                    replay: {
                        type: "object",
                        properties: {
                            allowUnsafeMethods: {type: "boolean", default: false},
                        },
                    },
                },
            },
            events: {
                type: "object",
                properties: {
                    enabled: {type: "boolean"},
                    defaultTransport: {type: "string", minLength: 1},
                    serviceName: {type: "string"},
                    defaultConcurrency: {type: "integer", minimum: 1},
                    prefetch: {type: "integer", minimum: 0},
                    maxInFlight: {type: "integer", minimum: 1},
                    payloadLimitBytes: {type: "integer", minimum: 1},
                    failFast: {type: "boolean"},
                    retry: {
                        type: "object",
                        properties: {
                            attempts: {type: "integer", minimum: 0},
                            backoff: {enum: ["fixed", "linear", "exponential"]},
                            baseDelayMs: {type: "integer", minimum: 0},
                            maxDelayMs: {type: "integer", minimum: 0},
                            jitter: {type: "boolean"},
                        },
                    },
                    dlq: {
                        type: "object",
                        properties: {
                            enabled: {type: "boolean"},
                            suffix: {type: "string"},
                        },
                    },
                    idempotency: {
                        type: "object",
                        properties: {
                            enabled: {type: "boolean"},
                            ttlMs: {type: "integer", minimum: 1},
                        },
                    },
                    outbox: {
                        type: "object",
                        properties: {
                            enabled: {type: "boolean"},
                            intervalMs: {type: "integer", minimum: 1},
                            batchSize: {type: "integer", minimum: 1},
                        },
                    },
                    shutdown: {
                        type: "object",
                        properties: {
                            drainTimeoutMs: {type: "integer", minimum: 0},
                        },
                    },
                    transports: {
                        type: "object",
                        additionalProperties: {
                            type: "object",
                            required: ["type"],
                            properties: {
                                type: {type: "string", minLength: 1},
                                urlEnv: {type: "string"},
                                prefix: {type: "string"},
                                exchange: {type: "string"},
                                streamMaxLength: {type: "integer", minimum: 1},
                            },
                        },
                    },
                },
            },
            docs: {
                type: "object",
                properties: {
                    dir: {type: "string"},
                    lang: {enum: ["fr", "en"]},
                },
            },
        },
        required: ["rootDir"],
    };
}

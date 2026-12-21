/**
 * Optional `bun:sqlite` helper (spec 012 FR-061 / T118).
 *
 * `bun:sqlite` is imported lazily inside `openSqliteDatabase()` and never at
 * module load, so Node.js and Deno bundles can import this helper safely and
 * receive an explicit diagnostic instead of a bundling failure.
 */

export interface SqliteDatabaseLike {
    run(sql: string, ...params: any[]): any;
    query?(sql: string): any;
    prepare(sql: string): any;
    exec(sql: string): any;
    close(): void;
    function?(name: string, ...args: any[]): any;
    aggregate?(name: string, ...args: any[]): any;
    onInsert?: ((database: any, tableName: string, rowid: number | bigint, schemaName?: string) => void) | null;
    onUpdate?: ((database: any, tableName: string, rowid: number | bigint, schemaName?: string) => void) | null;
    onDelete?: ((database: any, tableName: string, rowid: number | bigint, schemaName?: string) => void) | null;
}

export interface OpenSqliteOptions {
    readonly?: boolean;
    create?: boolean;
    readwrite?: boolean;
    safeIntegers?: boolean;
    strict?: boolean;
}

export class SqliteUnsupportedError extends Error {
    public readonly code = "SQLITE_UNSUPPORTED_RUNTIME";

    constructor(
        message = "bun:sqlite requires the Bun runtime (Bun >= 1.5). Use another optional driver or run with Bun.",
    ) {
        super(message);
        this.name = "SqliteUnsupportedError";
    }
}

/** True when the runtime provides `bun:sqlite` (currently Bun only). */
export function isSqliteAvailable(): boolean {
    return typeof (globalThis as any).Bun !== "undefined";
}

/**
 * Open a `bun:sqlite` database lazily. The module is only loaded when this
 * function is called and the runtime is Bun.
 */
export async function openSqliteDatabase(
    path = ":memory:",
    options: OpenSqliteOptions = {},
): Promise<SqliteDatabaseLike> {
    if (!isSqliteAvailable()) throw new SqliteUnsupportedError();
    let module: any;
    try {
        module = await import("bun:sqlite");
    } catch (error: any) {
        throw new SqliteUnsupportedError(`Unable to load bun:sqlite: ${error?.message ?? error}`);
    }
    const Database = module.Database ?? module.default?.Database;
    if (typeof Database !== "function") throw new SqliteUnsupportedError();
    const databaseOptions = {
        ...(options.readonly !== undefined ? { readonly: options.readonly } : {}),
        ...(options.create !== undefined ? { create: options.create } : {}),
        ...(options.readwrite !== undefined ? { readwrite: options.readwrite } : {}),
        ...(options.strict !== undefined ? { strict: options.strict } : {}),
    };
    const database = new Database(path, Object.keys(databaseOptions).length ? databaseOptions : undefined);
    if (options.safeIntegers === true && typeof database.safeIntegers === "function") {
        database.safeIntegers(true);
    }
    return database as SqliteDatabaseLike;
}

/** Register a deterministic user-defined function when supported. */
export function registerSqliteFunction(
    database: SqliteDatabaseLike,
    name: string,
    fn: (...args: any[]) => any,
    options: { deterministic?: boolean; directOnly?: boolean; varargs?: boolean } = {},
): boolean {
    if (typeof database.function !== "function") return false;
    database.function(
        name,
        {
            deterministic: options.deterministic !== false,
            directOnly: options.directOnly === true,
            ...(options.varargs ? { varargs: true } : {}),
        },
        fn,
    );
    return true;
}

/** Register an aggregate function when supported. */
export function registerSqliteAggregate(
    database: SqliteDatabaseLike,
    name: string,
    definition: {
        init?: (...args: any[]) => any;
        step: (accumulator: any, ...args: any[]) => any;
        result: (accumulator: any) => any;
    },
): boolean {
    if (typeof database.aggregate !== "function") return false;
    database.aggregate(name, {
        start: definition.init ?? (() => null),
        step: definition.step,
        result: definition.result,
    });
    return true;
}

export interface SqliteRowHookContext {
    table: string;
    rowid: number | bigint;
    schema: string;
}

/**
 * Install optional row lifecycle hooks using Bun 1.5's native
 * `onInsert`/`onUpdate`/`onDelete` setters. Hooks run inside the statement; see
 * Bun's documentation for the documented SQLite limitations (WITHOUT ROWID
 * tables, bulk DELETE without triggers, changes from other connections).
 */
export function registerSqliteRowHooks(
    database: SqliteDatabaseLike,
    hooks: {
        onInsert?: (context: SqliteRowHookContext) => void;
        onUpdate?: (context: SqliteRowHookContext) => void;
        onDelete?: (context: SqliteRowHookContext) => void;
    },
): boolean {
    const names = ["onInsert", "onUpdate", "onDelete"] as const;
    let installed = false;
    for (const name of names) {
        const callback = hooks[name];
        if (typeof callback !== "function") continue;
        if (!(name in database)) continue;
        const previous = database[name];
        const hook = (db: any, tableName: string, rowid: number | bigint, schemaName = "main") => {
            try {
                previous?.(db, tableName, rowid, schemaName);
            } finally {
                callback({ table: tableName, rowid, schema: schemaName });
            }
        };
        database[name] = hook as any;
        installed = true;
    }
    return installed;
}

import { Raiton } from "../core/raiton.ts";
import { ORM_TYPES, type OrmType } from "../types/orm.ts";
import type { ArtifactFile } from "./artifact.templates.ts";

export { ORM_TYPES, type OrmType };

export const ORM_GENERATOR_PREFIX = "orm:";

export function isOrmGenerator(value: string): boolean {
    return value.startsWith(ORM_GENERATOR_PREFIX);
}

export function assertOrmType(value: string): OrmType {
    const normalized = value.trim().toLowerCase();
    if (!(ORM_TYPES as readonly string[]).includes(normalized)) {
        throw new Error(`Unknown ORM "${value}". Expected ${ORM_TYPES.join(", ")}.`);
    }
    return normalized as OrmType;
}

function frameworkImport(...members: string[]): string {
    return `import {${members.join(", ")}} from "${Raiton.identifier}/framework"`;
}

function providerFile(orm: OrmType): ArtifactFile {
    return {
        path: `${orm}.provider.ts`,
        content: providerContent(orm),
    };
}

function repositoryFile(orm: OrmType): ArtifactFile {
    return {
        path: `${orm}.repository.ts`,
        content: repositoryContent(orm),
    };
}

function serviceFile(orm: OrmType): ArtifactFile {
    return {
        path: `${orm}.service.ts`,
        content: serviceContent(orm),
    };
}

function indexFile(orm: OrmType): ArtifactFile {
    return {
        path: "index.ts",
        content: `export * from "./${orm}.provider"
export * from "./${orm}.repository"
export * from "./${orm}.service"
`,
    };
}

function providerContent(orm: OrmType): string {
    switch (orm) {
        case "prisma":
            return `${frameworkImport("Injectable", "LifetimeEnum")}
import {PrismaClient} from "@prisma/client"

/**
 * Prisma connection registered in the Raiton container under the "prisma" token.
 * The client connects lazily and is disconnected during application shutdown.
 */
@Injectable(LifetimeEnum.SINGLETON, "prisma")
export class PrismaProvider extends PrismaClient {
    async onUnmount(): Promise<void> {
        await this.$disconnect()
    }
}
`;
        case "drizzle":
            return `${frameworkImport("Injectable", "LifetimeEnum")}
import {SQL} from "bun"
import {drizzle} from "drizzle-orm/bun-sql"

/**
 * Drizzle connection registered under the "drizzle" token.
 *
 * This default targets Bun's native SQL driver (Bun >= 1.5). For Node.js,
 * replace this provider with drizzle-orm/node-postgres (or another driver)
 * while keeping the same "drizzle" token.
 *
 * The provider is a singleton, so HMR reloads reuse the same connection pool
 * and shutdown closes it through onUnmount().
 */
@Injectable(LifetimeEnum.SINGLETON, "drizzle")
export class DrizzleProvider {
    readonly client = this.createClient()
    // Optional Bun 1.5 column-name mapping:
    // readonly database = drizzle(this.client, {transform: SQL.camel})
    readonly database = drizzle(this.client)

    private createClient(): SQL {
        const url = process.env.DATABASE_URL
        if (!url) {
            throw new Error("DrizzleProvider: DATABASE_URL is not set. Export DATABASE_URL before starting the application.")
        }
        try {
            return new SQL(url)
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error)
            throw new Error(\`DrizzleProvider: cannot configure the Bun SQL client: \${detail}\`)
        }
    }

    async ping(): Promise<boolean> {
        try {
            await this.client\`SELECT 1\`
            return true
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error)
            throw new Error(\`DrizzleProvider: database connection failed: \${detail}\`)
        }
    }

    async onUnmount(): Promise<void> {
        await this.client.close()
    }
}
`;
        case "typeorm":
            return `${frameworkImport("Injectable", "LifetimeEnum")}
import {DataSource} from "typeorm"

/**
 * TypeORM DataSource registered under the "typeorm" token.
 *
 * Add your entities to \`entities\` and keep \`synchronize\` disabled in
 * production. The connection is initialized on first use.
 */
@Injectable(LifetimeEnum.SINGLETON, "typeorm")
export class TypeOrmProvider {
    readonly dataSource = new DataSource({
        type: "postgres",
        url: process.env.DATABASE_URL,
        entities: [],
        synchronize: false,
    })

    private initialization?: Promise<DataSource>

    get source(): Promise<DataSource> {
        this.initialization ??= this.dataSource.isInitialized
            ? Promise.resolve(this.dataSource)
            : this.dataSource.initialize()
        return this.initialization
    }

    async onUnmount(): Promise<void> {
        if (this.dataSource.isInitialized) await this.dataSource.destroy()
    }
}
`;
        case "kysely":
            return `${frameworkImport("Injectable", "LifetimeEnum")}
import {Kysely, PostgresDialect} from "kysely"
import pg from "pg"

/** Replace this interface with your generated database schema. */
export interface DatabaseSchema {
}

/**
 * Kysely connection registered under the "kysely" token.
 * The default dialect targets PostgreSQL through node-postgres.
 */
@Injectable(LifetimeEnum.SINGLETON, "kysely")
export class KyselyProvider {
    private readonly pool = new pg.Pool({connectionString: process.env.DATABASE_URL})
    readonly database = new Kysely<DatabaseSchema>({
        dialect: new PostgresDialect({pool: this.pool}),
    })

    async onUnmount(): Promise<void> {
        await this.database.destroy()
    }
}
`;
        case "sequelize":
            return `${frameworkImport("Injectable", "LifetimeEnum")}
import {Sequelize} from "sequelize"

/**
 * Sequelize connection registered under the "sequelize" token.
 * Models are declared by the application and passed to their repositories.
 */
@Injectable(LifetimeEnum.SINGLETON, "sequelize")
export class SequelizeProvider {
    readonly client = new Sequelize(process.env.DATABASE_URL ?? "", {logging: false})

    async onUnmount(): Promise<void> {
        await this.client.close()
    }
}
`;
    }
}

function repositoryContent(orm: OrmType): string {
    switch (orm) {
        case "prisma":
            return `${frameworkImport("DelegateRepository")}

export interface PrismaRecord {
    id: string
}

export interface PrismaDelegate<T> {
    findMany(args?: any): Promise<T[]>
    findUnique(args: {where: {id: string}}): Promise<T | null>
    create(args: {data: any}): Promise<T>
    update(args: {where: {id: string}; data: any}): Promise<T>
    delete(args: {where: {id: string}}): Promise<T>
    count(args?: any): Promise<number>
}

/**
 * Generic Prisma repository.
 *
 * Subclass it and expose the Prisma delegate for your model:
 *
 * \`\`\`ts
 * @Injectable()
 * export class UserRepository extends PrismaRepository<User> {
 *     protected readonly delegate = this.prisma.user
 *     constructor(private readonly prisma: PrismaProvider) { super() }
 * }
 * \`\`\`
 */
export abstract class PrismaRepository<T extends PrismaRecord> extends DelegateRepository {
    protected abstract readonly delegate: PrismaDelegate<T>

    list(): Promise<T[]> {
        return this.delegate.findMany()
    }

    find(id: string): Promise<T | null> {
        return this.delegate.findUnique({where: {id}})
    }

    create(data: Omit<T, "id"> & Partial<Pick<T, "id">>): Promise<T> {
        return this.delegate.create({data})
    }

    update(id: string, data: Partial<Omit<T, "id">>): Promise<T> {
        return this.delegate.update({where: {id}, data})
    }

    remove(id: string): Promise<T> {
        return this.delegate.delete({where: {id}})
    }

    count(): Promise<number> {
        return this.delegate.count()
    }
}
`;
        case "drizzle":
            return `${frameworkImport("DelegateRepository")}
import {count, eq} from "drizzle-orm"

export interface DrizzleTable {
    id: any
}

/**
 * Generic Drizzle repository.
 *
 * Subclass it and expose your table:
 *
 * \`\`\`ts
 * @Injectable()
 * export class UserRepository extends DrizzleRepository<typeof users, User> {
 *     protected readonly database = this.drizzle.database
 *     protected readonly table = users
 *     constructor(private readonly drizzle: DrizzleProvider) { super() }
 * }
 * \`\`\`
 */
export abstract class DrizzleRepository<TTable extends DrizzleTable, TRecord> extends DelegateRepository {
    protected abstract readonly database: any
    protected abstract readonly table: TTable

    async list(): Promise<TRecord[]> {
        return await this.database.select().from(this.table) as TRecord[]
    }

    async find(id: string | number): Promise<TRecord | null> {
        const rows = await this.database.select().from(this.table).where(eq(this.table.id, id)).limit(1)
        return (rows[0] as TRecord | undefined) ?? null
    }

    async create(data: TRecord): Promise<TRecord> {
        const rows = await this.database.insert(this.table).values(data as any).returning()
        return rows[0] as TRecord
    }

    async update(id: string | number, data: Partial<TRecord>): Promise<TRecord | null> {
        const rows = await this.database.update(this.table).set(data as any).where(eq(this.table.id, id)).returning()
        return (rows[0] as TRecord | undefined) ?? null
    }

    async remove(id: string | number): Promise<void> {
        await this.database.delete(this.table).where(eq(this.table.id, id))
    }

    async count(): Promise<number> {
        const rows = await this.database.select({value: count()}).from(this.table)
        return Number((rows[0] as {value?: number | string} | undefined)?.value ?? 0)
    }
}
`;
        case "typeorm":
            return `${frameworkImport("DelegateRepository")}
import type {DataSource, EntityTarget, ObjectLiteral, Repository} from "typeorm"

/**
 * Generic TypeORM repository.
 *
 * Subclass it and expose the datasource and entity constructor:
 *
 * \`\`\`ts
 * @Injectable()
 * export class UserRepository extends TypeOrmRepository<User> {
 *     protected readonly dataSource = this.provider.dataSource
 *     protected readonly entity = User
 *     constructor(private readonly provider: TypeOrmProvider) { super() }
 * }
 * \`\`\`
 */
export abstract class TypeOrmRepository<T extends ObjectLiteral> extends DelegateRepository {
    protected abstract readonly dataSource: DataSource
    protected abstract readonly entity: EntityTarget<T>

    protected get repository(): Repository<T> {
        return this.dataSource.getRepository(this.entity)
    }

    list(): Promise<T[]> {
        return this.repository.find()
    }

    find(id: string): Promise<T | null> {
        return this.repository.findOne({where: {id} as any})
    }

    create(data: Partial<T>): Promise<T> {
        return this.repository.save(this.repository.create(data))
    }

    async update(id: string, data: Partial<T>): Promise<T | null> {
        const entity = await this.repository.findOne({where: {id} as any})
        if (!entity) return null
        return this.repository.save({...entity, ...data})
    }

    async remove(id: string): Promise<void> {
        await this.repository.delete({id} as any)
    }

    count(): Promise<number> {
        return this.repository.count()
    }
}
`;
        case "kysely":
            return `${frameworkImport("DelegateRepository")}
import type {Kysely, Selectable} from "kysely"

/**
 * Generic Kysely repository.
 *
 * Subclass it with your database schema and table name:
 *
 * \`\`\`ts
 * @Injectable()
 * export class UserRepository extends KyselyRepository<DatabaseSchema, "users"> {
 *     protected readonly database = this.provider.database
 *     protected readonly table = "users" as const
 *     constructor(private readonly provider: KyselyProvider) { super() }
 * }
 * \`\`\`
 */
export abstract class KyselyRepository<DB, TB extends keyof DB & string> extends DelegateRepository {
    protected abstract readonly database: Kysely<DB>
    protected abstract readonly table: TB

    list(): Promise<Selectable<DB[TB]>[]> {
        return this.database.selectFrom(this.table).selectAll().execute() as Promise<Selectable<DB[TB]>[]>
    }

    find(id: string): Promise<Selectable<DB[TB]> | null> {
        return this.database
            .selectFrom(this.table)
            .selectAll()
            .where("id" as any, "=", id)
            .executeTakeFirst() as Promise<Selectable<DB[TB]> | null>
    }

    create(data: any): Promise<Selectable<DB[TB]>> {
        return this.database
            .insertInto(this.table)
            .values(data)
            .returningAll()
            .executeTakeFirstOrThrow() as Promise<Selectable<DB[TB]>>
    }

    update(id: string, data: any): Promise<Selectable<DB[TB]> | null> {
        return this.database
            .updateTable(this.table)
            .set(data)
            .where("id" as any, "=", id)
            .returningAll()
            .executeTakeFirst() as Promise<Selectable<DB[TB]> | null>
    }

    async remove(id: string): Promise<void> {
        await this.database.deleteFrom(this.table).where("id" as any, "=", id).execute()
    }

    async count(): Promise<number> {
        const row = await this.database
            .selectFrom(this.table)
            .select((builder) => builder.fn.countAll<number>().as("value"))
            .executeTakeFirst()
        return Number((row as {value?: number | string} | undefined)?.value ?? 0)
    }
}
`;
        case "sequelize":
            return `${frameworkImport("DelegateRepository")}
import type {Model, ModelStatic} from "sequelize"

/**
 * Generic Sequelize repository.
 *
 * Subclass it and expose the model:
 *
 * \`\`\`ts
 * @Injectable()
 * export class UserRepository extends SequelizeRepository<User> {
 *     protected readonly entity = User
 * }
 * \`\`\`
 */
export abstract class SequelizeRepository<M extends Model> extends DelegateRepository {
    protected abstract readonly entity: ModelStatic<M>

    list(): Promise<M[]> {
        return this.entity.findAll()
    }

    find(id: string | number): Promise<M | null> {
        return this.entity.findByPk(id)
    }

    create(data: any): Promise<M> {
        return this.entity.create(data)
    }

    async update(id: string | number, data: any): Promise<M | null> {
        const entity = await this.entity.findByPk(id)
        if (!entity) return null
        return entity.update(data)
    }

    async remove(id: string | number): Promise<void> {
        await this.entity.destroy({where: {id} as any})
    }

    count(): Promise<number> {
        return this.entity.count()
    }
}
`;
    }
}

function serviceContent(orm: OrmType): string {
    switch (orm) {
        case "prisma":
            return `${frameworkImport("Injectable", "Inject", "LifetimeEnum")}
import type {Prisma} from "@prisma/client"
import {PrismaProvider} from "./prisma.provider"

/**
 * Prisma service registered under the "prismaService" token.
 * It exposes the client, a health probe and a transaction helper.
 */
@Injectable(LifetimeEnum.SINGLETON, "prismaService")
export class PrismaService {
    constructor(@Inject(PrismaProvider) private readonly client: PrismaProvider) {}

    async ping(): Promise<boolean> {
        await this.client.$queryRaw\`SELECT 1\`
        return true
    }

    transaction<T>(handler: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
        return this.client.$transaction(handler)
    }
}
`;
        case "drizzle":
            return `${frameworkImport("Injectable", "Inject", "LifetimeEnum")}
import {sql} from "drizzle-orm"
import {DrizzleProvider} from "./drizzle.provider"

/**
 * Drizzle service registered under the "drizzleService" token.
 * It exposes the database, a health probe and a transaction helper.
 *
 * Bun 1.5 notes:
 * - Copy: \`await this.provider.client\`COPY users FROM STDIN\`.copy(...)\`
 * - Arrays and JSON: pass JS arrays directly and use \`sql.json(value)\`
 * - Column metadata: \`const result = await this.provider.client\`SELECT 1\`\`
 *   exposes \`result.columns\`
 * - Cancel long queries: keep the query promise and call \`query.cancel()\`
 */
@Injectable(LifetimeEnum.SINGLETON, "drizzleService")
export class DrizzleService {
    constructor(@Inject(DrizzleProvider) private readonly provider: DrizzleProvider) {}

    get database(): DrizzleProvider["database"] {
        return this.provider.database
    }

    async ping(): Promise<boolean> {
        await this.database.execute(sql\`SELECT 1\`)
        return true
    }

    transaction<T>(handler: (tx: DrizzleProvider["database"]) => Promise<T>): Promise<T> {
        return this.database.transaction(handler)
    }
}
`;
        case "typeorm":
            return `${frameworkImport("Injectable", "Inject", "LifetimeEnum")}
import type {EntityManager} from "typeorm"
import {TypeOrmProvider} from "./typeorm.provider"

/**
 * TypeORM service registered under the "typeormService" token.
 * It exposes the datasource, a health probe and a transaction helper.
 */
@Injectable(LifetimeEnum.SINGLETON, "typeormService")
export class TypeOrmService {
    constructor(@Inject(TypeOrmProvider) private readonly provider: TypeOrmProvider) {}

    async ping(): Promise<boolean> {
        const source = await this.provider.source
        await source.query("SELECT 1")
        return true
    }

    async transaction<T>(handler: (manager: EntityManager) => Promise<T>): Promise<T> {
        const source = await this.provider.source
        return source.transaction(handler)
    }
}
`;
        case "kysely":
            return `${frameworkImport("Injectable", "Inject", "LifetimeEnum")}
import {sql} from "kysely"
import type {Transaction} from "kysely"
import {KyselyProvider} from "./kysely.provider"
import type {DatabaseSchema} from "./kysely.provider"

/**
 * Kysely service registered under the "kyselyService" token.
 * It exposes the database, a health probe and a transaction helper.
 */
@Injectable(LifetimeEnum.SINGLETON, "kyselyService")
export class KyselyService {
    constructor(@Inject(KyselyProvider) private readonly provider: KyselyProvider) {}

    get database(): KyselyProvider["database"] {
        return this.provider.database
    }

    async ping(): Promise<boolean> {
        await sql\`SELECT 1\`.execute(this.database)
        return true
    }

    transaction<T>(handler: (trx: Transaction<DatabaseSchema>) => Promise<T>): Promise<T> {
        return this.database.transaction().execute(handler)
    }
}
`;
        case "sequelize":
            return `${frameworkImport("Injectable", "Inject", "LifetimeEnum")}
import type {Transaction} from "sequelize"
import {SequelizeProvider} from "./sequelize.provider"

/**
 * Sequelize service registered under the "sequelizeService" token.
 * It exposes the client, a health probe and a transaction helper.
 */
@Injectable(LifetimeEnum.SINGLETON, "sequelizeService")
export class SequelizeService {
    constructor(@Inject(SequelizeProvider) private readonly provider: SequelizeProvider) {}

    get client(): SequelizeProvider["client"] {
        return this.provider.client
    }

    async ping(): Promise<boolean> {
        await this.client.authenticate()
        return true
    }

    transaction<T>(handler: (transaction: Transaction) => Promise<T>): Promise<T> {
        return this.client.transaction(handler)
    }
}
`;
    }
}

/**
 * Build the ORM integration kit for `orm` inside a relative directory.
 * Paths are relative to the project root; the command applies `rootDir`
 * relocation when the target starts with `source/`.
 */
export function ormArtifactFiles(orm: OrmType, directory: string): ArtifactFile[] {
    const base = directory.replace(/\/+$/g, "");
    return [providerFile(orm), repositoryFile(orm), serviceFile(orm), indexFile(orm)].map((file) => ({
        ...file,
        path: base ? `${base}/${file.path}` : file.path,
    }));
}

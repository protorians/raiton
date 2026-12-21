/** ORMs supported by the Raiton integration generators. */
export const ORM_TYPES = ["prisma", "drizzle", "typeorm", "kysely", "sequelize"] as const;

export type OrmType = (typeof ORM_TYPES)[number];

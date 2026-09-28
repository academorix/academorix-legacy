import { MikroORM, type Options } from "@mikro-orm/postgresql";

/*
 * One MikroORM instance per service, over the connection string of that service's Encore
 * `SQLDatabase`. Handlers never use the global EntityManager: every request works on a fork
 * (`withTenant` / `withScope` / `withGlobal`), so identity maps never leak between requests.
 */

export interface ServiceOrmOptions {
  /** `db.connectionString` of the service's SQLDatabase (read lazily, at first use). */
  connectionString: () => string;
  entities: NonNullable<Options["entities"]>;
  debug?: boolean;
  /** Pool size per process. Default 10. */
  poolMax?: number;
}

export function createOrmConfig(opts: ServiceOrmOptions): Options {
  return {
    clientUrl: opts.connectionString(),
    entities: opts.entities,
    discovery: { warnWhenNoEntities: false },
    // Every request forks; touching the global context is a bug.
    allowGlobalContext: false,
    // Encore owns the schema (SQL migrations); never let the ORM create or alter it.
    ensureDatabase: false,
    schemaGenerator: { disableForeignKeys: false },
    pool: { min: 0, max: opts.poolMax ?? 10 },
    debug: opts.debug ?? false,
    forceUtcTimezone: true,
  };
}

/** A lazily-initialised ORM for one service. Safe to call from module scope. */
export function serviceOrm(opts: ServiceOrmOptions): () => Promise<MikroORM> {
  let pending: Promise<MikroORM> | null = null;
  return () => {
    pending ??= MikroORM.init(createOrmConfig(opts)).catch((e: unknown) => {
      pending = null;
      throw e;
    });
    return pending;
  };
}

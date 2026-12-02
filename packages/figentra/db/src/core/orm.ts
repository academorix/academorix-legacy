import { MikroORM, type Options } from "@mikro-orm/postgresql";

import { arrayParamGuard, arrayParamGuardDefault } from "./pg-array";
import {
  confiningAfterCreate,
  DEFAULT_RLS_ROLE,
  enforceRls,
  type RlsConfinement,
} from "./rls/rls-role";

/*
 * One MikroORM instance per service, over the connection string of that service's Encore
 * `SQLDatabase`. Handlers never use the global EntityManager: every request works on a fork
 * (`withTenant` / `withScope` / `withGlobal`), so identity maps never leak between requests.
 *
 * Each instance gets its own `contextName`. MikroORM resolves the "current" EntityManager from
 * an AsyncLocalStorage transaction context keyed by that name, and every service's handlers run
 * in one process: with the shared default name, a handler called in-process from inside another
 * service's `withTenant` forked *that* service's EntityManager — its metadata, its connection,
 * its filter params ("Metadata for entity TenantPlanRow not found"). A unique name per ORM means
 * a context opened by one service is invisible to every other.
 */

export interface ServiceOrmOptions {
  /** `db.connectionString` of the service's SQLDatabase (read lazily, at first use). */
  connectionString: () => string;
  entities: NonNullable<Options["entities"]>;
  debug?: boolean;
  /** Pool size per process. Default 10. */
  poolMax?: number;
  /**
   * How long a caller waits for a pooled connection before the acquire fails, in milliseconds. Unset (the default),
   * a caller waits as long as it takes; set it on a small pool whose callers must fail closed instead of waiting.
   */
  acquireTimeoutMillis?: number;
  /**
   * Role sessions are confined to when the platform's role bypasses RLS (superuser /
   * BYPASSRLS). Default `app_rls`. See rls-role.ts.
   */
  rlsRole?: string;
  /**
   * Install `arrayParamGuard` as the ORM's `onQuery` hook: a JS array bound as a raw SQL parameter
   * (anywhere but `IN (?)` / `VALUES (?)`) throws `ArrayParamError` before the query is sent.
   * Default: on under Vitest or with `NODE_ENV` `test` / `development` (`arrayParamGuardDefault`),
   * off elsewhere. See pg-array.ts.
   */
  guardArrayParams?: boolean;
}

let ormSeq = 0;

export function createOrmConfig(opts: ServiceOrmOptions, confinement?: RlsConfinement): Options {
  return {
    clientUrl: opts.connectionString(),
    entities: opts.entities,
    discovery: { warnWhenNoEntities: false },
    // Never share the transaction context with another service's ORM in this process.
    contextName: `orm-${++ormSeq}`,
    // Every request forks; touching the global context is a bug.
    allowGlobalContext: false,
    // Encore owns the schema (SQL migrations); never let the ORM create or alter it.
    ensureDatabase: false,
    schemaGenerator: { disableForeignKeys: false },
    pool: {
      min: 0,
      max: opts.poolMax ?? 10,
      ...(confinement ? { afterCreate: confiningAfterCreate(confinement) } : {}),
    },
    // pg-pool applies this to every acquire, a caller queued for a busy pool included.
    ...(opts.acquireTimeoutMillis === undefined
      ? {}
      : { driverOptions: { connectionTimeoutMillis: opts.acquireTimeoutMillis } }),
    debug: opts.debug ?? false,
    forceUtcTimezone: true,
    // Dev and tests: a JS array bound as a raw SQL parameter fails loudly here, not as 22P02 / 42601.
    ...((opts.guardArrayParams ?? arrayParamGuardDefault()) ? { onQuery: arrayParamGuard } : {}),
  };
}

/** A lazily-initialised ORM for one service. Safe to call from module scope. */
export function serviceOrm(opts: ServiceOrmOptions): () => Promise<MikroORM> {
  let pending: Promise<MikroORM> | null = null;
  return () => {
    pending ??= (async () => {
      const confinement: RlsConfinement = { role: null };
      const orm = await MikroORM.init(createOrmConfig(opts, confinement));
      try {
        await enforceRls(orm, confinement, opts.rlsRole ?? DEFAULT_RLS_ROLE);
      } catch (e) {
        await orm.close(true).catch(() => undefined);
        throw e;
      }
      return orm;
    })().catch((e: unknown) => {
      pending = null;
      throw e;
    });
    return pending;
  };
}

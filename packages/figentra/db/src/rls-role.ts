import type { MikroORM } from "@mikro-orm/postgresql";

/*
 * Keeps RLS meaningful whatever role the platform hands us.
 *
 * Row-level security (even FORCE) is skipped entirely for a SUPERUSER or a BYPASSRLS role. The
 * connection role is chosen by the platform, not by us: locally Encore connects as a plain
 * service role, but a test cluster or a managed database can connect as a superuser / owner
 * with BYPASSRLS — and then every policy is a no-op and a forgotten filter leaks across tenants.
 *
 * So the ORM checks the session role once at start-up. When it would bypass RLS, it confines
 * every pooled connection to a dedicated role that cannot (NOSUPERUSER NOBYPASSRLS):
 *
 *   1. ensure the role exists (cluster-wide, idempotent) with read/write on table data via the
 *      predefined pg_read_all_data / pg_write_all_data roles (neither bypasses RLS) — the same
 *      privileges Encore gives its own service role — falling back to per-table grants;
 *   2. let the session user switch to it (membership; a superuser needs none);
 *   3. reconnect with a pool `afterCreate` that runs `set_config('role', …, false)` on every new
 *      connection, and verify the confined session no longer bypasses RLS — or refuse to start.
 *
 * withTenant / withScope / withGlobal also set the role transaction-locally, so a proxy that
 * reuses server connections across clients can't hand a transaction an unconfined session.
 * When the platform role already honours RLS (local Encore), none of this runs.
 */

export const DEFAULT_RLS_ROLE = "app_rls";

const ROLE_IDENT = /^[a-z_][a-z0-9_]{0,62}$/;

/** ORM → the role its sessions are confined to (only set when confinement was needed). */
const confined = new WeakMap<MikroORM, string>();

/** The role `orm`'s sessions run as when the platform role bypasses RLS; else undefined. */
export function confinedRole(orm: MikroORM): string | undefined {
  return confined.get(orm);
}

interface RoleState {
  user: string;
  superuser: boolean;
  bypassrls: boolean;
}

const ROLE_STATE_SQL = `SELECT current_user AS "user", r.rolsuper AS superuser, r.rolbypassrls AS bypassrls
FROM pg_roles r WHERE r.rolname = current_user`;

async function roleState(orm: MikroORM): Promise<RoleState> {
  const rows = await orm.em
    .fork({ disableContextResolution: true })
    .getConnection()
    .execute<RoleState[]>(ROLE_STATE_SQL);
  const s = rows[0];
  if (!s) throw new Error("rls: could not read the session role");
  return s;
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Concurrent DDL on shared catalogs (24 databases start at once) can collide; retry those. */
async function retrying(run: () => Promise<unknown>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await run();
      return;
    } catch (e) {
      // MikroORM's DriverException and pg's DatabaseError both carry the SQLSTATE as `code`.
      const code = typeof e === "object" && e !== null && "code" in e ? e.code : undefined;
      const transient = code === "XX000" || code === "40001" || code === "40P01";
      if (!transient || attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 20 * attempt + Math.random() * 30));
    }
  }
}

async function provision(orm: MikroORM, role: string, state: RoleState): Promise<void> {
  const conn = orm.em.fork({ disableContextResolution: true }).getConnection();
  const r = quoteIdent(role);
  await retrying(() =>
    conn.execute(`DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
    CREATE ROLE ${r} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE INHERIT;
  END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$`),
  );

  // Predefined roles exist from Postgres 14; older servers answer false here.
  const has = async (granted: string) => {
    try {
      const rows = await conn.execute<{ ok: boolean }[]>(
        `SELECT pg_has_role(?, ?, 'MEMBER') AS ok`,
        [role, granted],
      );
      return rows[0]?.ok === true;
    } catch {
      return false;
    }
  };

  let viaPredefined = (await has("pg_read_all_data")) && (await has("pg_write_all_data"));
  if (!viaPredefined) {
    try {
      await retrying(() => conn.execute(`GRANT pg_read_all_data, pg_write_all_data TO ${r}`));
      viaPredefined = true;
    } catch {
      viaPredefined = false;
    }
  }
  if (!viaPredefined) {
    // No admin on the predefined roles: grant on what exists now (the ORM starts after
    // migrations, and re-runs this on every start).
    await retrying(() =>
      conn.execute(
        `GRANT USAGE ON SCHEMA public TO ${r};
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r};
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${r}`,
      ),
    );
  }

  // A superuser may SET ROLE to anyone; anyone else needs membership.
  if (!state.superuser) {
    const member = (
      await conn.execute<{ ok: boolean }[]>(`SELECT pg_has_role(current_user, ?, 'MEMBER') AS ok`, [
        role,
      ])
    )[0]?.ok;
    if (!member) await retrying(() => conn.execute(`GRANT ${r} TO ${quoteIdent(state.user)}`));
  }
}

export interface RlsConfinement {
  /** Role every new pooled connection switches to; null until confinement is needed. */
  role: string | null;
}

/** The pool hook: switch each new connection to the confined role once one is set. */
export function confiningAfterCreate(c: RlsConfinement) {
  return (
    conn: { query: (sql: string, params: unknown[], cb: (err: Error | null) => void) => void },
    done: (err: Error | null, conn: unknown) => void,
  ): void => {
    if (!c.role) return done(null, conn);
    conn.query("SELECT set_config('role', $1, false)", [c.role], (err) => done(err, conn));
  };
}

/**
 * Run once after `MikroORM.init`: if the session role bypasses RLS, confine the pool to
 * `role` and verify it; throws (the ORM refuses to start) when that is impossible.
 */
export async function enforceRls(orm: MikroORM, c: RlsConfinement, role: string): Promise<void> {
  if (!ROLE_IDENT.test(role)) throw new Error(`rls: bad role name "${role}"`);
  const before = await roleState(orm);
  if (!before.superuser && !before.bypassrls) return;

  try {
    await provision(orm, role, before);
  } catch (e) {
    throw new Error(
      `rls: the database role "${before.user}" bypasses row-level security and could not be ` +
        `confined to "${role}" (${e instanceof Error ? e.message : String(e)}). Refusing to start: tenant isolation ` +
        `would rest on the application filter alone.`,
      { cause: e },
    );
  }
  c.role = role;
  await orm.reconnect();
  const after = await roleState(orm);
  if (after.superuser || after.bypassrls || after.user !== role)
    throw new Error(
      `rls: confining "${before.user}" to "${role}" failed (session runs as "${after.user}"). ` +
        `Refusing to start.`,
    );
  confined.set(orm, role);
  // Operational evidence: shows up once per ORM in the environment's logs.
  console.warn(
    `rls: database role "${before.user}" bypasses row-level security ` +
      `(superuser=${before.superuser}, bypassrls=${before.bypassrls}); sessions confined to "${role}".`,
  );
}

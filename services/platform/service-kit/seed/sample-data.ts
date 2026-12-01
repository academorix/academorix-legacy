import { ID_PREFIX } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { tenantOwnedTables, type DemoDataOptions } from "./tenant-data";

/*
 * "Remove sample data" (onboarding, spec 045 Req 11; S.66): every service runs this on its OWN
 * database through its private `purgeSample` (`<service>/demo-purge.ts`), fanned out by
 * tenancy/sample.ts with the ids tenancy's `sample_records` registry holds.
 *
 * Unlike the demo purges it never empties a table: it deletes, inside `withTenant` (RLS stays
 * ENABLE + FORCE) AND with an explicit `tenant_id` predicate, only rows that reference a
 * registered sample id in any uuid / text / array column — the athlete row, its enrollments,
 * roster rows, read models, registers. Ids are UUIDv7 (unique), and a public id's 26-character
 * body is the same for every kind, so a match is a reference. A deleted row's own key joins the
 * set, so rows hanging off it go in the next sweep; children before parents, a table a foreign
 * key still blocks (SQLSTATE 23503) is retried in the next sweep. Any other failure (append-only
 * tables — audit, ledger … — refuse DELETE by trigger and keep their rows) is logged with the
 * table and the table is left alone. The tenant id and the caller's user id are never added to
 * the set, and a table keyed by the tenant alone is never touched.
 *
 * Records the academy added itself are never taken with the sample: a table that holds a
 * registered record (scopes, athletes, sessions, plans …) is an "entity" table, and a row there
 * whose own key is not registered — a real team under "Sample branch", a real athlete on a
 * sample plan — is a conflict. Any conflict rolls the whole purge back and is reported, so
 * tenancy runs every service in `check` mode first and refuses removal (failed_precondition)
 * before deleting anything. Rows that only hang off sample records (enrollments, registers,
 * read models) still go.
 *
 * shortcut: scans every text column of the tenant's rows (no index on most); fine for a founder's
 * new academy, revisit if sample removal runs on large tenants.
 */

export interface PurgeSampleRequest {
  /** `ten_…` */
  tenantId: string;
  /** Public ids of the sample records (`ath_…`, `scp_…`, `evt_…` …). */
  ids: string[];
  /** Public ids never to treat as sample (the founder's user id). */
  protect: string[];
  /** Roll back and only report what would be deleted and the conflicts. */
  check?: boolean;
}

export interface PurgeSampleResponse {
  service: string;
  deleted: number;
  /** `table:key` of records the academy added that reference sample data (nothing deleted). */
  conflicts: string[];
}

/** Thrown inside the transaction to roll a check (or a conflicted purge) back. */
class RollBack extends Error {}

const sqlState = (e: unknown): string | undefined => {
  const x = e as { code?: unknown; sqlState?: unknown; cause?: { code?: unknown } };
  for (const c of [x?.sqlState, x?.code, x?.cause?.code]) if (typeof c === "string") return c;
  return undefined;
};

const IDENT = /^[a-z_][a-z0-9_]*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PREFIXES = Object.entries(ID_PREFIX) as [keyof typeof ID_PREFIX, string][];

/** The row uuid behind any public id (whatever its kind), or null. */
export function uuidOfAnyId(value: string): string | null {
  if (UUID.test(value)) return value;
  const hit = PREFIXES.find(([, p]) => value.startsWith(`${p}_`));
  if (!hit) return null;
  try {
    return fromPublicId(hit[0], value);
  } catch {
    return null;
  }
}

/** A uuid's 26-character public-id body (the same for every kind). */
const bodyOf = (uuid: string) => toPublicId("tenant", uuid).slice(-26);
/** The uuid behind a 26-character body. */
const uuidOfBody = (body: string) => {
  try {
    return fromPublicId("tenant", `${ID_PREFIX.tenant}_${body}`);
  } catch {
    return null;
  }
};

/** A Postgres array literal (the query builder would spread a JS array into a list). Values here
 *  are table names, uuids and base32 bodies — no quotes or backslashes. */
const pgArray = (xs: readonly string[]) => `{${xs.map((x) => `"${x}"`).join(",")}}`;

interface Column {
  t: string;
  c: string;
  dt: string;
  udt: string;
}

const q = (name: string) => {
  if (!IDENT.test(name)) throw new Error(`sample purge: unexpected identifier "${name}"`);
  return `"${name}"`;
};

export async function purgeSampleRows(
  service: string,
  orm: MikroORM,
  req: PurgeSampleRequest,
  opts: DemoDataOptions = {},
): Promise<PurgeSampleResponse> {
  const tenantUuid = fromPublicId("tenant", req.tenantId);
  const protect = new Set([tenantUuid, ...req.protect.map(uuidOfAnyId).filter((x) => !!x)]);
  const ids = new Set(req.ids.map(uuidOfAnyId).filter((x): x is string => !!x && !protect.has(x)));
  if (!ids.size) return { service, deleted: 0, conflicts: [] };
  const registered = new Set(ids);
  const tables = await tenantOwnedTables(orm);
  const conn = orm.em.fork().getConnection();
  const columns = await conn.execute<Column[]>(
    `SELECT table_name AS t, column_name AS c, data_type AS dt, udt_name AS udt
       FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = ANY(?::text[])`,
    [pgArray(tables)],
  );
  const pks = await conn.execute<{ t: string; cols: string[] }[]>(
    `SELECT tc.table_name AS t, array_agg(k.column_name::text ORDER BY k.ordinal_position) AS cols
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage k
         ON k.constraint_name = tc.constraint_name AND k.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = current_schema()
      GROUP BY tc.table_name`,
  );
  const keyOf = new Map(
    pks.map((p) => {
      const own = p.cols.filter((c) => c !== "tenant_id");
      return [p.t, own.length === 1 ? own[0]! : null] as const;
    }),
  );
  // A table keyed by the tenant alone (settings singletons) is the academy's, never sample.
  const targets = tables.filter((t) => {
    const p = pks.find((x) => x.t === t);
    return !(p && p.cols.length === 1 && p.cols[0] === "tenant_id");
  });

  let deleted = 0;
  const conflicts: string[] = [];
  const failed = new Set<string>();
  const uuidOfKey = (v: string) =>
    UUID.test(v) ? v : v.length >= 26 ? uuidOfBody(v.slice(-26)) : null;
  try {
    await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
      for (const s of opts.restrictedSettings ?? []) {
        if (!/^app\.[a-z_]+$/.test(s)) throw new Error(`sample purge: unexpected setting "${s}"`);
        await em.execute(`SELECT set_config('${s}', 'on', true)`);
      }
      // Entity tables: their own key column holds a registered record.
      const entity = new Set<string>();
      const regUuids = pgArray([...registered]);
      const regBodies = pgArray([...registered].map(bodyOf));
      for (const t of targets) {
        const key = keyOf.get(t);
        if (!key) continue;
        const [hit] = await em.execute<unknown[]>(
          `SELECT 1 FROM ${q(t)} WHERE tenant_id = ?::uuid
            AND (${q(key)}::text = ANY(?::text[]) OR right(${q(key)}::text, 26) = ANY(?::text[]))
          LIMIT 1`,
          [tenantUuid, regUuids, regBodies],
        );
        if (hit) entity.add(t);
      }
      for (let sweep = 0; sweep < 25; sweep++) {
        const uuids = pgArray([...ids]);
        const bodies = pgArray([...ids].map(bodyOf));
        let thisSweep = 0;
        for (const t of targets) {
          if (failed.has(t)) continue;
          const preds: string[] = [];
          const params: unknown[] = [tenantUuid];
          for (const col of columns.filter((x) => x.t === t && x.c !== "tenant_id")) {
            const c = q(col.c);
            if (col.udt === "uuid") {
              preds.push(`${c} = ANY(?::uuid[])`);
              params.push(uuids);
            } else if (col.udt === "_uuid") {
              preds.push(`${c} && ?::uuid[]`);
              params.push(uuids);
            } else if (col.udt === "text" || col.udt === "varchar") {
              preds.push(`(${c} = ANY(?::text[]) OR right(${c}, 26) = ANY(?::text[]))`);
              params.push(uuids, bodies);
            } else if (col.udt === "_text" || col.udt === "_varchar") {
              preds.push(
                `EXISTS (SELECT 1 FROM unnest(${c}) v WHERE v = ANY(?::text[]) OR right(v, 26) = ANY(?::text[]))`,
              );
              params.push(uuids, bodies);
            }
          }
          if (!preds.length) continue;
          const key = keyOf.get(t);
          await em.execute("SAVEPOINT sample_purge");
          try {
            const rows = await em.execute<Record<string, unknown>[]>(
              `DELETE FROM ${q(t)} WHERE tenant_id = ?::uuid AND (${preds.join(" OR ")})` +
                (key ? ` RETURNING ${q(key)}::text AS k` : ` RETURNING 1 AS k`),
              params,
            );
            await em.execute("RELEASE SAVEPOINT sample_purge");
            thisSweep += rows.length;
            if (key)
              for (const r of rows) {
                const v = String(r.k ?? "");
                const u = uuidOfKey(v);
                if (entity.has(t) && !(u && registered.has(u))) conflicts.push(`${t}:${v}`);
                if (u && !protect.has(u)) ids.add(u);
              }
          } catch (e) {
            await em.execute("ROLLBACK TO SAVEPOINT sample_purge");
            if (sqlState(e) !== "23503") {
              failed.add(t);
              warn("sample purge: table skipped", {
                service,
                table: t,
                sqlState: sqlState(e) ?? null,
                error: e instanceof Error ? e.message : String(e),
              });
            }
          }
        }
        deleted += thisSweep;
        if (!thisSweep) break;
      }
      if (req.check || conflicts.length) throw new RollBack();
    });
  } catch (e) {
    if (!(e instanceof RollBack)) throw e;
  }
  return { service, deleted, conflicts };
}

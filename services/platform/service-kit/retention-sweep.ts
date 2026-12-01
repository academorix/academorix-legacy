import { fromPublicId, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";

/*
 * The shared core of the carve-out retention sweeps (apps/academorix/help/src/internal/policies/tenant-erasure.md). Tenant
 * erasure keeps the statutory carve-outs — the ledger and finance records, sealed safeguarding
 * cases, the audit log — and these daily crons purge them once their period ends. Each owning
 * service (commerce, finance, safety, audit) has a `retention.ts` that:
 *
 *   1. asks tenancy for the academies in `erasing` / `erased` and the retention periods
 *      snapshotted when erasure began (`POST /internal/tenancy/erasure/retention-targets`; an
 *      academy's own settings are erased with it, so tenancy keeps the numbers);
 *   2. works only for an academy whose period has ended (never below the statutory floors,
 *      which tenancy already applies);
 *   3. deletes inside `withTenant` (RLS ENABLE + FORCE) AND with an explicit
 *      `WHERE tenant_id = $1`, with a transaction-local flag that the table's append-only
 *      trigger admits for that one tenant;
 *   4. logs counts only.
 *
 * Idempotent: a second run deletes zero rows.
 */

/** The shape of one academy in `retention-targets` (tenancy/erasure.ts `RetentionTargetWire`). */
export interface RetentionTarget {
  tenantId: string;
  status: string;
  erasingSince: string | null;
  erasedAt: string | null;
  financialYears: number;
  /** `quarterly` (UAE default) or `monthly`: the academy's VAT period, snapshotted with the years. */
  vatPeriod: string;
  safeguardingYears: number;
  auditYears: number;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const SETTING = /^app\.[a-z_]+$/;

/** `date` plus whole calendar years, in UTC (29 February rolls to 28 February). */
export function addYears(date: Date, years: number): Date {
  const d = new Date(date.getTime());
  const month = d.getUTCMonth();
  d.setUTCFullYear(d.getUTCFullYear() + years);
  if (d.getUTCMonth() !== month) d.setUTCDate(0);
  return d;
}

/**
 * The instant erasure began for retention purposes: the day `due` was published
 * (`erase_after`), else the day the last service reported. Nothing is written to a record after
 * the academy goes read-only, so counting from here keeps every record at least as long as its
 * own period requires.
 */
export function erasureStart(t: RetentionTarget): Date | null {
  const raw = t.erasingSince ?? t.erasedAt;
  return raw ? new Date(raw) : null;
}

/** Whether `years` have passed since erasure began. An academy with no start date never is. */
export function periodEnded(t: RetentionTarget, years: number, now: Date): boolean {
  const start = erasureStart(t);
  if (!start) return false;
  return addYears(start, years).getTime() <= now.getTime();
}

export interface PurgeOptions {
  /** Transaction-local setting the tables' append-only triggers admit (e.g. `app.retention_purge`). */
  readonly flag?: string;
  /** RESTRICTIVE-policy settings the delete must see through (e.g. `app.safeguarding`). */
  readonly restrictedSettings?: readonly string[];
  /**
   * Per-table row filter (fixed SQL written in code, never user input), each with exactly one
   * `?` placeholder bound to `cutoff`. A table without an entry is deleted whole. Used by the
   * financial sweeps to purge each record by the VAT period it belongs to.
   */
  readonly where?: Readonly<Record<string, string>>;
  readonly cutoff?: Date;
}

/**
 * Delete every row of `tables` for one academy: children before parents (a table an FK still
 * blocks is retried after the others), each attempt behind a savepoint. Returns the rows
 * deleted per table; tables still blocked at the end are omitted from the counts and returned
 * in `blocked` so the caller can log them.
 */
export async function purgeTenantTables(
  orm: MikroORM,
  tenantId: string,
  tables: readonly string[],
  opts: PurgeOptions = {},
): Promise<{ deleted: Record<string, number>; blocked: string[] }> {
  const uuid = fromPublicId("tenant", tenantId);
  for (const t of tables) if (!IDENT.test(t)) throw new Error(`retention: bad table "${t}"`);
  for (const s of [...(opts.flag ? [opts.flag] : []), ...(opts.restrictedSettings ?? [])])
    if (!SETTING.test(s)) throw new Error(`retention: bad setting "${s}"`);
  if (Object.keys(opts.where ?? {}).length > 0 && !opts.cutoff)
    throw new Error("retention: row filters need a cutoff");
  for (const t of Object.keys(opts.where ?? {}))
    if (!tables.includes(t)) throw new Error(`retention: filter for unknown table "${t}"`);
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    if (opts.flag) await em.execute(`SELECT set_config('${opts.flag}', 'on', true)`);
    for (const s of opts.restrictedSettings ?? [])
      await em.execute(`SELECT set_config('${s}', 'on', true)`);
    const deleted: Record<string, number> = {};
    let remaining = [...tables];
    for (let pass = 0; remaining.length > 0 && pass <= tables.length; pass++) {
      const next: string[] = [];
      for (const t of remaining) {
        await em.execute("SAVEPOINT retention_purge");
        try {
          const filter = opts.where?.[t];
          const r = await em.execute<{ affectedRows?: number }>(
            `DELETE FROM "${t}" WHERE tenant_id = ?::uuid${filter ? ` AND ${filter}` : ""}`,
            filter ? [uuid, (opts.cutoff as Date).toISOString()] : [uuid],
            "run",
          );
          deleted[t] = (deleted[t] ?? 0) + (r.affectedRows ?? 0);
          await em.execute("RELEASE SAVEPOINT retention_purge");
        } catch {
          await em.execute("ROLLBACK TO SAVEPOINT retention_purge");
          next.push(t);
        }
      }
      if (next.length === remaining.length) break;
      remaining = next;
    }
    return { deleted, blocked: remaining };
  });
}

/** Sum a counts record (for the one-line log). */
export const total = (counts: Record<string, number>): number =>
  Object.values(counts).reduce((a, b) => a + b, 0);

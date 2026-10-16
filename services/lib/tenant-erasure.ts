import { ERASING_TENANT_SETTING, fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { info, warn } from "encore.dev/log";

import type { ErasureRetentionV1, TenantErasureRequestedV1 } from "../platform/tenancy/events";
import { tenantOwnedTables } from "./seed/tenant-data";

/*
 * Per-service tenant erasure (docs/policies/tenant-erasure.md, ADR 0018). Every service with a
 * database subscribes to `tenancy.tenant-erasure-requested` in its own `tenant-erasure.ts` and
 * hands this module its plan. On `due` (the academy's 30-day grace period is over):
 *
 *   1. ask tenancy (`erasureClearance`) whether the academy really is erasing — a stale,
 *      replayed or early message deletes nothing — and take the retention snapshot from there;
 *   2. in ONE transaction inside `withTenant` (RLS stays FORCE) with ERASING_TENANT_SETTING set
 *      to this tenant: run the plan's `prepare` (anonymise financial rows, seal safeguarding
 *      cases, remove stored objects), then delete the tenant's rows from every tenant-owned
 *      table except the plan's `keep` list — an explicit `WHERE tenant_id = …` on every
 *      statement as well, children before parents (a table a foreign key still blocks is tried
 *      again in the next pass);
 *   3. forget the tenant in the service's global `known_tenants` / `workflow_tenants`, so no cron
 *      acts for it again;
 *   4. report to tenancy (`recordErasureStep`): rows deleted / anonymised, the tables kept on
 *      purpose with the date they may go (`keptUntil`), and any table that refused unexpectedly.
 *
 * On `purge` for this service (tenancy re-sends at `keptUntil`), the plan's `purge` deletes what
 * reached the end of its retention and reports the next date (or none).
 *
 * Append-only tables (consents, signatures, the ledger, the audit log …) refuse DELETE by
 * trigger except while ERASING_TENANT_SETTING names the row's tenant (`erasableAppendOnlySql`,
 * @academorix/db) — only this module sets it, and only after step 1. Redelivery is safe: a
 * second run deletes nothing new and reports the same.
 */

export interface ErasureClearance {
  /** The academy is erasing or erased (its grace period is over). */
  erasing: boolean;
  /** When erasure started (ISO). */
  erasingAt: string | null;
  retention: ErasureRetentionV1 | null;
}

export interface ErasureStepReport {
  tenantId: string;
  service: string;
  phase: "erase" | "purge";
  deleted: number;
  /** Rows the plan's `prepare` anonymised, sealed or removed itself. */
  anonymised: number;
  keptTables: string[];
  retainedTables: string[];
  /** ISO; null = nothing kept any more. */
  keptUntil: string | null;
}

/** The two tenancy calls, made from the service's own file (Encore attributes a client call to it). */
export interface ErasureTenancy {
  clearance(req: { tenantId: string }): Promise<ErasureClearance>;
  report(req: ErasureStepReport): Promise<void>;
}

export interface ErasureContext {
  em: EntityManager;
  /** Public tenant id (`ten_…`). */
  tenantId: string;
  /** The tenant's uuid, for SQL. */
  uuid: string;
  retention: ErasureRetentionV1;
  /** When erasure started — the reference date of every retention period. */
  erasingAt: Date;
  now: Date;
}

export interface ErasurePlan {
  /** The Encore service name (as tenancy lists it). */
  service: string;
  getOrm: () => Promise<MikroORM>;
  /** Settings a RESTRICTIVE policy keys on (safeguarding, clinical notes), set to 'on'. */
  restrictedSettings?: readonly string[];
  /** Tables kept at erasure on purpose (financial evidence, sealed cases, the audit log). */
  keep?: readonly string[];
  /**
   * Runs first, in the erasure's transaction: anonymise / seal kept rows, or remove what the
   * generic delete can't reach (global tables, stored objects). Returns the rows it touched.
   */
  prepare?: (ctx: ErasureContext) => Promise<number>;
  /** When the kept rows may go (after the delete). Null = nothing kept. */
  keptUntil?: (ctx: ErasureContext) => Promise<Date | null>;
  /**
   * A retention purge: delete kept rows whose hold has ended; return the next date (or null).
   * Default: delete every row of every `keep` table (one hold for all of them).
   */
  purge?: (ctx: ErasureContext) => Promise<{ deleted: number; keptUntil: Date | null }>;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const SETTING = /^app\.[a-z_]+$/;

function quoted(name: string): string {
  if (!IDENT.test(name)) throw new Error(`tenant erasure: unexpected table name "${name}"`);
  return `"${name}"`;
}

/** End of the calendar year `from` falls in, plus `years` (UTC) — covers every VAT period of that year. */
export function endOfYearPlus(from: Date, years: number): Date {
  return new Date(Date.UTC(from.getUTCFullYear() + years, 11, 31, 23, 59, 59));
}

/** `from` plus whole years (UTC). */
export function addYears(from: Date, years: number): Date {
  const d = new Date(from.getTime());
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d;
}

/** When financial records kept at erasure may go: the end of that year + the academy's years. */
export function financialKeptUntil(ctx: Pick<ErasureContext, "erasingAt" | "retention">): Date {
  return endOfYearPlus(ctx.erasingAt, ctx.retention.financialYears);
}

/** Whether the tenant still has rows in any of `tables` (in the erasure's transaction). */
export async function hasRows(ctx: ErasureContext, tables: readonly string[]): Promise<boolean> {
  for (const t of tables) {
    const r = await ctx.em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM ${quoted(t)} WHERE tenant_id = ?::uuid`,
      [ctx.uuid],
    );
    if ((r[0]?.n ?? 0) > 0) return true;
  }
  return false;
}

/** The common `keptUntil`: the financial date when any of `tables` still holds rows, else null. */
export const keptForFinancial =
  (tables: readonly string[]) =>
  async (ctx: ErasureContext): Promise<Date | null> =>
    (await hasRows(ctx, tables)) ? financialKeptUntil(ctx) : null;

async function enter(em: EntityManager, uuid: string, restricted: readonly string[]) {
  for (const s of restricted) {
    if (!SETTING.test(s)) throw new Error(`tenant erasure: unexpected setting "${s}"`);
    await em.execute(`SELECT set_config('${s}', 'on', true)`);
  }
  await em.execute(`SELECT set_config('${ERASING_TENANT_SETTING}', ?, true)`, [uuid]);
}

/**
 * Delete the tenant's rows from `tables` (multi-pass, children before parents). Returns the rows
 * deleted and the tables that still refused (an append-only trigger, or a foreign key from a
 * kept row).
 */
export async function deleteTenantRows(
  em: EntityManager,
  uuid: string,
  tables: readonly string[],
): Promise<{ deleted: number; retained: string[] }> {
  let remaining = [...tables];
  let deleted = 0;
  for (let pass = 0; remaining.length > 0 && pass <= tables.length; pass++) {
    const next: string[] = [];
    for (const t of remaining) {
      await em.execute("SAVEPOINT tenant_erasure");
      try {
        const r = await em.execute<{ affectedRows?: number }>(
          `DELETE FROM ${quoted(t)} WHERE tenant_id = ?::uuid`,
          [uuid],
          "run",
        );
        deleted += r.affectedRows ?? 0;
        await em.execute("RELEASE SAVEPOINT tenant_erasure");
      } catch {
        await em.execute("ROLLBACK TO SAVEPOINT tenant_erasure");
        next.push(t);
      }
    }
    if (next.length === remaining.length) break;
    remaining = next;
  }
  return { deleted, retained: remaining };
}

/**
 * The global "tenants this service works for" tables a cron iterates: the service's own
 * `known_tenants` and, when it hosts durable workflows, `workflow_tenants` (@academorix/workflows).
 */
const KNOWN_TENANT_TABLES = ["known_tenants", "workflow_tenants"] as const;

async function forgetKnownTenant(orm: MikroORM, uuid: string): Promise<number> {
  const has = await orm.em
    .fork()
    .getConnection()
    .execute<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ANY(?::text[])`,
      [`{${KNOWN_TENANT_TABLES.join(",")}}`],
    );
  let n = 0;
  for (const t of KNOWN_TENANT_TABLES) {
    if (!has.some((h) => h.table_name === t)) continue;
    const r = await withGlobal(orm, (em) =>
      em.execute<{ affectedRows?: number }>(
        `DELETE FROM ${t} WHERE tenant_id = ?::uuid`,
        [uuid],
        "run",
      ),
    );
    n += r.affectedRows ?? 0;
  }
  return n;
}

/** Erase one tenant's rows in this service (the `due` step). Exported for tests. */
export async function eraseTenant(
  plan: ErasurePlan,
  tenantId: string,
  clearance: { erasingAt: Date; retention: ErasureRetentionV1 },
  now = new Date(),
): Promise<ErasureStepReport> {
  const orm = await plan.getOrm();
  const uuid = fromPublicId("tenant", tenantId);
  const keep = new Set(plan.keep ?? []);
  const tables = (await tenantOwnedTables(orm)).filter((t) => !keep.has(t));
  const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await enter(em, uuid, plan.restrictedSettings ?? []);
    const ctx: ErasureContext = { em, tenantId, uuid, now, ...clearance };
    const anonymised = (await plan.prepare?.(ctx)) ?? 0;
    const { deleted, retained } = await deleteTenantRows(em, uuid, tables);
    const keptUntil = (await plan.keptUntil?.(ctx)) ?? null;
    return { anonymised, deleted, retained, keptUntil };
  });
  out.deleted += await forgetKnownTenant(orm, uuid);
  return {
    tenantId,
    service: plan.service,
    phase: "erase",
    deleted: out.deleted,
    anonymised: out.anonymised,
    keptTables: [...keep].sort(),
    retainedTables: out.retained.sort(),
    keptUntil: out.keptUntil?.toISOString() ?? null,
  };
}

/** Delete kept rows whose retention ended (the `purge` step). Exported for tests. */
export async function purgeTenant(
  plan: ErasurePlan,
  tenantId: string,
  clearance: { erasingAt: Date; retention: ErasureRetentionV1 },
  now = new Date(),
): Promise<ErasureStepReport> {
  const orm = await plan.getOrm();
  const uuid = fromPublicId("tenant", tenantId);
  const keep = [...(plan.keep ?? [])];
  const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await enter(em, uuid, plan.restrictedSettings ?? []);
    const ctx: ErasureContext = { em, tenantId, uuid, now, ...clearance };
    if (plan.purge) {
      const r = await plan.purge(ctx);
      return { ...r, retained: [] as string[] };
    }
    const r = await deleteTenantRows(em, uuid, keep);
    return { deleted: r.deleted, keptUntil: null, retained: r.retained };
  });
  return {
    tenantId,
    service: plan.service,
    phase: "purge",
    deleted: out.deleted,
    anonymised: 0,
    keptTables: out.keptUntil ? keep.sort() : [],
    retainedTables: out.retained.sort(),
    keptUntil: out.keptUntil?.toISOString() ?? null,
  };
}

/**
 * The subscription handler a service mounts:
 *
 *   new Subscription(tenantErasureRequested, "<service>-tenant-erasure", {
 *     handler: tenantErasureHandler(plan, {
 *       clearance: (r) => tenancy.erasureClearance(r),
 *       report: (r) => tenancy.recordErasureStep(r),
 *     }),
 *   });
 *
 * `requested` / `cancelled` need nothing here (the academy is read-only while closing); a
 * service with outbound work to stop handles those itself.
 */
export function tenantErasureHandler(plan: ErasurePlan, tenancy: ErasureTenancy) {
  return async (msg: TenantErasureRequestedV1): Promise<void> => {
    if (msg.kind !== "due" && !(msg.kind === "purge" && msg.service === plan.service)) return;
    const c = await tenancy.clearance({ tenantId: msg.tenantId });
    if (!c.erasing || !c.erasingAt || !c.retention) {
      warn("tenant erasure: academy is not erasing; nothing deleted", {
        service: plan.service,
        tenantId: msg.tenantId,
        kind: msg.kind,
      });
      return;
    }
    const clearance = { erasingAt: new Date(c.erasingAt), retention: c.retention };
    const report =
      msg.kind === "due"
        ? await eraseTenant(plan, msg.tenantId, clearance)
        : await purgeTenant(plan, msg.tenantId, clearance);
    // Counts and table names only — never a record's content.
    info("tenant erasure step", {
      service: plan.service,
      tenantId: msg.tenantId,
      phase: report.phase,
      deleted: report.deleted,
      anonymised: report.anonymised,
      kept: report.keptTables.length,
      retained: report.retainedTables.length,
    });
    await tenancy.report(report);
  };
}

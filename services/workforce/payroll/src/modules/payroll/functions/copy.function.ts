import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { finance } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded } from "#lib/errors";
import { getOrm } from "../../../database/orm";
import { payrollCarved } from "./carve-flag.function";

/*
 * The data half of the carve (ACA-2800). Each service has its own database, so a SQL migration
 * can't copy finance's rows here; the copy runs at run time, once per academy, on the academy's
 * first authorised call with `carve.payroll.enabled` on:
 *
 *   1. `payroll_copies` has a row for the academy → nothing to do.
 *   2. Read the academy's pay profiles and pay runs from finance AS the academy
 *      (`finance.exportPayroll`: finance reads them under its own RLS, so no other academy's row
 *      can come back; the profiles carry their full bank values, which stay inside the backend).
 *   3. Under a per-academy advisory lock, insert them with their ids kept (a ledger posting still
 *      points at the run it belongs to), ON CONFLICT DO NOTHING, and record the copy. A second
 *      caller waiting on the lock finds the copy row and writes nothing.
 *
 * Finance's rows are never deleted here: they stay until a follow-up drops them in the release
 * after this one, so turning the flag off again serves the old rows (a run prepared or paid while
 * it was on would then be missing there: see the note in 1_payroll.down.sql).
 */

type TenantAuth = AuthData & { tenantID: string };

/** True once the academy's rows were copied (or it had none to copy). */
async function copied(em: EntityManager): Promise<boolean> {
  const rows = await em.execute<{ one: number }[]>(`SELECT 1 AS one FROM payroll_copies LIMIT 1`);
  return rows.length > 0;
}

/** Copy the caller's academy's pay profiles and runs from finance, once. */
export async function ensureCopied(a: TenantAuth): Promise<void> {
  const orm = await getOrm();
  if (await withTenant(orm, a, copied)) return;
  const { profiles, runs } = await finance.exportPayroll();
  await withTenant(orm, a, async (em) => {
    await em.execute(
      `SELECT pg_advisory_xact_lock(hashtext('payroll_copy:' || current_setting('app.tenant_id', true)))`,
    );
    if (await copied(em)) return;
    for (const p of profiles)
      await em.execute(
        `INSERT INTO pay_profiles
           (id, tenant_id, scope_id, scope_path, staff_id, user_id, display_name, currency,
            starts_on, ends_on, salary_monthly_minor, allowances, per_session_minor,
            per_match_minor, assistant_rate_bps, commission_bps, bank, wps_person_id, active,
            updated_at)
         VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::uuid,
                 ?::ltree, ?::uuid, ?::uuid, ?, ?, ?::date, ?::date, ?::bigint, ?::jsonb,
                 ?::bigint, ?::bigint, ?, ?, ?::jsonb, ?, ?, ?::timestamptz)
         ON CONFLICT DO NOTHING`,
        [
          p.id,
          p.scopeId,
          p.scopePath,
          p.staffId,
          p.userId,
          p.displayName,
          p.currency,
          p.startsOn,
          p.endsOn,
          p.salaryMonthlyMinor,
          JSON.stringify(p.allowances),
          p.perSessionMinor,
          p.perMatchMinor,
          p.assistantRateBps,
          p.commissionBps,
          p.bank === null ? null : JSON.stringify(p.bank),
          p.wpsPersonId,
          p.active,
          p.updatedAt,
        ],
      );
    for (const r of runs)
      await em.execute(
        `INSERT INTO pay_runs
           (id, tenant_id, number, period_start, period_end, currency, status, payslips,
            adjustments, prepared_by, prepared_at, approved_by, approved_at, exported_by,
            exported_at, paid_by, paid_at)
         VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::date,
                 ?::date, ?, ?, ?::jsonb, ?::jsonb, ?::uuid, ?::timestamptz, ?::uuid,
                 ?::timestamptz, ?::uuid, ?::timestamptz, ?::uuid, ?::timestamptz)
         ON CONFLICT DO NOTHING`,
        [
          r.id,
          r.number,
          r.periodStart,
          r.periodEnd,
          r.currency,
          r.status,
          JSON.stringify(r.payslips),
          JSON.stringify(r.adjustments),
          r.preparedBy,
          r.preparedAt,
          r.approvedBy,
          r.approvedAt,
          r.exportedBy,
          r.exportedAt,
          r.paidBy,
          r.paidAt,
        ],
      );
    await em.execute(
      `INSERT INTO payroll_copies (tenant_id, pay_profiles, pay_runs)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?)
       ON CONFLICT DO NOTHING`,
      [profiles.length, runs.length],
    );
  });
}

/**
 * Every payroll endpoint calls this once the caller is authorised: with the carve flag off the
 * service answers `payroll_carve_off` (finance keeps serving); on, the academy's rows are copied
 * from finance first if they haven't been.
 */
export async function requireCarve(a: TenantAuth): Promise<void> {
  if (!(await payrollCarved()))
    throw coded.failedPrecondition(
      "payroll_carve_off",
      "Payroll is still served by finance; the payroll service is not switched on",
    );
  await ensureCopied(a);
}

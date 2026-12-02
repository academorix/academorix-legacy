import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import { getOrm } from "../../../database/orm";
import { loadSettings } from "./settings.action";

/*
 * What the payroll service (ACA-2800) still reads from finance. Internal only, each read as the
 * caller under RLS (the tenant comes from AuthData, never a request field); payroll authorises its
 * own readers before it calls any of these.
 *
 *   - `payrollSettings`: the two WPS settings (`finance.payroll.*`). Finance owns the `finance.*`
 *     settings and their one-off move from the legacy row, so payroll reads them through finance.
 *   - `payrollRegisters`: the attendance-register read model (submitted / confirmed), the evidence
 *     a session was delivered. Finance keeps the subscription that fills it.
 *   - `exportPayroll`: the per-academy copy source (payroll's first authorised call with
 *     `carve.payroll.enabled` on). The profiles carry their full bank values and MOL ids: they stay
 *     inside the backend, are written into payroll's own table and are never logged.
 */

/** The WPS employer id and routing code the academy saved (null = not set). */
export interface PayrollSettingsWire {
  wpsEmployerId: string | null;
  wpsEmployerRoutingCode: string | null;
}

export const payrollSettings = api(
  {
    expose: false,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/internal/finance/payroll/settings",
  },
  async (): Promise<PayrollSettingsWire> =>
    guard(async () => {
      const a = tenantCaller();
      const s = await withTenant(await getOrm(), a, (em) => loadSettings(em));
      return { wpsEmployerId: s.wpsEmployerId, wpsEmployerRoutingCode: s.wpsEmployerRoutingCode };
    }),
);

/** One submitted / confirmed attendance register: the event id (a uuid) and its state. */
export interface PayrollRegisterWire {
  eventId: string;
  state: string;
}

export const payrollRegisters = api(
  { expose: false, auth: true, method: "GET", path: "/internal/finance/payroll/registers" },
  async (): Promise<{ registers: PayrollRegisterWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const registers = await withTenant(await getOrm(), a, (em) =>
        em.execute<PayrollRegisterWire[]>(
          `SELECT event_id::text AS "eventId", state FROM registers
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
        ),
      );
      return { registers };
    }),
);

/** A pay profile row as copied (ids, dates and bigints as text; PII kept whole, inside the backend). */
export interface PayrollCopyProfile {
  id: string;
  scopeId: string;
  scopePath: string;
  staffId: string;
  userId: string | null;
  displayName: string;
  currency: string;
  startsOn: string;
  endsOn: string | null;
  salaryMonthlyMinor: string;
  allowances: { label: string; monthlyMinor: number }[];
  perSessionMinor: string;
  perMatchMinor: string | null;
  assistantRateBps: number;
  commissionBps: number;
  bank: {
    bankName: string;
    accountName: string;
    iban: string;
    routingCode: string | null;
  } | null;
  wpsPersonId: string | null;
  active: boolean;
  updatedAt: string;
}

/** A pay run row as copied; the payslips and adjustments are opaque JSON, copied verbatim. */
export interface PayrollCopyRun {
  id: string;
  number: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  status: string;
  payslips: unknown;
  adjustments: unknown;
  preparedBy: string;
  preparedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  exportedBy: string | null;
  exportedAt: string | null;
  paidBy: string | null;
  paidAt: string | null;
}

export const exportPayroll = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/finance/payroll/export",
    sensitive: true,
  },
  async (): Promise<{ profiles: PayrollCopyProfile[]; runs: PayrollCopyRun[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const profiles = await em.execute<PayrollCopyProfile[]>(
          `SELECT id::text AS id, scope_id::text AS "scopeId", scope_path::text AS "scopePath",
                  staff_id::text AS "staffId", user_id::text AS "userId",
                  display_name AS "displayName", currency, starts_on::text AS "startsOn",
                  ends_on::text AS "endsOn", salary_monthly_minor::text AS "salaryMonthlyMinor",
                  allowances, per_session_minor::text AS "perSessionMinor",
                  per_match_minor::text AS "perMatchMinor", assistant_rate_bps AS "assistantRateBps",
                  commission_bps AS "commissionBps", bank, wps_person_id AS "wpsPersonId", active,
                  updated_at::text AS "updatedAt"
             FROM pay_profiles
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            ORDER BY id`,
        );
        const runs = await em.execute<PayrollCopyRun[]>(
          `SELECT id::text AS id, number, period_start::text AS "periodStart",
                  period_end::text AS "periodEnd", currency, status, payslips, adjustments,
                  prepared_by::text AS "preparedBy", prepared_at::text AS "preparedAt",
                  approved_by::text AS "approvedBy", approved_at::text AS "approvedAt",
                  exported_by::text AS "exportedBy", exported_at::text AS "exportedAt",
                  paid_by::text AS "paidBy", paid_at::text AS "paidAt"
             FROM pay_runs
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            ORDER BY id`,
        );
        return { profiles, runs };
      });
    }),
);

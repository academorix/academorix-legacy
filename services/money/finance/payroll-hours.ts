import type { PayAdjustment, Payslip, PayslipLine, PayslipLineKind } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import { coded } from "../../lib/errors";
import { PayProfileRow, type PayProfile } from "./entities";
import {
  HOURS_SETTINGS_PREFIX,
  hourlyPayLines,
  hoursRuleFrom,
  mondayOf,
  splitHours,
  type HoursRule,
  type WorkedStretch,
} from "./rules-hours";

/*
 * Approved hours into the pay run (ACA-1346, W9): the glue between the pay run (./api.ts), the
 * academy's hours rule (`finance.payroll.hours.*` settings) and the timesheets. The pure split and
 * the line prices are in ./rules-hours.ts.
 *
 * A pay profile with an `hourlyRateMinor` above 0 is paid by the hour on top of whatever else it
 * has (salary, sessions, commission). Its lines enter `calculatePayslip` as earnings so the totals,
 * the WPS fixed / variable split (hours and overtime are variable income) and the branch cost
 * split stay the domain's own arithmetic; the lines are then given their own kind (`hours` or
 * `overtime`), hours, hourly rate and timesheet refs. Nothing here is stored apart from the payslip.
 *
 * Never pay a period as if nobody worked: when the academy has an hourly profile and its timesheets
 * can't be read (not connected, the workforce module off, or the read failed) the run refuses, as
 * the schedule read does for session pay.
 */

/** The fields of workforce's timesheet entry finance reads (contract v1, ACA-1339). */
export interface TimesheetEntryRead {
  date: string;
  inEventId: string | null;
  outEventId: string | null;
  inAt: string | null;
  outAt: string | null;
  workedMinutes: number;
  flags: string[];
}

export interface TimesheetsRead {
  /** False while the academy has the workforce module off: `sheets` is empty. */
  moduleOn: boolean;
  /** The academy's IANA time zone the local dates are in. */
  timeZone: string;
  /** One per staff member (`usr_…`). */
  sheets: { staffId: string; entries: TimesheetEntryRead[] }[];
}

/**
 * The timesheet read: workforce's internal `timesheets` call (`POST /internal/workforce/timesheets`,
 * `services/lib/contracts/workforce.ts` v1, hours only, never a rate). That call is built on the
 * workforce lane (ACA-1339, `feat/tri1-workforce-tasks-r2-2026-11-28`) and is not on this branch's
 * base yet, so until it lands this answers `null` (not connected) and a run with an hourly profile
 * refuses. Wiring it is this one body:
 *   `const r = await workforce.timesheets({ version: 1, from: req.from, to: req.to, staffIds: req.staffIds });`
 *   `return { moduleOn: r.moduleOn, timeZone: r.timeZone, sheets: r.sheets };`
 */
export async function readTimesheets(req: {
  from: string;
  to: string;
  staffIds: string[];
}): Promise<TimesheetsRead | null> {
  void req;
  return null;
}

/** What a run needs to pay hourly profiles: the rule and each user's stretches. */
export interface PeriodHours {
  rule: HoursRule;
  timeZone: string;
  byUser: Map<string, WorkedStretch[]>;
}

const NOT_CONNECTED =
  "Approved hours can't be read yet, so hourly pay can't be worked out. Remove the hourly rates or try again later.";
const MODULE_OFF =
  "Hourly pay is worked out from the Workforce clock. Turn on Workforce for this academy, or remove the hourly rates.";

/**
 * The academy's hours rule and the timesheets of everyone on an hourly rate, from the Monday of the
 * period's first week to its end; null when nobody is paid by the hour.
 */
export async function loadPeriodHours(
  em: EntityManager,
  tenantId: string,
  period: { start: string; end: string },
): Promise<PeriodHours | null> {
  const hourly = await em.find(
    PayProfileRow,
    { active: true, hourlyRateMinor: { $gt: 0 } },
    { filters: { scope: false } },
  );
  const employed = hourly.filter(
    (p) => p.startsOn <= period.end && (!p.endsOn || p.endsOn >= period.start),
  );
  if (!employed.length) return null;
  const { entries } = await settings.tenantValuesInternal({
    tenantId,
    prefix: HOURS_SETTINGS_PREFIX,
  });
  const rule = hoursRuleFrom(entries);
  const staffIds = [...new Set(employed.flatMap((p) => (p.userId ? [p.userId as string] : [])))];
  let read: TimesheetsRead | null;
  try {
    read = staffIds.length
      ? await readTimesheets({ from: mondayOf(period.start), to: period.end, staffIds })
      : { moduleOn: true, timeZone: "UTC", sheets: [] };
  } catch (e) {
    warn("payroll: the timesheets could not be read", { error: String(e) });
    throw coded.failedPrecondition("finance_api_not_allowed_now", NOT_CONNECTED);
  }
  if (!read) throw coded.failedPrecondition("finance_api_not_allowed_now", NOT_CONNECTED);
  if (!read.moduleOn) throw coded.failedPrecondition("finance_api_not_allowed_now", MODULE_OFF);
  const byUser = new Map<string, WorkedStretch[]>();
  for (const sheet of read.sheets)
    byUser.set(
      sheet.staffId,
      sheet.entries.map((e) => ({
        date: e.date,
        inAt: e.inAt,
        outAt: e.outAt,
        workedMinutes: e.workedMinutes,
        flags: e.flags,
        ref: e.inEventId ?? e.outEventId ?? `timesheet:${e.date}`,
      })),
    );
  return { rule, timeZone: read.timeZone, byUser };
}

const HOURS_REF = "hours-line:";

/**
 * One profile's payslip with its hourly pay. `calc` is `calculatePayslip` for this profile with
 * extra earnings appended to the run's adjustments.
 */
export function withHourlyPay(
  p: Pick<PayProfile, "staffId" | "userId" | "hourlyRateMinor">,
  period: { start: string; end: string },
  hours: PeriodHours | null,
  calc: (extra: PayAdjustment[]) => Payslip,
): Payslip {
  if (p.hourlyRateMinor <= 0 || !hours) return calc([]);
  const userId = (p.userId as string | null) ?? null;
  const b = splitHours({
    stretches: userId ? (hours.byUser.get(userId) ?? []) : [],
    period,
    rule: hours.rule,
    timeZone: hours.timeZone,
  });
  const { lines, warnings } = hourlyPayLines(b, p.hourlyRateMinor, hours.rule);
  if (!userId)
    warnings.push("No sign-in is linked to this person, so their timesheet can't be read");
  const priced = lines.filter((l) => l.amountMinor > 0);
  const extra: PayAdjustment[] = priced.map((l, i) => ({
    id: `${HOURS_REF}${i}` as PayAdjustment["id"],
    staffId: p.staffId as string as PayAdjustment["staffId"],
    kind: l.kind === "overtime" ? "overtime" : "bonus",
    label: l.label,
    amountMinor: l.amountMinor,
    addedBy: "system:hours" as PayAdjustment["addedBy"],
    addedAt: `${period.end}T23:59:59Z`,
  }));
  const slip = calc(extra);
  const lineOf = (l: PayslipLine): PayslipLine => {
    const ref = l.refs[0] ?? "";
    if (l.refs.length !== 1 || !ref.startsWith(HOURS_REF)) return l;
    const h = priced[Number(ref.slice(HOURS_REF.length))];
    if (!h) return l;
    return {
      // `hours` is finance's own line kind (the payslip is stored as JSON and served as a string).
      kind: h.kind as PayslipLineKind,
      label: h.label,
      quantity: h.quantity,
      rateMinor: h.rateMinor,
      amountMinor: l.amountMinor,
      refs: h.refs,
    };
  };
  return { ...slip, lines: slip.lines.map(lineOf), warnings: [...slip.warnings, ...warnings] };
}

/** `validatePayProfile` needs a salary, session rate or commission; an hourly rate counts too. */
export function hourlyProfileErrors(
  errors: Record<string, string>,
  hourlyRateMinor: number,
): Record<string, string> {
  const out = { ...errors };
  if (!Number.isSafeInteger(hourlyRateMinor) || hourlyRateMinor < 0)
    out.hourlyRateMinor = "Enter a whole, non-negative amount.";
  else if (hourlyRateMinor > 0 && out.salaryMonthlyMinor?.startsWith("Set a salary"))
    delete out.salaryMonthlyMinor;
  return out;
}

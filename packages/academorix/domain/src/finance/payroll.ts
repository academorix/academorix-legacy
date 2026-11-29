import type { Id, Iso, IsoDate } from "../core/ids";
import type { CoachAssignment, CoachRole } from "../people/people";
import type { AttendanceSheet, EventKind, ScheduledEvent } from "../scheduling/schedule";
import { assertMinor, bpsOf, daysFrom, mulDivRound } from "../commerce/amounts";
import type { LedgerAccount, LedgerEntry } from "../commerce/ledger";
import { allocateDiscount } from "../commerce/pricing";
import type { PayAdjustmentId, PayProfileId, PayRunId, PrivateSessionSaleId } from "./ids";

/*
 * Payroll for coaches and staff (academorix/expenses → payroll). Integer minor units.
 *
 * A pay profile combines up to three pay models:
 *   salary       monthly, pro-rated by calendar days when employment starts / ends mid-period
 *   per-session  a rate per DELIVERED session (training / trial) and per match, where
 *                delivered = the team's coach on that day, not cancelled, finished, and
 *                either marked completed or its register submitted (scheduling/attendance)
 *   commission   basis points of the net value of private sessions the coach delivered
 * plus fixed monthly allowances and per-run adjustments (bonus, deduction, …).
 *
 * Run: draft → approved (accrual posted) → exported (bank / WPS file) → paid (payment posted).
 */

// --- bank details (PII) ----------------------------------------------------------------------------

/**
 * Staff bank details — PII. Reads show `maskIban` / `maskTail` only; the full values leave
 * the service solely inside a bank / WPS export (`payroll.export`, audited).
 */
export interface BankDetails {
  bankName: string;
  accountName: string;
  iban: string;
  /** UAE WPS agent routing code (9 digits); null outside the UAE. */
  routingCode: string | null;
}

export const normalizeIban = (iban: string) => iban.replace(/\s+/g, "").toUpperCase();

/** ISO 13616 mod-97 check. */
export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const code = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of code) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

/** "AE07 •••• 1234" — country + check digits and the last four. */
export function maskIban(raw: string): string {
  const iban = normalizeIban(raw);
  return iban.length < 8 ? "••••" : `${iban.slice(0, 4)} •••• ${iban.slice(-4)}`;
}

/** "•••• 5678" for any identifier (WPS person id, account number). */
export const maskTail = (raw: string, keep = 4) =>
  raw.length <= keep ? "••••" : `•••• ${raw.slice(-keep)}`;

// --- profiles --------------------------------------------------------------------------------------

export interface Allowance {
  label: string;
  monthlyMinor: number;
}

export interface PayProfile {
  id: PayProfileId;
  staffId: Id<"staff">;
  /** Cost centre for this person's pay. */
  branchScopeId: Id<"scope">;
  currency: string;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  salaryMonthlyMinor: number;
  allowances: readonly Allowance[];
  /** Per delivered training / trial session; 0 = not paid per session. */
  perSessionMinor: number;
  /** Per delivered match; null = same as `perSessionMinor`. */
  perMatchMinor: number | null;
  /** Head coaches and assistants can be paid differently; bps of the rate (10 000 = 100%). */
  assistantRateBps: number;
  /** Commission on private sessions, bps of their net value. */
  commissionBps: number;
  bank: BankDetails | null;
  /** UAE MOL personal number (14 digits) for WPS — PII. */
  wpsPersonId: string | null;
  active: boolean;
}

export type PayModel = "salary" | "per_session" | "commission";

export function payModels(
  p: Pick<PayProfile, "salaryMonthlyMinor" | "perSessionMinor" | "perMatchMinor" | "commissionBps">,
): PayModel[] {
  const out: PayModel[] = [];
  if (p.salaryMonthlyMinor > 0) out.push("salary");
  if (p.perSessionMinor > 0 || (p.perMatchMinor ?? 0) > 0) out.push("per_session");
  if (p.commissionBps > 0) out.push("commission");
  return out;
}

/** Field errors for a profile (`{}` = valid). */
export function validatePayProfile(p: Omit<PayProfile, "id" | "active">): Record<string, string> {
  const e: Record<string, string> = {};
  const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (!whole(p.salaryMonthlyMinor)) e.salaryMonthlyMinor = "Enter a whole, non-negative amount.";
  if (!whole(p.perSessionMinor)) e.perSessionMinor = "Enter a whole, non-negative amount.";
  if (p.perMatchMinor !== null && !whole(p.perMatchMinor))
    e.perMatchMinor = "Enter a whole, non-negative amount.";
  if (!Number.isInteger(p.commissionBps) || p.commissionBps < 0 || p.commissionBps > 10_000)
    e.commissionBps = "Commission is between 0% and 100%.";
  if (
    !Number.isInteger(p.assistantRateBps) ||
    p.assistantRateBps < 0 ||
    p.assistantRateBps > 10_000
  )
    e.assistantRateBps = "Assistant rate is between 0% and 100%.";
  if (payModels(p).length === 0)
    e.salaryMonthlyMinor = "Set a salary, a session rate or a commission.";
  if (p.endsOn && p.endsOn < p.startsOn) e.endsOn = "Ends before it starts.";
  if (p.bank) {
    if (!isValidIban(p.bank.iban)) e.iban = "That IBAN doesn't check out.";
    if (p.bank.routingCode !== null && !/^\d{9}$/.test(p.bank.routingCode))
      e.routingCode = "The WPS routing code is 9 digits.";
    if (p.bank.accountName.trim().length < 2) e.accountName = "Enter the account holder's name.";
  }
  if (p.wpsPersonId !== null && !/^\d{14}$/.test(p.wpsPersonId))
    e.wpsPersonId = "The MOL personal number is 14 digits.";
  return e;
}

// --- periods ---------------------------------------------------------------------------------------

export interface PayPeriod {
  start: IsoDate;
  end: IsoDate;
}

/** The calendar month containing `yyyyMm` ("2026-09"). */
export function monthPeriod(yyyyMm: string): PayPeriod {
  const [y, m] = yyyyMm.split("-").map(Number) as [number, number];
  if (!y || !m || m < 1 || m > 12) throw new Error(`Bad pay month ${yyyyMm}`);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

/** Inclusive day count. */
export const daysInclusive = (p: PayPeriod) => daysFrom(p.start, p.end) + 1;

/** Days of `period` the profile is employed. */
export function employedDays(
  p: Pick<PayProfile, "startsOn" | "endsOn">,
  period: PayPeriod,
): number {
  const start = p.startsOn > period.start ? p.startsOn : period.start;
  const end = p.endsOn !== null && p.endsOn < period.end ? p.endsOn : period.end;
  return end < start ? 0 : daysFrom(start, end) + 1;
}

// --- delivered sessions -----------------------------------------------------------------------------

export interface DeliveredSession {
  eventId: Id<"event">;
  teamId: Id<"team">;
  kind: EventKind;
  on: IsoDate;
  role: CoachRole;
  evidence: "completed" | "register";
  /** Branch the session was delivered in (its cost centre); absent → the profile's branch. */
  branchScopeId?: Id<"scope">;
}

/**
 * Sessions `staffId` delivered in `period`: their team on that day (by coach assignment),
 * not cancelled, already over at `now`, and either marked completed or with a submitted /
 * confirmed register. Finished sessions with neither are returned as `unconfirmed` — they
 * aren't paid until the register is in. Private sessions are paid by commission instead.
 */
export function deliveredSessions(input: {
  staffId: string;
  period: PayPeriod;
  now: Iso;
  /** `branchScopeId` on an event is the branch it ran in (payroll cost allocation, 2.58). */
  events: readonly (ScheduledEvent & { branchScopeId?: Id<"scope"> })[];
  assignments: readonly CoachAssignment[];
  attendance: (eventId: string) => Pick<AttendanceSheet, "state"> | undefined;
}): { delivered: DeliveredSession[]; unconfirmed: DeliveredSession[] } {
  const mine = input.assignments.filter((a) => a.staffId === input.staffId);
  const delivered: DeliveredSession[] = [];
  const unconfirmed: DeliveredSession[] = [];
  for (const e of input.events) {
    if (e.status === "cancelled" || e.kind === "private_session") continue;
    const on = e.startsAt.slice(0, 10);
    if (on < input.period.start || on > input.period.end || e.endsAt > input.now) continue;
    const a = mine.find(
      (x) => x.teamId === e.teamId && x.startedOn <= on && (x.endedOn === null || x.endedOn >= on),
    );
    if (!a) continue;
    const sheet = input.attendance(e.id);
    const registered = sheet?.state === "submitted" || sheet?.state === "confirmed";
    const row = {
      eventId: e.id,
      teamId: e.teamId,
      kind: e.kind,
      on,
      role: a.role,
      evidence: registered ? ("register" as const) : ("completed" as const),
      ...(e.branchScopeId ? { branchScopeId: e.branchScopeId } : {}),
    };
    if (e.status === "completed" || registered) delivered.push(row);
    else unconfirmed.push(row);
  }
  const byDate = (x: DeliveredSession, y: DeliveredSession) => x.on.localeCompare(y.on);
  return { delivered: delivered.sort(byDate), unconfirmed: unconfirmed.sort(byDate) };
}

/** A private session sold and delivered by one coach — the commission base (net of VAT). */
export interface PrivateSessionSale {
  id: PrivateSessionSaleId;
  staffId: Id<"staff">;
  branchScopeId: Id<"scope">;
  deliveredOn: IsoDate;
  netMinor: number;
  currency: string;
  label: string;
}

// --- adjustments -------------------------------------------------------------------------------------

export type PayAdjustmentKind =
  | "bonus"
  | "overtime"
  | "allowance"
  | "deduction"
  | "advance_recovery"
  | "unpaid_leave";
export const PAY_ADJUSTMENT_KINDS: readonly PayAdjustmentKind[] = [
  "bonus",
  "overtime",
  "allowance",
  "deduction",
  "advance_recovery",
  "unpaid_leave",
];
const DEDUCTIONS: ReadonlySet<PayAdjustmentKind> = new Set([
  "deduction",
  "advance_recovery",
  "unpaid_leave",
]);
export const isDeduction = (k: PayAdjustmentKind) => DEDUCTIONS.has(k);

export interface PayAdjustment {
  id: PayAdjustmentId;
  staffId: Id<"staff">;
  kind: PayAdjustmentKind;
  label: string;
  /** Always positive; the kind decides the sign. */
  amountMinor: number;
  addedBy: Id<"user">;
  addedAt: Iso;
}

// --- payslip -----------------------------------------------------------------------------------------------

export type PayslipLineKind =
  | "salary"
  | "allowance"
  | "sessions"
  | "matches"
  | "commission"
  | PayAdjustmentKind;

export interface PayslipLine {
  kind: PayslipLineKind;
  label: string;
  quantity: number | null;
  rateMinor: number | null;
  /** Signed: earnings positive, deductions negative. */
  amountMinor: number;
  /** Source records (event ids, sale ids, adjustment ids). */
  refs: readonly string[];
  /** Branch this line was earned in; absent → the profile's branch (salary, allowances, adjustments). */
  branchScopeId?: Id<"scope">;
}

/**
 * One branch's share of a payslip. `grossMinor` is what was earned there; `amountMinor` is its
 * share of net pay (deductions spread in proportion to gross). Shares sum exactly to the slip.
 */
export interface BranchAllocation {
  branchScopeId: Id<"scope">;
  /** grossMinor / slip gross (1 when everything is in one branch). */
  ratio: number;
  grossMinor: number;
  amountMinor: number;
}

export interface Payslip {
  staffId: Id<"staff">;
  branchScopeId: Id<"scope">;
  currency: string;
  period: PayPeriod;
  lines: readonly PayslipLine[];
  grossMinor: number;
  deductionsMinor: number;
  netMinor: number;
  /** WPS "fixed income": salary + allowances. */
  fixedMinor: number;
  /** WPS "variable income": everything else earned. */
  variableMinor: number;
  employedDays: number;
  periodDays: number;
  unconfirmedSessions: number;
  warnings: readonly string[];
  /** Per-branch split of the cost; absent on runs prepared before it existed (→ 100% `branchScopeId`). */
  branchAllocations?: readonly BranchAllocation[];
}

/** One person's pay for one period, from their profile and the period's facts. */
export function calculatePayslip(input: {
  profile: PayProfile;
  period: PayPeriod;
  delivered: readonly DeliveredSession[];
  unconfirmed?: readonly DeliveredSession[];
  sales: readonly PrivateSessionSale[];
  adjustments: readonly PayAdjustment[];
}): Payslip {
  const { profile: p, period } = input;
  const lines: PayslipLine[] = [];
  const warnings: string[] = [];
  const periodDays = daysInclusive(period);
  const days = employedDays(p, period);
  const prorate = (monthly: number) =>
    days === periodDays ? monthly : mulDivRound(monthly, days, periodDays);

  if (p.salaryMonthlyMinor > 0 && days > 0)
    lines.push({
      kind: "salary",
      label: days === periodDays ? "Salary" : `Salary (${days} of ${periodDays} days)`,
      quantity: null,
      rateMinor: p.salaryMonthlyMinor,
      amountMinor: prorate(p.salaryMonthlyMinor),
      refs: [],
    });
  for (const a of p.allowances)
    if (a.monthlyMinor > 0 && days > 0)
      lines.push({
        kind: "allowance",
        label: a.label,
        quantity: null,
        rateMinor: a.monthlyMinor,
        amountMinor: prorate(a.monthlyMinor),
        refs: [],
      });

  const rate = (base: number, role: CoachRole) =>
    role === "assistant" ? bpsOf(base, p.assistantRateBps) : base;
  const sessionLine = (
    kind: "sessions" | "matches",
    base: number,
    rows: readonly DeliveredSession[],
  ) => {
    if (base <= 0 || rows.length === 0) return;
    const branches = [...new Set(rows.map((r) => r.branchScopeId ?? p.branchScopeId))];
    for (const branch of branches)
      for (const role of ["head_coach", "assistant"] as const) {
        const mine = rows.filter(
          (r) => r.role === role && (r.branchScopeId ?? p.branchScopeId) === branch,
        );
        if (!mine.length) continue;
        const r = rate(base, role);
        const noun = kind === "matches" ? "Matches" : "Sessions";
        lines.push({
          kind,
          label: role === "assistant" ? `${noun} (assistant)` : noun,
          quantity: mine.length,
          rateMinor: r,
          amountMinor: r * mine.length,
          refs: mine.map((x) => x.eventId),
          ...(branch === p.branchScopeId ? {} : { branchScopeId: branch }),
        });
      }
  };
  sessionLine(
    "sessions",
    p.perSessionMinor,
    input.delivered.filter((d) => d.kind !== "match"),
  );
  sessionLine(
    "matches",
    p.perMatchMinor ?? p.perSessionMinor,
    input.delivered.filter((d) => d.kind === "match"),
  );

  const sales = input.sales.filter(
    (s) =>
      s.staffId === p.staffId &&
      s.currency === p.currency &&
      s.deliveredOn >= period.start &&
      s.deliveredOn <= period.end,
  );
  if (p.commissionBps > 0 && sales.length)
    for (const branch of new Set(sales.map((s) => s.branchScopeId))) {
      const mine = sales.filter((s) => s.branchScopeId === branch);
      const base = mine.reduce((s, x) => s + x.netMinor, 0);
      lines.push({
        kind: "commission",
        label: `Commission ${p.commissionBps / 100}% on private sessions`,
        quantity: mine.length,
        rateMinor: null,
        amountMinor: bpsOf(base, p.commissionBps),
        refs: mine.map((s) => s.id),
        ...(branch === p.branchScopeId ? {} : { branchScopeId: branch }),
      });
    }

  for (const a of input.adjustments) {
    if (a.staffId !== p.staffId) continue;
    assertMinor(a.amountMinor, "Adjustment");
    if (a.amountMinor <= 0)
      throw new Error("Adjustments are positive amounts; the kind sets the sign");
    lines.push({
      kind: a.kind,
      label: a.label,
      quantity: null,
      rateMinor: null,
      amountMinor: isDeduction(a.kind) ? -a.amountMinor : a.amountMinor,
      refs: [a.id],
    });
  }

  const grossMinor = lines.filter((l) => l.amountMinor > 0).reduce((s, l) => s + l.amountMinor, 0);
  const deductionsMinor = -lines
    .filter((l) => l.amountMinor < 0)
    .reduce((s, l) => s + l.amountMinor, 0);
  const fixedMinor = lines
    .filter((l) => l.kind === "salary" || l.kind === "allowance")
    .reduce((s, l) => s + l.amountMinor, 0);
  const netMinor = grossMinor - deductionsMinor;
  const unconfirmedSessions = input.unconfirmed?.length ?? 0;
  if (netMinor < 0) warnings.push("Deductions exceed pay — net pay can't be negative");
  if (unconfirmedSessions > 0)
    warnings.push(
      `${unconfirmedSessions} finished session${unconfirmedSessions === 1 ? "" : "s"} without a submitted register — not paid yet`,
    );
  if (netMinor > 0 && !p.bank) warnings.push("No bank details — add them before export");
  return {
    staffId: p.staffId,
    branchScopeId: p.branchScopeId,
    currency: p.currency,
    period,
    lines,
    grossMinor,
    deductionsMinor,
    netMinor,
    fixedMinor,
    variableMinor: grossMinor - fixedMinor,
    employedDays: days,
    periodDays,
    unconfirmedSessions,
    warnings,
    branchAllocations: allocateByBranch(lines, p.branchScopeId, grossMinor, deductionsMinor),
  };
}

/** Split a slip's cost by the branch each earning line came from; deductions follow gross. */
function allocateByBranch(
  lines: readonly PayslipLine[],
  primary: Id<"scope">,
  grossMinor: number,
  deductionsMinor: number,
): BranchAllocation[] {
  const earned = new Map<Id<"scope">, number>();
  for (const l of lines)
    if (l.amountMinor > 0) {
      const b = l.branchScopeId ?? primary;
      earned.set(b, (earned.get(b) ?? 0) + l.amountMinor);
    }
  // Nothing earned, or deductions exceed pay (approval is blocked): keep it all on the profile branch.
  if (earned.size === 0 || deductionsMinor > grossMinor)
    return [
      { branchScopeId: primary, ratio: 1, grossMinor, amountMinor: grossMinor - deductionsMinor },
    ];
  const ids = [...earned.keys()];
  const gross = ids.map((b) => earned.get(b) ?? 0);
  const withheld = allocateDiscount(gross, deductionsMinor);
  return ids.map((b, i) => ({
    branchScopeId: b,
    ratio: gross[i]! / grossMinor,
    grossMinor: gross[i]!,
    amountMinor: gross[i]! - withheld[i]!,
  }));
}

// --- runs --------------------------------------------------------------------------------------------------

export type PayRunStatus = "draft" | "approved" | "exported" | "paid";

export interface PayRun {
  id: PayRunId;
  /** "PR-2026-09". */
  number: string;
  period: PayPeriod;
  currency: string;
  status: PayRunStatus;
  payslips: readonly Payslip[];
  preparedBy: Id<"user">;
  preparedAt: Iso;
  approvedBy: Id<"user"> | null;
  approvedAt: Iso | null;
  exportedBy: Id<"user"> | null;
  exportedAt: Iso | null;
  paidBy: Id<"user"> | null;
  paidAt: Iso | null;
}

export function payRunTotals(
  slips: readonly Pick<Payslip, "grossMinor" | "deductionsMinor" | "netMinor">[],
) {
  return {
    grossMinor: slips.reduce((s, x) => s + x.grossMinor, 0),
    deductionsMinor: slips.reduce((s, x) => s + x.deductionsMinor, 0),
    netMinor: slips.reduce((s, x) => s + x.netMinor, 0),
    headcount: slips.length,
  };
}

/** Why `approver` can't approve this run, or null. Four-eyes: never whoever prepared it. */
export function payRunApprovalBlocker(input: {
  run: Pick<PayRun, "status" | "preparedBy" | "payslips">;
  approverUserId: string;
  canApprove: boolean;
}): string | null {
  const { run } = input;
  if (run.status !== "draft") return "Only a draft run can be approved";
  if (!input.canApprove) return "Only an owner or admin can approve payroll";
  if (run.preparedBy === input.approverUserId)
    return "You prepared this run — someone else must approve it";
  if (run.payslips.length === 0) return "The run has no payslips";
  const negative = run.payslips.find((s) => s.netMinor < 0);
  if (negative) return "A payslip has negative net pay — fix its deductions first";
  return null;
}

// --- ledger ------------------------------------------------------------------------------------------------

export const wagesPayableAccount = (staffId: string): LedgerAccount => `wages_payable:${staffId}`;

/** Approval accrual: Dr payroll expense (gross), Cr wages payable (net) per person, Cr withholdings. */
export function payrollAccrualEntries(slips: readonly Payslip[], currency: string): LedgerEntry[] {
  const gross = slips.reduce((s, x) => s + x.grossMinor, 0);
  const withheld = slips.reduce((s, x) => s + x.deductionsMinor, 0);
  return [
    { account: "payroll_expense", amountMinor: gross, currency },
    ...slips.map((s) => ({
      account: wagesPayableAccount(s.staffId),
      amountMinor: -s.netMinor,
      currency,
    })),
    { account: "payroll_withholdings", amountMinor: -withheld, currency },
  ];
}

/** Payment: Dr wages payable per person, Cr bank. */
export function payrollPaymentEntries(slips: readonly Payslip[], currency: string): LedgerEntry[] {
  const net = slips.reduce((s, x) => s + x.netMinor, 0);
  return [
    ...slips.map((s) => ({
      account: wagesPayableAccount(s.staffId),
      amountMinor: s.netMinor,
      currency,
    })),
    { account: "bank", amountMinor: -net, currency },
  ];
}

/** A slip's branch split; a slip prepared before allocation existed is 100% its profile branch. */
export function branchAllocationsOf(s: Payslip): readonly BranchAllocation[] {
  return (
    s.branchAllocations ?? [
      {
        branchScopeId: s.branchScopeId,
        ratio: 1,
        grossMinor: s.grossMinor,
        amountMinor: s.netMinor,
      },
    ]
  );
}

/** A run's payroll cost per branch (headcount counts a person once in every branch they cost). */
export function payrollCostByBranch(
  slips: readonly Payslip[],
): { branchScopeId: string; headcount: number; grossMinor: number; netMinor: number }[] {
  return [...payslipsByBranch(slips)].map(([branchScopeId, xs]) => ({
    branchScopeId,
    headcount: xs.length,
    grossMinor: xs.reduce((n, x) => n + x.grossMinor, 0),
    netMinor: xs.reduce((n, x) => n + x.netMinor, 0),
  }));
}

/**
 * Group payslips by cost centre (one ledger transaction per branch keeps P&L per branch exact).
 * A slip split across branches (`branchAllocations`) appears once per branch, sliced to that
 * branch's gross / deductions / net — so per-branch postings sum exactly to the whole slip.
 */
export function payslipsByBranch(slips: readonly Payslip[]): Map<string, Payslip[]> {
  const out = new Map<string, Payslip[]>();
  for (const s of slips)
    for (const a of branchAllocationsOf(s)) {
      const slice: Payslip = {
        ...s,
        branchScopeId: a.branchScopeId,
        grossMinor: a.grossMinor,
        deductionsMinor: a.grossMinor - a.amountMinor,
        netMinor: a.amountMinor,
      };
      out.set(a.branchScopeId, [...(out.get(a.branchScopeId) ?? []), slice]);
    }
  return out;
}

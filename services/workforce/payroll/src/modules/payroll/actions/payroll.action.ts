import {
  bankTransferCsv,
  calculatePayslip,
  deliveredSessions,
  isValidIban,
  monthPeriod,
  normalizeIban,
  payRunApprovalBlocker,
  payRunTotals,
  payrollAccrualEntries,
  payrollPaymentEntries,
  payslipsByBranch,
  validatePayProfile,
  wpsSif,
  PAY_ADJUSTMENT_KINDS,
  parseIsoDate,
  type PayAdjustmentKind,
  type PayProfile as DomainProfile,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError, api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { finance, scheduling, tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { guard, coded, withCode } from "#lib/errors";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import {
  PayProfileRow,
  PayRunRow,
  type PayProfile,
  type PayRun,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { requireCarve } from "../functions/copy.function";
import { gate } from "../functions/gate.function";
import {
  loadDirectory,
  loadPayrollSettings,
  money,
  payable,
  profilesByStaff,
  profileView,
  runSummary,
  runUserIds,
  runView,
  slipView,
  wpsFileOf,
  wpsIssues,
  type Directory,
  type PayrollSettings,
} from "../services/present.service";
import type {
  PayProfileViewWire,
  PayRunSummaryWire,
  PayRunViewWire,
  PayrollExportFileWire,
  PayslipViewWire,
  StaffPayWire,
} from "../functions/wire.function";
import { writeOp, type Caller } from "./op.action";

/*
 * payroll endpoints (ACA-2800): pay profiles, the payroll preview, pay runs, the bank CSV / WPS
 * exports and a member's pay for the staff file, carved out of services/pay/finance. INTERNAL only
 * (`/internal/payroll/*`): the public `/finance/pay-profiles`, `/finance/payroll/preview` and
 * `/finance/pay-runs*` paths stay on finance, which forwards here for one release while
 * `carve.payroll.enabled` is on, each use logged as deprecated. The code is moved unchanged from
 * finance's api.action.ts; the tenant and the caller come from AuthData (forwarded by finance),
 * never from a request field, and every permission is checked here again.
 *
 * Bank details are PII: every read masks them; only `buildPayRunExport` carries them, in memory,
 * to finance's export worker, which stores the file in platform/files for the exporting member
 * alone. The pay-run audit records who, format and headcount, never a value. Money is integer
 * minor units throughout.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const me = (): Caller => tenantCaller();
const read = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);
const readScoped = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withScope(await getOrm(), a, (em) => fn(em));

const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "unknown";
const within = (a: Caller, path: string) =>
  a.grantedPaths.some((g) => path === g || path.startsWith(`${g}.`));

// --- pay profiles ------------------------------------------------------------------------------------

const domainProfile = (p: PayProfile): DomainProfile => ({
  id: p.id as never,
  staffId: p.staffId as never,
  branchScopeId: p.scopeId as never,
  currency: p.currency,
  startsOn: p.startsOn,
  endsOn: p.endsOn ?? null,
  salaryMonthlyMinor: p.salaryMonthlyMinor,
  allowances: p.allowances,
  perSessionMinor: p.perSessionMinor,
  perMatchMinor: p.perMatchMinor ?? null,
  assistantRateBps: p.assistantRateBps,
  commissionBps: p.commissionBps,
  bank: p.bank ?? null,
  wpsPersonId: p.wpsPersonId ?? null,
  active: p.active,
});

/** `GET /internal/payroll/pay-profiles` (public: `GET /finance/pay-profiles`) — masked bank details. */
export const payProfiles = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/payroll/pay-profiles",
    sensitive: true,
  },
  async (): Promise<{ profiles: PayProfileViewWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
      await requireCarve(a);
      const rows = await readScoped(a, (em) =>
        em.find(PayProfileRow, {}, { orderBy: { displayName: "asc" } }),
      );
      const d = await loadDirectory();
      return { profiles: rows.map((p) => profileView(p, d)) };
    }),
);

interface SavePayProfileRequest extends Idem {
  id?: string;
  staffId: string;
  branchScopeId: string;
  startsOn: string;
  endsOn: string | null;
  salaryMonthlyMinor: number;
  allowances: { label: string; monthlyMinor: number }[];
  perSessionMinor: number;
  perMatchMinor: number | null;
  assistantRateBps: number;
  commissionBps: number;
  /**
   * Omit to keep what's stored (the client never has the full IBAN to send back), null to clear,
   * or new values to replace (an empty `iban` keeps the stored one).
   */
  bank?: { bankName: string; accountName: string; iban: string; routingCode: string | null } | null;
  /** Same rule as `bank`. */
  wpsPersonId?: string | null;
  active?: boolean;
  /** Defaults to the staff directory's name. */
  displayName?: string;
  /** Defaults to the staff directory's user. */
  userId?: string | null;
  /** Defaults to the stored one, then the academy's reporting currency. */
  currency?: string;
}

/** `POST /internal/payroll/pay-profiles` (public: `POST /finance/pay-profiles`) — create / update (payroll.manage). Bank fields are PII: the audit keeps the masked view. */
export const savePayProfile = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/payroll/pay-profiles",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: SavePayProfileRequest): Promise<PayProfileViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      fromPublicId("staff", req.staffId);
      fromPublicId("scope", req.branchScopeId);
      parseIsoDate(req.startsOn, "startsOn");
      if (req.endsOn) parseIsoDate(req.endsOn, "endsOn");
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      requirePermission(a, "payroll.manage", scope.path);
      await requireCarve(a);
      const d = await loadDirectory();
      const staff = d.staffEntry(req.staffId);
      if (!staff && !req.displayName?.trim())
        throw coded.invalidArgument("finance_unknown_staff_member", "Unknown staff member");
      const id = await writeOp(
        a,
        { op: "savePayProfile", key: req.idempotencyKey, request: req },
        async (tx) => {
          const p0 = req.id
            ? await tx.em.findOne(
                PayProfileRow,
                { id: req.id as never },
                { filters: { scope: false } },
              )
            : await tx.em.findOne(
                PayProfileRow,
                { staffId: req.staffId as never },
                { filters: { scope: false } },
              );
          if (req.id && (!p0 || !within(a, p0.scopePath)))
            throw coded.notFound("finance_pay_profile_not_found", "pay profile not found");
          if (p0 && !within(a, p0.scopePath))
            throw coded.notFound("finance_pay_profile_not_found", "pay profile not found");
          const bank =
            req.bank === undefined
              ? (p0?.bank ?? null)
              : req.bank === null
                ? null
                : {
                    bankName: req.bank.bankName.trim(),
                    accountName: req.bank.accountName.trim(),
                    iban: normalizeIban(req.bank.iban) || p0?.bank?.iban || "",
                    routingCode: req.bank.routingCode?.trim() || null,
                  };
          const wpsPersonId =
            req.wpsPersonId === undefined
              ? (p0?.wpsPersonId ?? null)
              : req.wpsPersonId?.trim() || null;
          const currency = req.currency ?? p0?.currency ?? d.currency;
          const allowances = req.allowances.filter((x) => x.label.trim() && x.monthlyMinor > 0);
          const errors = validatePayProfile({
            staffId: req.staffId as never,
            branchScopeId: scope.id as never,
            currency,
            startsOn: req.startsOn,
            endsOn: req.endsOn,
            salaryMonthlyMinor: req.salaryMonthlyMinor,
            allowances,
            perSessionMinor: req.perSessionMinor,
            perMatchMinor: req.perMatchMinor,
            assistantRateBps: req.assistantRateBps,
            commissionBps: req.commissionBps,
            bank,
            wpsPersonId,
          });
          const first = Object.values(errors)[0];
          if (first) throw coded.invalidArgument("finance_api_invalid_input", first);
          if (bank && !isValidIban(bank.iban))
            throw coded.invalidArgument(
              "finance_that_iban_does_not_check_out",
              "That IBAN doesn't check out.",
            );
          const fields = {
            scopeId: scope.id as never,
            scopePath: scope.path,
            staffId: req.staffId as never,
            userId: (staff?.userId ?? req.userId ?? p0?.userId ?? null) as never,
            displayName: (req.displayName?.trim() || staff?.name || p0?.displayName) ?? "",
            currency,
            startsOn: req.startsOn,
            endsOn: req.endsOn,
            salaryMonthlyMinor: req.salaryMonthlyMinor,
            allowances,
            perSessionMinor: req.perSessionMinor,
            perMatchMinor: req.perMatchMinor,
            assistantRateBps: req.assistantRateBps,
            commissionBps: req.commissionBps,
            bank,
            wpsPersonId,
            active: req.active ?? p0?.active ?? true,
            updatedAt: tx.now,
          };
          const before = p0 ? profileView(p0, d) : null;
          let p = p0;
          if (p) Object.assign(p, fields);
          else
            p = tx.em.create(PayProfileRow, {
              id: newPublicId("payProfile"),
              tenantId: a.tenantID as never,
              ...fields,
            });
          const after = profileView(p, d);
          await tx.audit({
            action: "pay_profile.saved",
            scopePath: p.scopePath,
            target: { type: "pay_profile", id: p.id, label: p.displayName },
            changes: [
              {
                field: "salaryMonthlyMinor",
                before: before?.salaryMonthly.amountMinor,
                after: after.salaryMonthly.amountMinor,
                class: "internal",
              },
              {
                field: "bank",
                before: before?.bank?.ibanMasked ?? null,
                after: after.bank?.ibanMasked ?? null,
                class: "pii",
              },
              {
                field: "wpsPersonId",
                before: before?.wpsPersonIdMasked ?? null,
                after: after.wpsPersonIdMasked,
                class: "pii",
              },
            ],
          });
          return p.id as string;
        },
      );
      const p = await read(a, (em) =>
        em.findOne(PayProfileRow, { id: id as never }, { filters: { scope: false } }),
      );
      if (!p) throw coded.notFound("finance_pay_profile_not_found", "pay profile not found");
      return profileView(p, d);
    }),
);

// --- pay runs ------------------------------------------------------------------------------------------

/**
 * Delivered sessions from scheduling (sessions in the period listing the coach, not cancelled,
 * over) with this service's register read model as evidence (attendance-submitted).
 */
async function sessionsFor(em: EntityManager, from: string, to: string, now: Date) {
  // Never pay a period as if it had no sessions: a read that fails or is refused stops payroll.
  let sessions: Awaited<ReturnType<typeof scheduling.sessionsBetween>>["sessions"];
  try {
    sessions = (
      await scheduling.sessionsBetween({ from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` })
    ).sessions;
  } catch (e) {
    if ((e as { code?: string }).code === "resource_exhausted")
      throw coded.resourceExhausted(
        "finance_too_many_sessions_in_month",
        "This month has more sessions than payroll can read at once (over 5,000). Contact support to run this month's pay.",
      );
    warn("payroll: the schedule could not be read", { error: String(e) });
    throw withCode(
      APIError.unavailable(
        "The schedule couldn't be read, so session pay can't be worked out. Try again.",
      ),
      "finance_schedule_unavailable",
    );
  }
  // The attendance read model stays in finance (it subscribes to the registers); read as the caller.
  const regs = (await finance.payrollRegisters()).registers;
  const state = new Map(regs.map((r) => [r.eventId, r.state]));
  // shortcut: a session's branch = the deepest pay-profile branch whose path contains it; a branch
  // with no pay profile falls back to the coach's own branch. Upgrade: resolve via tenancy scopes.
  const branches = [...(await branchPaths(em))].sort((x, y) => y[1].length - x[1].length);
  const branchOf = (path: string) =>
    branches.find(([, p]) => path === p || path.startsWith(`${p}.`))?.[0];
  return (staffId: string, period: { start: string; end: string }) => {
    const mine = sessions.filter((s) => s.coachStaffIds.includes(staffId));
    return deliveredSessions({
      staffId,
      period,
      now: now.toISOString(),
      events: mine.map((s) => ({
        ...s.event,
        teamId: s.team.id,
        branchScopeId: branchOf(s.scopePath),
      })) as never,
      assignments: mine.map((s) => ({
        staffId: staffId as never,
        teamId: s.team.id as never,
        role: s.coachStaffIds[0] === staffId ? ("head_coach" as const) : ("assistant" as const),
        startedOn: period.start,
        endedOn: null,
      })),
      attendance: (eventId) => {
        const st = state.get(fromPublicId("event", eventId));
        return st ? ({ state: st } as never) : undefined;
      },
    });
  };
}

/** Payslips for every active profile employed in the period (people with nothing to pay drop out). */
async function slipsFor(
  em: EntityManager,
  currency: string,
  period: { start: string; end: string },
  adjustments: PayRun["adjustments"],
  sessions: Awaited<ReturnType<typeof sessionsFor>>,
) {
  const profiles = await em.find(
    PayProfileRow,
    { active: true, currency },
    { filters: { scope: false } },
  );
  return profiles
    .filter((p) => p.startsOn <= period.end && (!p.endsOn || p.endsOn >= period.start))
    .map((p) => {
      const d = sessions(p.staffId, period);
      return calculatePayslip({
        profile: domainProfile(p),
        period,
        delivered: d.delivered,
        unconfirmed: d.unconfirmed,
        sales: [],
        adjustments,
      });
    })
    .filter((s) => s.grossMinor > 0 || s.deductionsMinor > 0);
}

function monthOk(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw coded.invalidArgument("finance_pick_pay_month_yyyy_mm", "Pick a pay month (YYYY-MM)");
  if (month > new Date().toISOString().slice(0, 7))
    throw coded.invalidArgument(
      "finance_that_pay_month_has_not_started_yet",
      "That pay month hasn't started yet",
    );
  return monthPeriod(month);
}

async function presentRun(a: Caller, id: string): Promise<PayRunViewWire> {
  const r = await read(a, (em) => em.findOne(PayRunRow, { id: id as never }));
  if (!r) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
  const d = await loadDirectory(runUserIds(r));
  return read(a, async (em) =>
    runView(a, r, d, await loadPayrollSettings(), await profilesByStaff(em)),
  );
}

/** `GET /internal/payroll/preview?month=` (public: `/finance/payroll/preview`) — what a run for the month would pay today; nothing is saved. */
export const payrollPreview = api(
  { expose: false, auth: true, method: "GET", path: "/internal/payroll/preview", sensitive: true },
  async (req: { month: Query<"month"> }): Promise<{ payslips: PayslipViewWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
      await requireCarve(a);
      const period = monthOk(req.month);
      const d = await loadDirectory();
      return read(a, async (em) => {
        const sessions = await sessionsFor(em, period.start, period.end, new Date());
        const slips = await slipsFor(em, d.currency, period, [], sessions);
        const profiles = await profilesByStaff(em);
        return { payslips: slips.map((s) => slipView(s, d, profiles, [])) };
      });
    }),
);

/** `GET /internal/payroll/pay-runs` */
export const payRuns = api(
  { expose: false, auth: true, method: "GET", path: "/internal/payroll/pay-runs" },
  async (): Promise<{ runs: PayRunSummaryWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
      await requireCarve(a);
      const rows = await read(a, (em) =>
        em.find(PayRunRow, {}, { orderBy: { periodStart: "desc" } }),
      );
      const d = await loadDirectory(rows.flatMap(runUserIds));
      return { runs: rows.map((r) => runSummary(r, d)) };
    }),
);

/** `GET /internal/payroll/pay-runs/:id` */
export const payRun = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/payroll/pay-runs/:id",
    sensitive: true,
  },
  async ({ id }: { id: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
      await requireCarve(a);
      fromPublicId("payRun", id);
      return presentRun(a, id);
    }),
);

/** `POST /internal/payroll/pay-runs` — prepare (or recalculate) a month's draft run (payroll.prepare). */
export const preparePayRun = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/payroll/pay-runs",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: Idem & { month: string; currency?: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.prepare", null);
      await requireCarve(a);
      const period = monthOk(req.month);
      const d = await loadDirectory();
      const currency = req.currency ?? d.currency;
      const sessions = await read(a, (em) => sessionsFor(em, period.start, period.end, new Date()));
      const id = await writeOp(
        a,
        { op: "preparePayRun", key: req.idempotencyKey, request: req },
        async (tx) => {
          const existing = await tx.em.findOne(PayRunRow, { periodStart: period.start, currency });
          if (existing && existing.status !== "draft")
            throw coded.failedPrecondition(
              "finance_api_not_allowed_now",
              `${existing.number} is already ${existing.status}`,
            );
          const slips = await slipsFor(
            tx.em,
            currency,
            period,
            existing?.adjustments ?? [],
            sessions,
          );
          const r =
            existing ??
            tx.em.create(PayRunRow, {
              id: newPublicId("payRun"),
              tenantId: a.tenantID as never,
              number: `PR-${req.month}${currency === d.currency ? "" : `-${currency}`}`,
              periodStart: period.start,
              periodEnd: period.end,
              currency,
              status: "draft",
              payslips: [],
              adjustments: [],
              preparedBy: a.userID as never,
              preparedAt: tx.now,
              approvedBy: null,
              approvedAt: null,
              exportedBy: null,
              exportedAt: null,
              paidBy: null,
              paidAt: null,
            });
          r.payslips = slips as never;
          r.preparedBy = a.userID as never;
          r.preparedAt = tx.now;
          const t = payRunTotals(slips);
          await tx.audit({
            action: "pay_run.prepared",
            scopePath: rootOf(a),
            target: { type: "pay_run", id: r.id, label: r.number },
            changes: [
              { field: "headcount", after: t.headcount, class: "public" },
              { field: "netMinor", after: t.netMinor, class: "internal" },
            ],
          });
          if (!existing)
            await announce(
              recordChanged.publish(recordChange(a.tenantID, rootOf(a), "pay_run", r.id, "create")),
            );
          return r.id as string;
        },
      );
      return presentRun(a, id);
    }),
);

/** `POST /internal/payroll/pay-runs/:id/adjustments` — add (or `remove`) a bonus / deduction while draft; payslips recalculate. */
export const adjustPayRun = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/payroll/pay-runs/:id/adjustments",
    sensitive: true,
    tags: ["financial"],
  },
  async (
    req: Idem & {
      id: string;
      add?: { staffId: string; kind: string; label: string; amountMinor: number };
      remove?: string;
    },
  ): Promise<PayRunViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.prepare", null);
      await requireCarve(a);
      fromPublicId("payRun", req.id);
      if (!req.add === !req.remove)
        throw coded.invalidArgument(
          "finance_add_one_adjustment_or_remove_one",
          "Add one adjustment or remove one",
        );
      if (req.add) {
        if (!PAY_ADJUSTMENT_KINDS.includes(req.add.kind as PayAdjustmentKind))
          throw coded.invalidArgument("finance_unknown_adjustment_kind", "Unknown adjustment kind");
        if (!Number.isSafeInteger(req.add.amountMinor) || req.add.amountMinor <= 0)
          throw coded.invalidArgument(
            "finance_enter_positive_amount_kind_sets",
            "Enter a positive amount (the kind sets the sign)",
          );
        if (req.add.label.trim().length < 3)
          throw coded.invalidArgument("finance_describe_adjustment", "Describe the adjustment");
      }
      const r0 = await read(a, (em) => em.findOne(PayRunRow, { id: req.id as never }));
      if (!r0) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
      const sessions = await read(a, (em) =>
        sessionsFor(em, r0.periodStart, r0.periodEnd, new Date()),
      );
      await writeOp(
        a,
        { op: "adjustPayRun", key: req.idempotencyKey, request: req },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
          if (r.status !== "draft")
            throw coded.failedPrecondition(
              "finance_only_draft_run_can_be_adjusted",
              "Only a draft run can be adjusted",
            );
          let adj = [...r.adjustments];
          if (req.add) {
            if (!r.payslips.some((s) => s.staffId === req.add!.staffId))
              throw coded.invalidArgument(
                "finance_that_person_is_not_on_this_run",
                "That person isn't on this run",
              );
            adj.push({
              id: `pad_${newPublicId("event").slice(4)}` as never,
              staffId: req.add.staffId as never,
              kind: req.add.kind as PayAdjustmentKind,
              label: req.add.label.trim(),
              amountMinor: req.add.amountMinor,
              addedBy: a.userID as never,
              addedAt: tx.now.toISOString(),
            });
          }
          if (req.remove) {
            if (!adj.some((x) => x.id === req.remove))
              throw coded.notFound("finance_adjustment_not_found", "adjustment not found");
            adj = adj.filter((x) => x.id !== req.remove);
          }
          r.adjustments = adj;
          r.payslips = (await slipsFor(
            tx.em,
            r.currency,
            { start: r.periodStart, end: r.periodEnd },
            adj,
            sessions,
          )) as never;
          await tx.audit({
            action: "pay_run.prepared",
            scopePath: rootOf(a),
            target: { type: "pay_run", id: r.id, label: r.number },
            changes: req.add
              ? [
                  { field: "adjustment.kind", after: req.add.kind, class: "public" },
                  {
                    field: "adjustment.amountMinor",
                    after: req.add.amountMinor,
                    class: "internal",
                  },
                ]
              : [{ field: "adjustment.removed", after: req.remove, class: "public" }],
            reason: req.add?.label.trim() ?? null,
          });
          await announce(
            recordChanged.publish(recordChange(a.tenantID, rootOf(a), "pay_run", r.id, "update")),
          );
          return null;
        },
      );
      return presentRun(a, req.id);
    }),
);

/**
 * `PUT /internal/payroll/pay-runs/:id/approve` — four eyes (never the preparer; payroll.approve = owner /
 * admin). Accrues one ledger transaction per branch: Dr payroll_expense, Cr wages_payable:<stf>,
 * Cr payroll_withholdings.
 */
export const approvePayRun = api(
  {
    expose: false,
    auth: true,
    method: "PUT",
    path: "/internal/payroll/pay-runs/:id/approve",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: Idem & { id: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.approve", null);
      await requireCarve(a);
      fromPublicId("payRun", req.id);
      await writeOp(
        a,
        { op: "approvePayRun", key: req.idempotencyKey, request: req },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
          const blocker = payRunApprovalBlocker({
            run: {
              status: r.status as "draft",
              preparedBy: r.preparedBy as never,
              payslips: r.payslips,
            },
            approverUserId: a.userID,
            canApprove: true,
          });
          if (blocker) throw coded.failedPrecondition("finance_api_not_allowed_now", blocker);
          r.status = "approved";
          r.approvedBy = a.userID as never;
          r.approvedAt = tx.now;
          const paths = await branchPaths(tx.em);
          for (const [branch, slips] of payslipsByBranch(r.payslips)) {
            const entries = payrollAccrualEntries(slips, r.currency).filter(
              (x) => x.amountMinor !== 0,
            );
            if (entries.length < 2) continue;
            await tx.post({
              key: `payroll_accrued:${r.id}:${branch}`,
              kind: "payroll_accrued",
              memo: `${r.number} accrual`,
              entries,
              payRunId: r.id,
              costCentre: paths.get(branch) ?? null,
            });
          }
          await tx.audit({
            action: "pay_run.approved",
            scopePath: rootOf(a),
            target: { type: "pay_run", id: r.id, label: r.number },
            changes: [{ field: "status", before: "draft", after: "approved", class: "public" }],
          });
          await announce(
            recordChanged.publish(recordChange(a.tenantID, rootOf(a), "pay_run", r.id, "update")),
          );
          return null;
        },
      );
      return presentRun(a, req.id);
    }),
);

async function branchPaths(em: EntityManager) {
  return new Map(
    (await em.find(PayProfileRow, {}, { filters: { scope: false } })).map((p) => [
      p.scopeId as string,
      p.scopePath,
    ]),
  );
}

/** Build the bank CSV / WPS SIF for a run (full bank values, in memory only). */
function buildExport(
  r: PayRun,
  format: "bank_csv" | "wps_sif",
  s: PayrollSettings,
  profiles: Map<string, PayProfile>,
  d: Directory,
): PayrollExportFileWire {
  const name = (staffId: string) => profiles.get(staffId)?.displayName || staffId;
  if (format === "wps_sif") {
    const problems = wpsIssues(r, s, profiles, d);
    if (problems.length)
      throw coded.failedPrecondition(
        "finance_wps_file_not_ready",
        `WPS file not ready: ${problems.join("; ")}`,
      );
    return {
      filename: `${s.wpsEmployerId}${r.periodStart.slice(0, 7).replace("-", "")}.SIF`,
      contentType: "text/plain",
      content: wpsSif(wpsFileOf(r, s, profiles, new Date())),
    };
  }
  const slips = payable(r);
  const missing = slips.filter((x) => !profiles.get(x.staffId)?.bank).map((x) => name(x.staffId));
  if (missing.length)
    throw coded.failedPrecondition(
      "finance_add_bank_details",
      `Add bank details for ${missing.join(", ")}`,
    );
  return {
    filename: `payroll-${r.number}.csv`,
    contentType: "text/csv",
    content: bankTransferCsv(
      slips.map((x) => {
        const b = profiles.get(x.staffId)!.bank!;
        return {
          name: b.accountName,
          iban: b.iban,
          bankName: b.bankName,
          amountMinor: x.netMinor,
          currency: r.currency,
          reference: `${r.number} ${name(x.staffId)}`,
        };
      }),
    ),
  };
}

const exportReady = (status: string) => status === "approved" || status === "exported";

const notReady = () =>
  coded.failedPrecondition(
    "finance_approve_run_before_exporting_it",
    "Approve the run before exporting it",
  );

/**
 * `GET /internal/payroll/pay-runs/:id/export-state` — the run's number and status for finance's
 * export request (the queued job stays in finance's worker). Refuses unless the run is approved or
 * exported. Needs payroll.export; carries no bank value.
 */
export const payRunExportState = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/payroll/pay-runs/:id/export-state",
  },
  async ({ id }: { id: string }): Promise<{ number: string; status: string }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.export", null);
      await requireCarve(a);
      fromPublicId("payRun", id);
      const run = await read(a, (em) => em.findOne(PayRunRow, { id: id as never }));
      if (!run) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
      if (!exportReady(run.status)) throw notReady();
      return { number: run.number, status: run.status };
    }),
);

/**
 * `POST /internal/payroll/pay-runs/:id/export-file` — build the bank CSV or the UAE WPS SIF for a
 * run (the full IBANs / MOL ids, in memory only). The one place full bank values leave this
 * service: finance's export worker calls it as the member who asked (payroll.export, checked
 * again here), stores the file in platform/files for that member alone and then calls
 * `recordPayRunExport`. The file is never stored here, never in the idempotency table, never
 * logged.
 */
export const buildPayRunExport = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/payroll/pay-runs/:id/export-file",
    sensitive: true,
  },
  async (req: {
    id: string;
    format: "bank_csv" | "wps_sif";
  }): Promise<{ file: PayrollExportFileWire; people: number }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      // Checked again: the member's role or the run may have changed since the request.
      requirePermission(a, "payroll.export", null);
      await requireCarve(a);
      fromPublicId("payRun", req.id);
      if (req.format !== "bank_csv" && req.format !== "wps_sif")
        throw coded.invalidArgument(
          "finance_format_is_bank_csv_or_wps_sif",
          "format is bank_csv or wps_sif",
        );
      const d = await loadDirectory();
      const settings = await loadPayrollSettings();
      return read(a, async (em) => {
        const r = await em.findOne(PayRunRow, { id: req.id as never });
        if (!r) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
        if (!exportReady(r.status)) throw notReady();
        const file = buildExport(r, req.format, settings, await profilesByStaff(em), d);
        return { file, people: payable(r).length };
      });
    }),
);

/**
 * `POST /internal/payroll/pay-runs/:id/exported` — record a finished export: an approved run
 * moves to exported, and the audit records who, format, file name and headcount — never a value.
 * Idempotent on the export's own key (finance's job input), so a resumed worker records it once.
 */
export const recordPayRunExport = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/payroll/pay-runs/:id/exported",
  },
  async (
    req: Idem & { id: string; format: "bank_csv" | "wps_sif"; filename: string; people: number },
  ): Promise<void> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.export", null);
      await requireCarve(a);
      fromPublicId("payRun", req.id);
      await writeOp(
        a,
        {
          op: "exportPayRun",
          key: req.idempotencyKey,
          request: { id: req.id, format: req.format },
        },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r || !exportReady(r.status)) throw notReady();
          if (r.status === "approved") {
            r.status = "exported";
            r.exportedBy = a.userID as never;
            r.exportedAt = tx.now;
          }
          // Who exported which run in which format, for how many people — never the values.
          await tx.audit({
            action: "pay_run.exported",
            scopePath: rootOf(a),
            target: { type: "pay_run", id: r.id, label: r.number },
            changes: [
              { field: "format", after: req.format, class: "public" },
              { field: "filename", after: req.filename, class: "public" },
              { field: "headcount", after: req.people, class: "public" },
            ],
          });
          if (r.status === "exported")
            await announce(
              recordChanged.publish(recordChange(a.tenantID, rootOf(a), "pay_run", r.id, "update")),
            );
          return null;
        },
      );
    }),
);

/** `PUT /internal/payroll/pay-runs/:id/paid` — after the bank confirms: Dr wages_payable, Cr bank (per branch). */
export const markPayRunPaid = api(
  {
    expose: false,
    auth: true,
    method: "PUT",
    path: "/internal/payroll/pay-runs/:id/paid",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: Idem & { id: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.export", null);
      await requireCarve(a);
      fromPublicId("payRun", req.id);
      await writeOp(
        a,
        { op: "markPayRunPaid", key: req.idempotencyKey, request: req },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
          if (r.status !== "exported")
            throw coded.failedPrecondition(
              "finance_export_bank_file_first_then_mark",
              "Export the bank file first, then mark it paid once the bank confirms",
            );
          r.status = "paid";
          r.paidBy = a.userID as never;
          r.paidAt = tx.now;
          const paths = await branchPaths(tx.em);
          for (const [branch, slips] of payslipsByBranch(payable(r))) {
            const entries = payrollPaymentEntries(slips, r.currency).filter(
              (x) => x.amountMinor !== 0,
            );
            if (entries.length < 2) continue;
            await tx.post({
              key: `payroll_paid:${r.id}:${branch}`,
              kind: "payroll_paid",
              memo: `${r.number} paid`,
              entries,
              payRunId: r.id,
              costCentre: paths.get(branch) ?? null,
            });
          }
          await tx.audit({
            action: "pay_run.paid",
            scopePath: rootOf(a),
            target: { type: "pay_run", id: r.id, label: r.number },
            changes: [{ field: "status", before: "exported", after: "paid", class: "public" }],
          });
          await announce(
            recordChanged.publish(recordChange(a.tenantID, rootOf(a), "pay_run", r.id, "update")),
          );
          return null;
        },
      );
      return presentRun(a, req.id);
    }),
);

/**
 * `GET /internal/payroll/staff/:staffId/pay` — what finance's staff file shows of a member's pay
 * once the carve is on: the profile's name, user and currency (so finance can tell the member is
 * paid here), and — only for a caller with payroll.view — the masked compensation and the member's
 * payslips from every run. No bank value, no WPS id, only the masked views.
 */
export const staffPay = api(
  {
    expose: false,
    auth: true,
    method: "GET",
    path: "/internal/payroll/staff/:staffId/pay",
    sensitive: true,
  },
  async ({ staffId }: { staffId: string }): Promise<StaffPayWire> =>
    guard(async () => {
      const a = me();
      fromPublicId("staff", staffId);
      await requireCarve(a);
      const viewPay = can(a, "payroll.view", null);
      const d = await loadDirectory();
      return read(a, async (em) => {
        const p = await em.findOne(
          PayProfileRow,
          { staffId: staffId as never },
          { filters: { scope: false } },
        );
        const runs = viewPay
          ? await em.find(PayRunRow, {}, { orderBy: { periodStart: "desc" } })
          : [];
        return {
          profile: p
            ? {
                userId: (p.userId as string | null) ?? null,
                displayName: p.displayName,
                currency: p.currency,
              }
            : null,
          compensation: viewPay && p ? profileView(p, d) : null,
          payslips: runs.flatMap((r) =>
            r.payslips
              .filter((s) => s.staffId === staffId)
              .map((s) => ({
                runId: r.id as string,
                number: r.number,
                period: { start: r.periodStart, end: r.periodEnd },
                status: r.status,
                gross: money(s.grossMinor, s.currency),
                deductions: money(s.deductionsMinor, s.currency),
                net: money(s.netMinor, s.currency),
              })),
          ),
        };
      });
    }),
);

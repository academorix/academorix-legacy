import {
  DEFAULT_EXPENSE_POLICY,
  expenseDecisionBlocker,
  maskIban,
  maskTail,
  nextOccurrence,
  payModels,
  payRunApprovalBlocker,
  payRunTotals,
  vatReclaim,
  wpsProblems,
  type BankDetails,
  type Payslip,
  type RecurrenceCadence,
  type WpsFile,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { identity, settings, tenancy } from "~encore/clients";

import { can } from "../../lib/authz";
import { createModuleSettings, tenantUuidOf } from "../../lib/module-settings";
import {
  CategoryRow,
  PayProfileRow,
  VendorRow,
  type Category,
  type Expense,
  type PayProfile,
  type PayRun,
  type Recurring,
  type Vendor,
} from "./entities";
import type { Caller } from "./op";
import { getOrm } from "./orm";
import type {
  ExpenseViewWire,
  FinanceRefWire,
  MaskedBankWire,
  MoneyWire,
  PayAdjustmentViewWire,
  PayeeWire,
  PayProfileViewWire,
  PayRunSummaryWire,
  PayRunViewWire,
  PayslipViewWire,
  RecurringExpenseViewWire,
  StaffRefWire,
  VendorViewWire,
} from "./wire";

/*
 * Presentation: finance stores ids; the contract views carry names. Names come from other
 * services per request, read-only and in the caller's tenant — branches and the reporting
 * currency from tenancy's context, staff from tenancy's staff directory, user names from
 * identity's academy contacts. Load the directory OUTSIDE a writeOp transaction. A failed
 * lookup degrades to ids / "Unknown" — a finance read never fails because a name did.
 */

export interface FinanceSettings {
  approvalThresholdMinor: number;
  receiptRequiredOverMinor: number;
  wpsEmployerId: string | null;
  wpsEmployerRoutingCode: string | null;
}

/** The stored shape: an unset employer id is the empty string (a Setting Value is never null). */
type Stored = {
  approvalThresholdMinor: number;
  receiptRequiredOverMinor: number;
  wpsEmployerId: string;
  wpsEmployerRoutingCode: string;
};

const FIELDS = [
  "approvalThresholdMinor",
  "receiptRequiredOverMinor",
  "wpsEmployerId",
  "wpsEmployerRoutingCode",
] as const satisfies readonly (keyof Stored)[];

const toStored = (s: FinanceSettings): Stored => ({
  ...s,
  wpsEmployerId: s.wpsEmployerId ?? "",
  wpsEmployerRoutingCode: s.wpsEmployerRoutingCode ?? "",
});
const fromStored = (s: Stored): FinanceSettings => ({
  ...s,
  wpsEmployerId: s.wpsEmployerId || null,
  wpsEmployerRoutingCode: s.wpsEmployerRoutingCode || null,
});

/*
 * Finance's academy settings are the `finance.*` keys of the Settings Service (spec 049, task
 * 9; ./settings-definitions.ts). The academy's former `finance_settings` row is copied there on
 * its first read and deleted (lib/module-settings.ts).
 */
export const settingsStore = createModuleSettings<Stored>({
  module: "finance",
  fields: FIELDS,
  defaults: () =>
    toStored({
      approvalThresholdMinor: DEFAULT_EXPENSE_POLICY.approvalThresholdMinor,
      receiptRequiredOverMinor: DEFAULT_EXPENSE_POLICY.receiptRequiredOverMinor,
      wpsEmployerId: null,
      wpsEmployerRoutingCode: null,
    }),
  port: {
    // Encore wants the client called here, not passed around.
    tenantValuesInternal: (r) => settings.tenantValuesInternal(r),
    importLegacyOverrides: (r) => settings.importLegacyOverrides(r),
  },
  systemActor: "system:finance-move",
  // Read on most requests; this service's own writes and `settings-changed` (settings-cache.ts) drop it.
  cache: { ttlMs: 15_000 },
  legacy: {
    async peek(em) {
      const [row] = await em.execute<{ settings: Partial<FinanceSettings> }[]>(
        `SELECT settings FROM finance_settings WHERE tenant_id = ?::uuid`,
        [tenantUuidOf(em)],
      );
      if (!row) return null;
      const v = row.settings;
      return {
        values: {
          ...(v.approvalThresholdMinor !== undefined
            ? { approvalThresholdMinor: v.approvalThresholdMinor }
            : {}),
          ...(v.receiptRequiredOverMinor !== undefined
            ? { receiptRequiredOverMinor: v.receiptRequiredOverMinor }
            : {}),
          ...(v.wpsEmployerId !== undefined ? { wpsEmployerId: v.wpsEmployerId ?? "" } : {}),
          ...(v.wpsEmployerRoutingCode !== undefined
            ? { wpsEmployerRoutingCode: v.wpsEmployerRoutingCode ?? "" }
            : {}),
        },
        updatedBy: null,
      };
    },
    async drop(tenantId) {
      await withTenant(await getOrm(), { tenantID: tenantId }, (own) =>
        own.execute(`DELETE FROM finance_settings WHERE tenant_id = ?::uuid`, [tenantUuidOf(own)]),
      );
    },
  },
});

export async function loadSettings(em: EntityManager): Promise<FinanceSettings> {
  return fromStored((await settingsStore.read(em)).values);
}

/** Save `next` as `by` (`usr_…`): only the fields that differ from `before` are written. */
export async function saveSettings(
  em: EntityManager,
  before: FinanceSettings,
  next: FinanceSettings,
  by: string,
): Promise<void> {
  await settingsStore.write(
    em,
    { values: toStored(before), version: 0, updatedBy: null, updatedAt: null },
    toStored(next),
    by,
  );
}

export const UNKNOWN = "Unknown";

interface StaffEntry {
  id: string;
  userId: string | null;
  name: string;
  title: string;
}

export interface Directory {
  /** The academy's reporting currency (AED when tenancy is unavailable). */
  currency: string;
  /** Cost centres: the branch nodes (the root when the academy has no branch level). */
  branches: FinanceRefWire[];
  staff: readonly StaffEntry[];
  scopeName(id: string): string;
  staffEntry(id: string): StaffEntry | undefined;
  userName(id: string | null | undefined): string | null;
}

export async function loadDirectory(
  userIds: readonly (string | null | undefined)[] = [],
): Promise<Directory> {
  const logWarn = (what: string) => (e: unknown) => {
    warn(`finance: ${what} unavailable`, {
      error: e instanceof Error ? e.message : "unknown",
    });
    return null;
  };
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  const [ctx, dir, contacts] = await Promise.all([
    tenancy.context().catch(logWarn("tenancy context")),
    tenancy.staffDirectory().catch(logWarn("staff directory")),
    ids.length ? identity.contacts({ userIds: ids }).catch(logWarn("user names")) : null,
  ]);
  const scopes = new Map((ctx?.scopes ?? []).map((s) => [s.id, s]));
  const branchNodes = (ctx?.scopes ?? []).filter(
    (s) => s.type === "branch" && s.status !== "archived",
  );
  const roots = (ctx?.scopes ?? []).filter((s) => s.parentId === null);
  const staff: StaffEntry[] = (dir?.staff ?? []).map((s) => ({
    id: s.staffId,
    userId: s.userId,
    name: s.name,
    title: s.title,
  }));
  const byStaff = new Map(staff.map((s) => [s.id, s]));
  const users = new Map((contacts?.contacts ?? []).map((c) => [c.userId, c.name]));
  for (const s of staff) if (s.userId && !users.has(s.userId)) users.set(s.userId, s.name);
  return {
    currency: ctx?.tenant.reportingCurrency ?? "AED",
    branches: (branchNodes.length ? branchNodes : roots)
      .map((s) => ({ id: s.id, name: s.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    staff,
    scopeName: (id) => scopes.get(id)?.name ?? id,
    staffEntry: (id) => byStaff.get(id),
    userName: (id) => (id ? (users.get(id) ?? UNKNOWN) : null),
  };
}

export const money = (amountMinor: number, currency: string): MoneyWire => ({
  amountMinor,
  currency,
});

const maskBank = (b: BankDetails | null | undefined): MaskedBankWire | null =>
  b
    ? {
        bankName: b.bankName,
        accountName: b.accountName,
        ibanMasked: maskIban(b.iban),
        routingCode: b.routingCode,
      }
    : null;

// --- expenses ----------------------------------------------------------------------------------------

export interface ExpenseLookups {
  categories: Map<string, Category>;
  vendors: Map<string, Vendor>;
}

export async function expenseLookups(em: EntityManager): Promise<ExpenseLookups> {
  const [cats, vens] = await Promise.all([em.find(CategoryRow, {}), em.find(VendorRow, {})]);
  return {
    categories: new Map(cats.map((c) => [c.id as string, c])),
    vendors: new Map(vens.map((v) => [v.id as string, v])),
  };
}

function payeeView(
  kind: string,
  id: string,
  d: Directory,
  l: ExpenseLookups,
  fallbackName?: string,
): PayeeWire {
  return kind === "vendor"
    ? { kind: "vendor", vendorId: id, name: l.vendors.get(id)?.name ?? UNKNOWN }
    : { kind: "staff", staffId: id, name: d.staffEntry(id)?.name ?? fallbackName ?? UNKNOWN };
}

export function expenseView(
  a: Caller,
  e: Expense,
  s: FinanceSettings,
  d: Directory,
  l: ExpenseLookups,
): ExpenseViewWire {
  const cat = l.categories.get(e.categoryId);
  const vendor = e.payeeKind === "vendor" ? l.vendors.get(e.payeeId) : undefined;
  const blocker =
    e.status === "submitted"
      ? expenseDecisionBlocker({
          expense: {
            status: "submitted",
            submittedBy: e.submittedBy as never,
            totalMinor: e.totalMinor,
          },
          approverUserId: a.userID,
          payeeUserId: e.payeeUserId ?? null,
          canApprove: can(a, "expenses.approve", e.scopePath),
          canApproveLarge: can(a, "expenses.approve_large", e.scopePath),
          policy: {
            approvalThresholdMinor: s.approvalThresholdMinor,
            receiptRequiredOverMinor: s.receiptRequiredOverMinor,
          },
        })
      : null;
  const reclaim = vatReclaim({
    vatMinor: e.vatMinor,
    category: { vatReclaimable: cat?.vatReclaimable ?? false },
    vendor: vendor ? { taxNumber: vendor.taxNumber ?? null } : null,
    receipt: e.receipt ?? null,
  });
  return {
    id: e.id,
    number: e.number,
    branch: { id: e.scopeId, name: d.scopeName(e.scopeId) },
    category: { id: e.categoryId, name: cat?.name ?? e.categoryCode, code: e.categoryCode },
    payee: payeeView(e.payeeKind, e.payeeId, d, l),
    description: e.description,
    incurredOn: e.incurredOn,
    net: money(e.netMinor, e.currency),
    vat: money(e.vatMinor, e.currency),
    vatRateBps: e.vatRateBps,
    vatReclaimable: e.vatReclaimable,
    // The decision was taken at submission; the reason explains it (or what would change it).
    vatReclaimReason: e.vatReclaimable ? "Reclaimable input VAT" : reclaim.reason,
    total: money(e.totalMinor, e.currency),
    receipt: e.receipt ?? null,
    status: e.status,
    submittedByName: d.userName(e.submittedBy) ?? UNKNOWN,
    submittedAt: e.submittedAt.toISOString(),
    decidedByName: d.userName(e.decidedBy),
    decidedAt: e.decidedAt?.toISOString() ?? null,
    decisionNote: e.decisionNote ?? null,
    paidAt: e.paidAt?.toISOString() ?? null,
    recurringId: e.recurringId ?? null,
    overThreshold: e.totalMinor > s.approvalThresholdMinor,
    can: {
      decide: e.status === "submitted" && blocker === null,
      pay:
        e.status === "approved" &&
        can(a, "expenses.pay", e.scopePath) &&
        (e.payeeUserId ?? null) !== a.userID,
      blocker,
    },
  };
}

/** Approved-but-unpaid totals per vendor (= the payable balance the ledger holds for it). */
export async function vendorOwed(em: EntityManager, currency: string) {
  const rows = await em.execute<{ payee_id: string; owed: string }[]>(
    `SELECT payee_id, SUM(total_minor)::text AS owed FROM expenses
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND payee_kind = 'vendor' AND status = 'approved' AND currency = ?
      GROUP BY payee_id`,
    [currency],
  );
  return new Map(rows.map((r) => [r.payee_id, Number(r.owed)]));
}

export const vendorView = (
  v: Vendor,
  owed: Map<string, number>,
  currency: string,
): VendorViewWire => ({
  id: v.id,
  name: v.name,
  taxNumber: v.taxNumber ?? null,
  defaultCategoryId: v.defaultCategoryId ?? null,
  archived: v.archived,
  owed: money(owed.get(v.id) ?? 0, currency),
});

export function recurringView(
  r: Recurring,
  d: Directory,
  l: ExpenseLookups,
): RecurringExpenseViewWire {
  return {
    id: r.id,
    branch: { id: r.scopeId, name: d.scopeName(r.scopeId) },
    category: { id: r.categoryId, name: l.categories.get(r.categoryId)?.name ?? UNKNOWN },
    payee: payeeView(r.payeeKind, r.payeeId, d, l),
    description: r.description,
    total: money(r.totalMinor, r.currency),
    vatRateBps: r.vatRateBps,
    cadence: r.cadence,
    startsOn: r.startsOn,
    endsOn: r.endsOn ?? null,
    nextOn: nextOccurrence({
      startsOn: r.startsOn,
      cadence: r.cadence as RecurrenceCadence,
      endsOn: r.endsOn ?? null,
      generated: r.generated,
      active: r.active,
    }),
    generated: r.generated,
    active: r.active,
  };
}

// --- payroll -----------------------------------------------------------------------------------------

function staffRef(staffId: string, d: Directory, profile?: PayProfile): StaffRefWire {
  const e = d.staffEntry(staffId);
  return { id: staffId, name: profile?.displayName || e?.name || UNKNOWN, title: e?.title ?? "" };
}

export function profileView(p: PayProfile, d: Directory): PayProfileViewWire {
  return {
    id: p.id,
    staff: staffRef(p.staffId, d, p),
    branch: { id: p.scopeId, name: d.scopeName(p.scopeId) },
    currency: p.currency,
    models: payModels({
      salaryMonthlyMinor: p.salaryMonthlyMinor,
      perSessionMinor: p.perSessionMinor,
      perMatchMinor: p.perMatchMinor ?? null,
      commissionBps: p.commissionBps,
    }),
    startsOn: p.startsOn,
    endsOn: p.endsOn ?? null,
    salaryMonthly: money(p.salaryMonthlyMinor, p.currency),
    allowances: p.allowances.map((x) => ({ label: x.label, monthlyMinor: x.monthlyMinor })),
    perSession: money(p.perSessionMinor, p.currency),
    perMatch: p.perMatchMinor == null ? null : money(p.perMatchMinor, p.currency),
    assistantRateBps: p.assistantRateBps,
    commissionBps: p.commissionBps,
    bank: maskBank(p.bank),
    wpsPersonIdMasked: p.wpsPersonId ? maskTail(p.wpsPersonId) : null,
    active: p.active,
  };
}

/** Every profile of the tenant by staff id (branch scope ignored: a run covers the academy). */
export async function profilesByStaff(em: EntityManager) {
  return new Map(
    (await em.find(PayProfileRow, {}, { filters: { scope: false } })).map((p) => [
      p.staffId as string,
      p,
    ]),
  );
}

export function slipView(
  s: Payslip,
  d: Directory,
  profiles: Map<string, PayProfile>,
  adjustments: PayRun["adjustments"],
): PayslipViewWire {
  const p = profiles.get(s.staffId);
  return {
    staff: staffRef(s.staffId, d, p),
    branch: { id: s.branchScopeId, name: d.scopeName(s.branchScopeId) },
    period: { start: s.period.start, end: s.period.end },
    currency: s.currency,
    lines: s.lines.map((x) => ({ ...x, refs: [...x.refs] })),
    gross: money(s.grossMinor, s.currency),
    deductions: money(s.deductionsMinor, s.currency),
    net: money(s.netMinor, s.currency),
    fixed: money(s.fixedMinor, s.currency),
    variable: money(s.variableMinor, s.currency),
    unconfirmedSessions: s.unconfirmedSessions,
    warnings: [...s.warnings],
    bank: maskBank(p?.bank),
    adjustments: adjustments
      .filter((x) => x.staffId === s.staffId)
      .map((x): PayAdjustmentViewWire => ({
        id: x.id,
        staffId: x.staffId,
        kind: x.kind,
        label: x.label,
        amount: money(x.amountMinor, s.currency),
        addedByName: d.userName(x.addedBy) ?? UNKNOWN,
        addedAt: x.addedAt,
      })),
  };
}

export function runSummary(r: PayRun, d: Directory): PayRunSummaryWire {
  const t = payRunTotals(r.payslips);
  return {
    id: r.id,
    number: r.number,
    period: { start: r.periodStart, end: r.periodEnd },
    status: r.status,
    headcount: t.headcount,
    gross: money(t.grossMinor, r.currency),
    deductions: money(t.deductionsMinor, r.currency),
    net: money(t.netMinor, r.currency),
    preparedByName: d.userName(r.preparedBy) ?? UNKNOWN,
    approvedByName: d.userName(r.approvedBy),
    paidAt: r.paidAt?.toISOString() ?? null,
    warnings: r.payslips.reduce((n, x) => n + x.warnings.length, 0),
  };
}

/** The WPS SIF input for a run (full bank values — only for problems and the export itself). */
export function wpsFileOf(
  r: PayRun,
  s: FinanceSettings,
  profiles: Map<string, PayProfile>,
  createdAt: Date,
): WpsFile {
  return {
    employerId: s.wpsEmployerId ?? "",
    employerRoutingCode: s.wpsEmployerRoutingCode ?? "",
    createdAt,
    salaryMonth: r.periodStart.slice(0, 7),
    reference: r.number,
    rows: payable(r).map((x) => {
      const p = profiles.get(x.staffId);
      const fixed = Math.max(0, Math.min(x.fixedMinor, x.netMinor));
      return {
        personId: p?.wpsPersonId ?? "",
        routingCode: p?.bank?.routingCode ?? "",
        iban: p?.bank?.iban ?? "",
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        daysInPeriod: x.periodDays,
        fixedMinor: fixed,
        variableMinor: Math.max(0, x.netMinor - fixed),
        daysOnLeave: 0,
      };
    }),
  };
}

export const payable = (r: PayRun) => r.payslips.filter((x) => x.netMinor > 0);

/** WPS problems with "Row n" replaced by the person's name (messages never carry bank values). */
export function wpsIssues(
  r: PayRun,
  s: FinanceSettings,
  profiles: Map<string, PayProfile>,
  d: Directory,
): string[] {
  const rows = payable(r);
  return wpsProblems(wpsFileOf(r, s, profiles, new Date())).map((msg) => {
    const m = /^Row (\d+)/.exec(msg);
    const slip = m ? rows[Number(m[1]) - 1] : undefined;
    return slip
      ? msg.replace(/^Row \d+/, staffRef(slip.staffId, d, profiles.get(slip.staffId)).name)
      : msg;
  });
}

export function runView(
  a: Caller,
  r: PayRun,
  d: Directory,
  s: FinanceSettings,
  profiles: Map<string, PayProfile>,
): PayRunViewWire {
  const blocker =
    r.status === "draft"
      ? payRunApprovalBlocker({
          run: { status: "draft", preparedBy: r.preparedBy as never, payslips: r.payslips },
          approverUserId: a.userID,
          canApprove: can(a, "payroll.approve", null),
        })
      : null;
  return {
    ...runSummary(r, d),
    payslips: r.payslips.map((x) => slipView(x, d, profiles, r.adjustments)),
    preparedAt: r.preparedAt.toISOString(),
    approvedAt: r.approvedAt?.toISOString() ?? null,
    exportedAt: r.exportedAt?.toISOString() ?? null,
    exportedByName: d.userName(r.exportedBy),
    can: {
      approve: r.status === "draft" && blocker === null,
      export:
        (r.status === "approved" || r.status === "exported") && can(a, "payroll.export", null),
      markPaid: r.status === "exported" && can(a, "payroll.export", null),
      edit: r.status === "draft" && can(a, "payroll.prepare", null),
      blocker,
    },
    wpsProblems: wpsIssues(r, s, profiles, d),
  };
}

/** User ids a run's view names (for `loadDirectory`). */
export const runUserIds = (r: PayRun) => [
  r.preparedBy,
  r.approvedBy,
  r.exportedBy,
  ...r.adjustments.map((x) => x.addedBy),
];

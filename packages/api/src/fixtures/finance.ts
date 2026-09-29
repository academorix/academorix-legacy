import { roleCan, type AcademorixPermission } from "@academorix/iam";
/**
 * The fixture adapter's Finance-ops module: expenses (categories, vendors, receipt refs,
 * VAT reclaim, per-branch cost centres, four-eyes approval with a threshold,
 * reimbursements, recurring templates) and payroll (pay profiles, runs computed from
 * delivered sessions + attendance, private-session commission, adjustments, approval,
 * bank CSV / WPS SIF export), plus the ledger P&L.
 *
 * It enforces what `academorix/expenses` will: every money effect is a balanced posting
 * on the ONE commerce ledger (no balance stored anywhere), approvals are four-eyes,
 * writes are idempotent and audited, and staff bank details only ever leave masked —
 * except inside an audited export.
 */
import {
  DEFAULT_EXPENSE_POLICY,
  VAT_RATES_BPS,
  EXPENSE_CATEGORY_CODE,
  accountBalance,
  bankTransferCsv,
  calculatePayslip,
  deliveredSessions,
  dueOccurrences,
  expenseAccrualEntries,
  expenseDecisionBlocker,
  expensePaymentEntries,
  expenseVat,
  maskIban,
  maskTail,
  monthPeriod,
  nextOccurrence,
  normalizeIban,
  payRunApprovalBlocker,
  payRunTotals,
  payableAccount,
  payrollAccrualEntries,
  payrollPaymentEntries,
  payslipsByBranch,
  profitAndLoss,
  trialBalance,
  validateExpenseDraft,
  validatePayProfile,
  vatReclaim,
  wpsProblems,
  wpsSif,
  type BankDetails,
  type Expense,
  type ExpenseCategory,
  type ExpenseCategoryId,
  type ExpenseId,
  type ExpensePayee,
  type Id,
  type Iso,
  type IsoDate,
  type LedgerEntry,
  type LedgerTransaction,
  type LedgerTxnKind,
  type Money,
  type PayAdjustment,
  type PayAdjustmentId,
  type PayProfile,
  type PayRun,
  type PayRunId,
  type Payslip,
  type PrivateSessionSale,
  type RecurringExpense,
  type RecurringExpenseId,
  type User,
  type Vendor,
  type VendorId,
  type WpsFile,
} from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type { CommerceBulkResult } from "../commerce";
import { ApiError } from "../errors";
import type {
  ExpenseView,
  FinanceRef,
  MaskedBank,
  PayAdjustmentView,
  PayProfileView,
  PayRunSummary,
  PayRunView,
  PayslipView,
  RecurringExpenseView,
  VendorView,
} from "../finance";
import type { RecordAudit } from "./audit";
import type { World } from "./world";

/** The commerce ledger, shared by reference: finance only appends balanced transactions. */
export interface FinanceLedger {
  post: (
    kind: LedgerTxnKind,
    entries: LedgerEntry[],
    at: Iso,
    memo: string,
    ref: LedgerTransaction["ref"],
    extra?: { actorUserId?: Id<"user"> | null; costCentre?: string | null },
  ) => LedgerTransaction;
  txns: () => readonly LedgerTransaction[];
  /** Bring invoice postings up to date before reading (commerce's own sync). */
  sync: () => void;
}

export interface FinanceModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  ledger: FinanceLedger;
  recordAudit?: RecordAudit;
}

type FinanceMethods = Pick<
  AcademorixClient,
  | "financeSetup"
  | "adminExpenses"
  | "submitExpense"
  | "decideExpenses"
  | "payExpenses"
  | "saveVendor"
  | "saveExpenseCategory"
  | "recurringExpenses"
  | "saveRecurringExpense"
  | "payProfiles"
  | "savePayProfile"
  | "payrollPreview"
  | "payRuns"
  | "payRun"
  | "preparePayRun"
  | "addPayAdjustment"
  | "removePayAdjustment"
  | "approvePayRun"
  | "exportPayRun"
  | "markPayRunPaid"
  | "financeOverview"
>;

/** People on the payroll who aren't coaching `Staff` records (front desk, finance). */
interface Employee {
  id: Id<"staff">;
  userId: Id<"user">;
  name: string;
  title: string;
}

const MAX_BULK = 200;
/** Fixture employer — the establishment's MOHRE id and its bank's WPS routing code. */
const WPS_EMPLOYER = { employerId: "1000234567890", routingCode: "302620122" } as const;

/** A valid IBAN for a demo account: country + mod-97 check digits + BBAN. */
function demoIban(country: string, bban: string): string {
  const digits = (bban + country + "00").replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const d of digits) rem = (rem * 10 + Number(d)) % 97;
  return `${country}${String(98 - rem).padStart(2, "0")}${bban}`;
}

export function financeModule(ctx: FinanceModuleContext) {
  const { world, now, currentUser, run, idempotent, ledger } = ctx;
  const currency = world.tenant.reportingCurrency;
  const m = (amountMinor: number): Money => ({ amountMinor, currency });
  const nowIso = (): Iso => now().toISOString();
  const today = (): IsoDate => nowIso().slice(0, 10);
  const audit = (input: Parameters<RecordAudit>[0]) => void ctx.recordAudit?.(input);
  const invalid = (why: string, details: { field: string; message: string }[] = []) =>
    new ApiError("invalid_argument", why, details);
  const bad = (why: string) => new ApiError("failed_precondition", why);
  const notFound = (what: string) => new ApiError("not_found", `${what} not found`);
  let seq = 0;
  const nid = <P extends string>(prefix: P) =>
    `${prefix}_${(++seq).toString(36).padStart(4, "0")}` as `${P}_${string}`;

  // --- the finance user (demo) + non-coaching employees -----------------------------------------
  if (world.demo && !world.users.some((u) => u.id === "usr_farah")) {
    world.users.push({
      id: "usr_farah",
      firstName: "Farah",
      lastName: "Mansour",
      email: "farah@elite.academy",
      phone: "+971 50 900 3000",
      avatarUrl: null,
      locale: "en",
    } as User);
    world.consoleRoles.set("usr_farah", "finance");
    world.demoAccounts.push({
      email: "farah@elite.academy",
      name: "Farah Mansour",
      description: "Finance · expenses, payroll and the P&L",
      personas: [],
      consoleRole: "finance",
    });
  }
  const employees: Employee[] = [
    { id: "stf_hessa", userId: "usr_hessa", name: "Hessa Al Suwaidi", title: "Front desk" },
    { id: "stf_farah", userId: "usr_farah", name: "Farah Mansour", title: "Finance officer" },
  ];
  const TITLE: Record<string, string> = {
    head_coach: "Head coach",
    coach: "Coach",
    assistant_coach: "Assistant coach",
    front_desk: "Front desk",
    admin: "Admin",
  };
  const person = (
    staffId: string,
  ): (FinanceRef & { title: string; userId: string | null }) | null => {
    const s = world.staff.find((x) => x.id === staffId);
    if (s)
      return { id: s.id, name: s.displayName, title: TITLE[s.title] ?? s.title, userId: s.userId };
    const e = employees.find((x) => x.id === staffId);
    return e ? { id: e.id, name: e.name, title: e.title, userId: e.userId } : null;
  };
  const personRef = (staffId: string) => {
    const p = person(staffId);
    return { id: staffId, name: p?.name ?? staffId, title: p?.title ?? "" };
  };
  const userName = (id: string | null) => {
    if (!id) return null;
    const u = world.users.find((x) => x.id === id);
    return u ? `${u.firstName} ${u.lastName}` : id;
  };
  const branchRef = (id: string): FinanceRef => ({
    id,
    name: world.branches.find((b) => b.scopeId === id)?.name ?? id,
  });

  // --- access ---------------------------------------------------------------------------------------
  const can = (u: User, p: AcademorixPermission) =>
    roleCan(world.consoleRoles.get(u.id) ?? null, p);
  const need = (u: User, p: AcademorixPermission, what: string) => {
    if (!can(u, p)) throw new ApiError("permission_denied", `Your role can't ${what}`);
  };

  // --- state ------------------------------------------------------------------------------------------
  const categories: ExpenseCategory[] = (
    [
      ["rent", "Rent", true],
      ["utilities", "Utilities", true],
      ["facility_hire", "Facility hire", true],
      ["equipment", "Equipment", true],
      ["kit", "Kit & uniforms", true],
      ["transport", "Transport & travel", true],
      ["marketing", "Marketing", true],
      ["software", "Software & subscriptions", true],
      ["maintenance", "Maintenance", true],
      ["staff_training", "Staff training & certification", true],
      ["entertainment", "Entertainment", false],
      ["other", "Other", true],
    ] as const
  ).map(([code, name, vatReclaimable]) => ({
    id: `exc_${code}` as ExpenseCategoryId,
    name,
    code,
    vatReclaimable,
    archived: false,
  }));
  const vendors: Vendor[] = [
    {
      id: "ven_marina_towers",
      name: "Marina Towers Property LLC",
      taxNumber: "100234567800003",
      defaultCategoryId: "exc_rent",
      archived: false,
    },
    {
      id: "ven_dewa",
      name: "Dubai Electricity & Water Authority",
      taxNumber: "100027620200003",
      defaultCategoryId: "exc_utilities",
      archived: false,
    },
    {
      id: "ven_alwasl",
      name: "Al Wasl Sports Club",
      taxNumber: null,
      defaultCategoryId: "exc_facility_hire",
      archived: false,
    },
    {
      id: "ven_decathlon",
      name: "Decathlon UAE",
      taxNumber: "100345678900003",
      defaultCategoryId: "exc_equipment",
      archived: false,
    },
    {
      id: "ven_careem",
      name: "Careem Business",
      taxNumber: "100456789000003",
      defaultCategoryId: "exc_transport",
      archived: false,
    },
    {
      id: "ven_meta",
      name: "Meta Platforms Ireland",
      taxNumber: null,
      defaultCategoryId: "exc_marketing",
      archived: false,
    },
    {
      id: "ven_google",
      name: "Google Workspace",
      taxNumber: null,
      defaultCategoryId: "exc_software",
      archived: false,
    },
  ];
  const expenses: Expense[] = [];
  const recurring: RecurringExpense[] = [];
  const profiles: PayProfile[] = [];
  const sales: PrivateSessionSale[] = [];
  const runs: PayRun[] = [];
  const adjustments = new Map<PayRunId, PayAdjustment[]>();
  let expenseNo = 0;

  const category = (id: string) => categories.find((c) => c.id === id);
  const vendor = (id: string) => vendors.find((v) => v.id === id);
  const payeeName = (p: ExpensePayee) =>
    p.kind === "vendor" ? (vendor(p.vendorId)?.name ?? p.vendorId) : personRef(p.staffId).name;
  const payeeUserId = (p: ExpensePayee) =>
    p.kind === "staff" ? (person(p.staffId)?.userId ?? null) : null;

  // --- ledger postings -------------------------------------------------------------------------------
  const postAccrual = (e: Expense, at: Iso, actor: Id<"user">) =>
    ledger.post(
      "expense_accrued",
      expenseAccrualEntries(e, category(e.categoryId)!.code),
      at,
      `${e.number} · ${e.description}`,
      { expenseId: e.id },
      { actorUserId: actor, costCentre: e.branchScopeId },
    );
  const postPayment = (e: Expense, at: Iso, actor: Id<"user">) =>
    ledger.post(
      "expense_paid",
      expensePaymentEntries(e),
      at,
      `${e.payee.kind === "staff" ? "Reimbursed" : "Paid"} · ${e.number}`,
      { expenseId: e.id },
      { actorUserId: actor, costCentre: e.branchScopeId },
    );

  // --- expense creation (shared by submit, recurring and seeds) ------------------------------------
  function createExpense(input: {
    branchScopeId: Id<"scope">;
    categoryId: ExpenseCategoryId;
    payee: ExpensePayee;
    description: string;
    incurredOn: IsoDate;
    totalMinor: number;
    vatRateBps: number;
    receipt: Expense["receipt"];
    submittedBy: Id<"user">;
    submittedAt: Iso;
    recurringId?: RecurringExpenseId | null;
  }): Expense {
    const { netMinor, vatMinor } = expenseVat(input.totalMinor, input.vatRateBps);
    const cat = category(input.categoryId)!;
    const reclaim = vatReclaim({
      vatMinor,
      category: cat,
      vendor: input.payee.kind === "vendor" ? (vendor(input.payee.vendorId) ?? null) : null,
      receipt: input.receipt,
    });
    const e: Expense = {
      id: nid("exp"),
      number: `EXP-${String(++expenseNo).padStart(4, "0")}`,
      branchScopeId: input.branchScopeId,
      categoryId: input.categoryId,
      payee: input.payee,
      description: input.description.trim(),
      incurredOn: input.incurredOn,
      currency,
      netMinor,
      vatMinor,
      vatRateBps: input.vatRateBps,
      vatReclaimable: reclaim.reclaimable,
      totalMinor: input.totalMinor,
      receipt: input.receipt,
      status: "submitted",
      submittedBy: input.submittedBy,
      submittedAt: input.submittedAt,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
      paidBy: null,
      paidAt: null,
      recurringId: input.recurringId ?? null,
    };
    expenses.push(e);
    return e;
  }

  /** Raise every due occurrence of every active recurring template (idempotent by index). */
  function raiseRecurring(on: IsoDate = today()): Expense[] {
    const out: Expense[] = [];
    for (const r of recurring)
      for (const occ of dueOccurrences(r, on)) {
        out.push(
          createExpense({
            branchScopeId: r.branchScopeId,
            categoryId: r.categoryId,
            payee: r.payee,
            description: `${r.description} (${occ.on.slice(0, 7)})`,
            incurredOn: occ.on,
            totalMinor: r.totalMinor,
            vatRateBps: r.vatRateBps,
            receipt: {
              fileId: `fil_${r.id}_${occ.index}`,
              name: `${r.description} ${occ.on}.pdf`,
              contentType: "application/pdf",
              sizeBytes: null,
            },
            submittedBy: r.createdBy,
            submittedAt: `${occ.on}T06:00:00.000Z`,
            recurringId: r.id,
          }),
        );
        r.generated = occ.index + 1;
      }
    return out;
  }

  // --- seed ---------------------------------------------------------------------------------------------
  const w0 = world.now.toISOString().slice(0, 10);
  const monthOf = (back: number) => {
    const d = new Date(`${w0.slice(0, 7)}-01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - back);
    return d.toISOString().slice(0, 7);
  };
  const m0 = monthOf(0);
  const m1 = monthOf(1);
  const m2 = monthOf(2);
  const at = (day: IsoDate, h = 9) => `${day}T${String(h).padStart(2, "0")}:00:00.000Z`;
  const REEM = "usr_reem" as Id<"user">;
  const FARAH = "usr_farah" as Id<"user">;
  const HESSA = "usr_hessa" as Id<"user">;
  const settle = (e: Expense, decidedOn: IsoDate, paidOn: IsoDate | null) => {
    e.status = "approved";
    e.decidedBy = e.submittedBy === REEM ? FARAH : REEM;
    e.decidedAt = at(decidedOn, 11);
    postAccrual(e, e.decidedAt, e.decidedBy);
    if (paidOn && paidOn <= w0) {
      e.status = "paid";
      e.paidBy = FARAH;
      e.paidAt = at(paidOn, 12);
      postPayment(e, e.paidAt, FARAH);
    }
  };
  const branchOfTeam = (teamId: string) => world.teams.find((t) => t.id === teamId)?.branchScopeId;
  const homeBranch = (staffId: string) => {
    const a = world.assignments.find((x) => x.staffId === staffId && x.role === "head_coach");
    return (a && branchOfTeam(a.teamId)) ?? world.branches[0]!.scopeId;
  };
  const MARINA = (world.branches.find((b) => b.scopeId === "scp_marina") ?? world.branches[0]!)
    .scopeId;
  const DOWNTOWN = (world.branches.find((b) => b.scopeId === "scp_downtown") ?? world.branches[0]!)
    .scopeId;

  if (world.demo) {
    recurring.push(
      {
        id: "rex_rent_marina",
        branchScopeId: MARINA,
        categoryId: "exc_rent",
        payee: { kind: "vendor", vendorId: "ven_marina_towers" },
        description: "Marina centre rent",
        currency,
        totalMinor: 1_050_000,
        vatRateBps: VAT_RATES_BPS.AE,
        cadence: "monthly",
        startsOn: `${m2}-01`,
        endsOn: null,
        generated: 0,
        active: true,
        createdBy: FARAH,
      },
      {
        id: "rex_pitch_downtown",
        branchScopeId: DOWNTOWN,
        categoryId: "exc_facility_hire",
        payee: { kind: "vendor", vendorId: "ven_alwasl" },
        description: "Pitch hire — Al Wasl",
        currency,
        totalMinor: 450_000,
        vatRateBps: 0,
        cadence: "monthly",
        startsOn: `${m2}-01`,
        endsOn: null,
        generated: 0,
        active: true,
        createdBy: FARAH,
      },
      {
        id: "rex_workspace",
        branchScopeId: DOWNTOWN,
        categoryId: "exc_software",
        payee: { kind: "vendor", vendorId: "ven_google" },
        description: "Google Workspace",
        currency,
        totalMinor: 120_000,
        vatRateBps: 0,
        cadence: "monthly",
        startsOn: `${m2}-05`,
        endsOn: null,
        generated: 0,
        active: true,
        createdBy: FARAH,
      },
    );
    for (const e of raiseRecurring(w0))
      if (e.incurredOn.slice(0, 7) < m0) settle(e, e.incurredOn, `${e.incurredOn.slice(0, 8)}10`);
    const receipt = (name: string) => ({
      fileId: `fil_${name.replace(/\W+/g, "_")}`,
      name,
      contentType: "application/pdf",
      sizeBytes: 84_000,
    });
    const oneOff = (
      month: string,
      day: number,
      branch: Id<"scope">,
      cat: string,
      payee: ExpensePayee,
      description: string,
      total: number,
      vat: number,
      by: Id<"user">,
      withReceipt = true,
    ) =>
      createExpense({
        branchScopeId: branch,
        categoryId: `exc_${cat}` as ExpenseCategoryId,
        payee,
        description,
        incurredOn: `${month}-${String(day).padStart(2, "0")}`,
        totalMinor: total,
        vatRateBps: vat,
        receipt: withReceipt ? receipt(`${description}.pdf`) : null,
        submittedBy: by,
        submittedAt: at(`${month}-${String(day).padStart(2, "0")}`, 15),
      });
    const V = (vendorId: VendorId): ExpensePayee => ({ kind: "vendor", vendorId });
    const S = (staffId: string): ExpensePayee => ({
      kind: "staff",
      staffId: staffId as Id<"staff">,
    });
    const five = VAT_RATES_BPS.AE;
    settle(
      oneOff(m2, 18, MARINA, "utilities", V("ven_dewa"), "DEWA — utilities", 294_000, five, FARAH),
      `${m2}-20`,
      `${m2}-25`,
    );
    settle(
      oneOff(
        m1,
        12,
        MARINA,
        "utilities",
        V("ven_dewa"),
        "DEWA — pool heating",
        315_000,
        five,
        FARAH,
      ),
      `${m1}-14`,
      `${m1}-20`,
    );
    settle(
      oneOff(
        m1,
        6,
        DOWNTOWN,
        "equipment",
        V("ven_decathlon"),
        "Match balls and bibs",
        420_000,
        five,
        HESSA,
      ),
      `${m1}-07`,
      `${m1}-15`,
    );
    settle(
      oneOff(
        m1,
        22,
        DOWNTOWN,
        "entertainment",
        S("stf_omar"),
        "U10 end-of-camp team dinner",
        105_000,
        five,
        HESSA,
      ),
      `${m1}-23`,
      `${m1}-28`,
    );
    const rejected = oneOff(
      m1,
      9,
      DOWNTOWN,
      "other",
      S("stf_daniel"),
      "Personal gym membership",
      45_000,
      five,
      HESSA,
    );
    Object.assign(rejected, {
      status: "rejected",
      decidedBy: FARAH,
      decidedAt: at(`${m1}-10`, 10),
      decisionNote: "Personal expense — not reimbursable under the staff policy.",
    });
    settle(
      oneOff(
        m0,
        3,
        DOWNTOWN,
        "equipment",
        V("ven_decathlon"),
        "Training cones and ladders",
        84_000,
        five,
        HESSA,
      ),
      `${m0}-04`,
      null,
    );
    settle(
      oneOff(
        m0,
        8,
        DOWNTOWN,
        "kit",
        S("stf_daniel"),
        "Tennis balls (reimbursement)",
        31_500,
        five,
        HESSA,
      ),
      `${m0}-09`,
      null,
    );
    oneOff(
      m0,
      14,
      DOWNTOWN,
      "transport",
      S("stf_omar"),
      "Taxi to the away fixture",
      15_750,
      five,
      HESSA,
      false,
    );
    oneOff(m0, 16, MARINA, "marketing", V("ven_meta"), "Autumn trials campaign", 735_000, 0, FARAH);
    oneOff(
      m0,
      19,
      MARINA,
      "staff_training",
      S("stf_lina"),
      "Lifeguard recertification",
      189_000,
      five,
      HESSA,
    );

    // Pay profiles — coaches from Staff, plus the front desk and finance employees.
    const bank = (holder: string, acct: string, routingCode: string): BankDetails => ({
      bankName: "Emirates NBD",
      accountName: holder,
      iban: demoIban("AE", `260${acct.padStart(16, "0")}`),
      routingCode,
    });
    const profile = (
      p: Omit<PayProfile, "id" | "currency" | "active" | "assistantRateBps"> & {
        assistantRateBps?: number;
      },
    ) => profiles.push({ assistantRateBps: 6_000, ...p, id: nid("ppf"), currency, active: true });
    const hired = `${m2}-01`;
    if (world.staff.some((s) => s.id === "stf_omar"))
      profile({
        staffId: "stf_omar",
        branchScopeId: homeBranch("stf_omar"),
        startsOn: hired,
        endsOn: null,
        salaryMonthlyMinor: 300_000,
        allowances: [{ label: "Transport", monthlyMinor: 30_000 }],
        perSessionMinor: 10_000,
        perMatchMinor: 15_000,
        commissionBps: 0,
        bank: bank("Omar Haddad", "1011223344", "302620122"),
        wpsPersonId: "10020030040050",
      });
    if (world.staff.some((s) => s.id === "stf_daniel"))
      profile({
        staffId: "stf_daniel",
        branchScopeId: homeBranch("stf_daniel"),
        startsOn: hired,
        endsOn: null,
        salaryMonthlyMinor: 0,
        allowances: [],
        perSessionMinor: 18_000,
        perMatchMinor: 25_000,
        commissionBps: 2_000,
        bank: bank("Daniel Costa", "2022334455", "302620122"),
        wpsPersonId: null,
      });
    if (world.staff.some((s) => s.id === "stf_lina"))
      profile({
        staffId: "stf_lina",
        branchScopeId: homeBranch("stf_lina"),
        startsOn: hired,
        endsOn: null,
        salaryMonthlyMinor: 600_000,
        allowances: [{ label: "Housing", monthlyMinor: 100_000 }],
        perSessionMinor: 0,
        perMatchMinor: null,
        commissionBps: 0,
        bank: bank("Lina Park", "3033445566", "302620122"),
        wpsPersonId: "10020030040071",
      });
    profile({
      staffId: "stf_hessa",
      branchScopeId: DOWNTOWN,
      startsOn: hired,
      endsOn: null,
      salaryMonthlyMinor: 500_000,
      allowances: [{ label: "Transport", monthlyMinor: 50_000 }],
      perSessionMinor: 0,
      perMatchMinor: null,
      commissionBps: 0,
      bank: bank("Hessa Al Suwaidi", "4044556677", "302620122"),
      wpsPersonId: "10020030040093",
    });
    profile({
      staffId: "stf_farah",
      branchScopeId: MARINA,
      startsOn: hired,
      endsOn: null,
      salaryMonthlyMinor: 800_000,
      allowances: [{ label: "Housing", monthlyMinor: 100_000 }],
      perSessionMinor: 0,
      perMatchMinor: null,
      commissionBps: 0,
      bank: bank("Farah Mansour", "5055667788", "302620122"),
      wpsPersonId: "10020030040115",
    });
    // Daniel's private tennis sessions (the commission base, net of VAT).
    for (const [month, days] of [
      [m1, [4, 11, 18, 25]],
      [m0, [2, 9, 16]],
    ] as const)
      for (const d of days) {
        const on = `${month}-${String(d).padStart(2, "0")}`;
        if (on <= w0)
          sales.push({
            id: nid("pss"),
            staffId: "stf_daniel",
            branchScopeId: homeBranch("stf_daniel"),
            deliveredOn: on,
            netMinor: 30_000,
            currency,
            label: "Private tennis 1:1",
          });
      }
  }
  // --- payroll calculation -----------------------------------------------------------------------------
  const payslipFor = (p: PayProfile, month: string, extra: readonly PayAdjustment[]): Payslip => {
    const period = monthPeriod(month);
    const { delivered, unconfirmed } = deliveredSessions({
      staffId: p.staffId,
      period,
      now: nowIso(),
      events: world.events,
      assignments: world.assignments,
      attendance: (id) => world.attendance.get(id),
    });
    return calculatePayslip({
      profile: p,
      period,
      delivered,
      unconfirmed,
      sales,
      adjustments: extra,
    });
  };
  const slipsFor = (month: string, extra: readonly PayAdjustment[]) => {
    const period = monthPeriod(month);
    return profiles
      .filter(
        (p) =>
          p.active && p.startsOn <= period.end && (p.endsOn === null || p.endsOn >= period.start),
      )
      .map((p) => payslipFor(p, month, extra))
      .filter((s) => s.lines.length > 0);
  };
  const monthOk = (month: string) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw invalid("Pick a pay month (YYYY-MM)");
    if (month > today().slice(0, 7)) throw invalid("That pay month hasn't started yet");
  };

  function postRun(
    r: PayRun,
    kind: "payroll_accrued" | "payroll_paid",
    when: Iso,
    actor: Id<"user">,
  ) {
    for (const [branch, slips] of payslipsByBranch(r.payslips)) {
      if (!slips.some((s) => s.grossMinor > 0)) continue;
      const entries =
        kind === "payroll_accrued"
          ? payrollAccrualEntries(slips, r.currency)
          : payrollPaymentEntries(slips, r.currency);
      if (entries.filter((e) => e.amountMinor !== 0).length < 2) continue;
      ledger.post(
        kind,
        entries,
        when,
        `${r.number} · ${kind === "payroll_accrued" ? "accrual" : "payment"}`,
        { payRunId: r.id },
        { actorUserId: actor, costCentre: branch },
      );
    }
  }

  // Last month's run, already through the whole cycle.
  if (world.demo) {
    const period = monthPeriod(m1);
    const r: PayRun = {
      id: nid("prn"),
      number: `PR-${m1}`,
      period,
      currency,
      status: "paid",
      payslips: slipsFor(m1, []),
      preparedBy: FARAH,
      preparedAt: at(period.end, 8),
      approvedBy: REEM,
      approvedAt: at(period.end, 10),
      exportedBy: FARAH,
      exportedAt: at(period.end, 12),
      paidBy: FARAH,
      paidAt: at(period.end, 16),
    };
    runs.push(r);
    postRun(r, "payroll_accrued", r.approvedAt!, REEM);
    postRun(r, "payroll_paid", r.paidAt!, FARAH);
  }

  // --- views -------------------------------------------------------------------------------------------------
  const maskBank = (b: BankDetails | null): MaskedBank | null =>
    b
      ? {
          bankName: b.bankName,
          accountName: b.accountName,
          ibanMasked: maskIban(b.iban),
          routingCode: b.routingCode,
        }
      : null;

  const expenseView = (e: Expense, u: User): ExpenseView => {
    const cat = category(e.categoryId)!;
    const blocker = expenseDecisionBlocker({
      expense: e,
      approverUserId: u.id,
      payeeUserId: payeeUserId(e.payee),
      canApprove: can(u, "expenses.approve"),
      canApproveLarge: can(u, "expenses.approve_large"),
    });
    const reclaim = vatReclaim({
      vatMinor: e.vatMinor,
      category: cat,
      vendor: e.payee.kind === "vendor" ? (vendor(e.payee.vendorId) ?? null) : null,
      receipt: e.receipt,
    });
    return {
      id: e.id,
      number: e.number,
      branch: branchRef(e.branchScopeId),
      category: { id: cat.id, name: cat.name, code: cat.code },
      payee: { ...e.payee, name: payeeName(e.payee) },
      description: e.description,
      incurredOn: e.incurredOn,
      net: m(e.netMinor),
      vat: m(e.vatMinor),
      vatRateBps: e.vatRateBps,
      vatReclaimable: e.vatReclaimable,
      vatReclaimReason: reclaim.reason,
      total: m(e.totalMinor),
      receipt: e.receipt,
      status: e.status,
      submittedByName: userName(e.submittedBy) ?? "",
      submittedAt: e.submittedAt,
      decidedByName: userName(e.decidedBy),
      decidedAt: e.decidedAt,
      decisionNote: e.decisionNote,
      paidAt: e.paidAt,
      recurringId: e.recurringId,
      overThreshold: e.totalMinor > DEFAULT_EXPENSE_POLICY.approvalThresholdMinor,
      can: {
        decide: e.status === "submitted" && blocker === null,
        pay: e.status === "approved" && can(u, "expenses.pay") && payeeUserId(e.payee) !== u.id,
        blocker: e.status === "submitted" ? blocker : null,
      },
    };
  };

  const vendorView = (v: Vendor): VendorView => ({
    ...v,
    owed: m(
      -accountBalance(ledger.txns(), payableAccount({ kind: "vendor", vendorId: v.id }), currency),
    ),
  });

  const recurringView = (r: RecurringExpense): RecurringExpenseView => ({
    id: r.id,
    branch: branchRef(r.branchScopeId),
    category: { id: r.categoryId, name: category(r.categoryId)?.name ?? r.categoryId },
    payee: { ...r.payee, name: payeeName(r.payee) },
    description: r.description,
    total: m(r.totalMinor),
    vatRateBps: r.vatRateBps,
    cadence: r.cadence,
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    nextOn: nextOccurrence(r),
    generated: r.generated,
    active: r.active,
  });

  const profileView = (p: PayProfile): PayProfileView => ({
    id: p.id,
    staff: personRef(p.staffId),
    branch: branchRef(p.branchScopeId),
    currency: p.currency,
    models: [
      ...(p.salaryMonthlyMinor > 0 ? (["salary"] as const) : []),
      ...(p.perSessionMinor > 0 || (p.perMatchMinor ?? 0) > 0 ? (["per_session"] as const) : []),
      ...(p.commissionBps > 0 ? (["commission"] as const) : []),
    ],
    startsOn: p.startsOn,
    endsOn: p.endsOn,
    salaryMonthly: m(p.salaryMonthlyMinor),
    allowances: p.allowances,
    perSession: m(p.perSessionMinor),
    perMatch: p.perMatchMinor === null ? null : m(p.perMatchMinor),
    assistantRateBps: p.assistantRateBps,
    commissionBps: p.commissionBps,
    bank: maskBank(p.bank),
    wpsPersonIdMasked: p.wpsPersonId ? maskTail(p.wpsPersonId) : null,
    active: p.active,
  });

  const adjustmentView = (a: PayAdjustment): PayAdjustmentView => ({
    id: a.id,
    staffId: a.staffId,
    kind: a.kind,
    label: a.label,
    amount: m(a.amountMinor),
    addedByName: userName(a.addedBy) ?? "",
    addedAt: a.addedAt,
  });

  const slipView = (s: Payslip, runId: PayRunId | null): PayslipView => ({
    staff: personRef(s.staffId),
    branch: branchRef(s.branchScopeId),
    period: s.period,
    currency: s.currency,
    lines: s.lines,
    gross: m(s.grossMinor),
    deductions: m(s.deductionsMinor),
    net: m(s.netMinor),
    fixed: m(s.fixedMinor),
    variable: m(s.variableMinor),
    unconfirmedSessions: s.unconfirmedSessions,
    warnings: s.warnings,
    bank: maskBank(profiles.find((p) => p.staffId === s.staffId)?.bank ?? null),
    adjustments: runId
      ? (adjustments.get(runId) ?? []).filter((a) => a.staffId === s.staffId).map(adjustmentView)
      : [],
  });

  const summary = (r: PayRun): PayRunSummary => {
    const t = payRunTotals(r.payslips);
    return {
      id: r.id,
      number: r.number,
      period: r.period,
      status: r.status,
      headcount: t.headcount,
      gross: m(t.grossMinor),
      deductions: m(t.deductionsMinor),
      net: m(t.netMinor),
      preparedByName: userName(r.preparedBy) ?? "",
      approvedByName: userName(r.approvedBy),
      paidAt: r.paidAt,
      warnings: r.payslips.reduce((s, x) => s + x.warnings.length, 0),
    };
  };

  const wpsFileOf = (r: PayRun): WpsFile => ({
    employerId: WPS_EMPLOYER.employerId,
    employerRoutingCode: WPS_EMPLOYER.routingCode,
    createdAt: now(),
    salaryMonth: r.period.start.slice(0, 7),
    reference: r.number,
    rows: r.payslips
      .filter((s) => s.netMinor > 0)
      .map((s) => {
        const p = profiles.find((x) => x.staffId === s.staffId);
        return {
          personId: p?.wpsPersonId ?? "",
          routingCode: p?.bank?.routingCode ?? "",
          iban: p?.bank?.iban ?? "",
          periodStart: s.period.start,
          periodEnd: s.period.end,
          daysInPeriod: s.periodDays,
          fixedMinor: Math.max(0, Math.min(s.fixedMinor, s.netMinor)),
          variableMinor: Math.max(0, s.netMinor - Math.min(s.fixedMinor, s.netMinor)),
          daysOnLeave: 0,
        };
      }),
  });
  const wpsIssues = (r: PayRun) =>
    wpsProblems(wpsFileOf(r)).map((p) => {
      const row = /^Row (\d+)/.exec(p);
      if (!row) return p;
      const slip = r.payslips.filter((s) => s.netMinor > 0)[Number(row[1]) - 1];
      return slip ? p.replace(/^Row \d+/, personRef(slip.staffId).name) : p;
    });
  const missingBank = (r: PayRun) =>
    r.payslips
      .filter((s) => s.netMinor > 0 && !profiles.find((p) => p.staffId === s.staffId)?.bank)
      .map((s) => personRef(s.staffId).name);

  const runView = (r: PayRun, u: User): PayRunView => {
    const blocker =
      r.status === "draft"
        ? payRunApprovalBlocker({
            run: r,
            approverUserId: u.id,
            canApprove: can(u, "payroll.approve"),
          })
        : null;
    return {
      ...summary(r),
      payslips: r.payslips.map((s) => slipView(s, r.id)),
      preparedAt: r.preparedAt,
      approvedAt: r.approvedAt,
      exportedAt: r.exportedAt,
      exportedByName: userName(r.exportedBy),
      can: {
        approve: r.status === "draft" && blocker === null,
        export: (r.status === "approved" || r.status === "exported") && can(u, "payroll.export"),
        markPaid: r.status === "exported" && can(u, "payroll.export"),
        edit: r.status === "draft" && can(u, "payroll.prepare"),
        blocker,
      },
      wpsProblems: wpsIssues(r),
    };
  };
  const runOr404 = (id: string) => {
    const r = runs.find((x) => x.id === id);
    if (!r) throw notFound("Pay run");
    return r;
  };
  const recalc = (r: PayRun) => {
    r.payslips = slipsFor(r.period.start.slice(0, 7), adjustments.get(r.id) ?? []);
  };

  const bulk = (ids: readonly string[], fn: (id: string) => void): CommerceBulkResult => {
    if (ids.length === 0) throw invalid("Select at least one expense");
    if (ids.length > MAX_BULK) throw invalid(`At most ${MAX_BULK} at a time`);
    const ok: string[] = [];
    const failed: { id: string; message: string }[] = [];
    for (const id of ids)
      try {
        fn(id);
        ok.push(id);
      } catch (e) {
        failed.push({ id, message: e instanceof Error ? e.message : String(e) });
      }
    return { ok, failed };
  };

  const branchOfInvoice = () => {
    const inv = new Map(world.invoices.map((i) => [i.id as string, i.athleteId as string]));
    const teamOf = (athleteId: string) =>
      (
        world.enrollments.find((e) => e.athleteId === athleteId && e.endedOn === null) ??
        world.enrollments.find((e) => e.athleteId === athleteId)
      )?.teamId;
    return (t: LedgerTransaction): string | null => {
      const a = t.ref?.invoiceId ? inv.get(t.ref.invoiceId) : undefined;
      const team = a ? teamOf(a) : undefined;
      return (team && branchOfTeam(team)) ?? null;
    };
  };

  // --- methods ----------------------------------------------------------------------------------------------
  const methods: FinanceMethods = {
    financeSetup: () =>
      run(() => {
        const u = currentUser();
        if (!can(u, "expenses.submit") && !can(u, "payroll.view") && !can(u, "finance.manage"))
          throw new ApiError("permission_denied", "Your role can't use finance");
        return {
          currency,
          branches: world.branches.map((b) => ({ id: b.scopeId, name: b.name })),
          categories: categories.filter((c) => !c.archived),
          vendors: vendors.map(vendorView),
          staff: [
            ...world.staff.map((s) => ({ id: s.id, name: s.displayName })),
            ...employees.map((e) => ({ id: e.id, name: e.name })),
          ],
          policy: DEFAULT_EXPENSE_POLICY,
          vatRates: [
            { id: "ae", label: "UAE VAT 5%", bps: VAT_RATES_BPS.AE },
            { id: "sa", label: "KSA VAT 15%", bps: VAT_RATES_BPS.SA },
            { id: "zero", label: "No VAT / out of scope", bps: 0 },
          ],
          can: {
            viewExpenses: can(u, "expenses.view"),
            submit: can(u, "expenses.submit"),
            approve: can(u, "expenses.approve"),
            approveLarge: can(u, "expenses.approve_large"),
            pay: can(u, "expenses.pay"),
            manage: can(u, "expenses.manage"),
            viewPayroll: can(u, "payroll.view"),
            preparePayroll: can(u, "payroll.prepare"),
            approvePayroll: can(u, "payroll.approve"),
            exportPayroll: can(u, "payroll.export"),
            managePayroll: can(u, "payroll.manage"),
            viewReports: can(u, "finance.manage"),
          },
        };
      }),

    adminExpenses: (q = {}) =>
      run(() => {
        const u = currentUser();
        if (!can(u, "expenses.view") && !can(u, "expenses.submit"))
          throw new ApiError("permission_denied", "Your role can't see expenses");
        raiseRecurring();
        return expenses
          .filter((e) => can(u, "expenses.view") || e.submittedBy === u.id)
          .filter(
            (e) =>
              (!q.status || e.status === q.status) &&
              (!q.branchId || e.branchScopeId === q.branchId),
          )
          .sort(
            (a, b) => b.incurredOn.localeCompare(a.incurredOn) || b.number.localeCompare(a.number),
          )
          .map((e) => expenseView(e, u));
      }),

    submitExpense: (input) =>
      idempotent("finance.submitExpense", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "expenses.submit", "submit expenses");
        const errors = validateExpenseDraft(
          { ...input, description: input.description ?? "" },
          today(),
        );
        if (input.branchScopeId && !world.branches.some((b) => b.scopeId === input.branchScopeId))
          errors.branchScopeId = "Unknown branch.";
        if (input.categoryId && !category(input.categoryId))
          errors.categoryId = "Unknown category.";
        if (input.payee?.kind === "vendor" && !vendor(input.payee.vendorId))
          errors.payee = "Unknown vendor.";
        if (input.payee?.kind === "staff" && !person(input.payee.staffId))
          errors.payee = "Unknown staff member.";
        const details = Object.entries(errors).map(([field, message]) => ({ field, message }));
        if (details.length) throw invalid(details[0]!.message, details);
        const e = createExpense({ ...input, submittedBy: u.id, submittedAt: nowIso() });
        audit({
          action: "expense.submitted",
          target: { type: "expense", id: e.id, label: e.number },
          after: e,
          idempotencyKey: input.idempotencyKey,
        });
        return expenseView(e, u);
      }),

    decideExpenses: ({ expenseIds, approve, note, idempotencyKey }) =>
      idempotent("finance.decideExpenses", idempotencyKey, () => {
        const u = currentUser();
        need(u, "expenses.approve", "approve expenses");
        if (!approve && (note ?? "").trim().length < 3)
          throw invalid("Say why it's rejected — the submitter sees this note");
        return bulk(expenseIds, (id) => {
          const e = expenses.find((x) => x.id === id);
          if (!e) throw notFound("Expense");
          const blocker = expenseDecisionBlocker({
            expense: e,
            approverUserId: u.id,
            payeeUserId: payeeUserId(e.payee),
            canApprove: true,
            canApproveLarge: can(u, "expenses.approve_large"),
          });
          if (blocker) throw new Error(blocker);
          const before = { status: e.status };
          e.status = approve ? "approved" : "rejected";
          e.decidedBy = u.id;
          e.decidedAt = nowIso();
          e.decisionNote = note?.trim() || null;
          if (approve) postAccrual(e, e.decidedAt, u.id);
          audit({
            action: "expense.decided",
            target: { type: "expense", id: e.id, label: e.number },
            before,
            after: { status: e.status },
            reason: e.decisionNote,
            idempotencyKey,
          });
        });
      }),

    payExpenses: ({ expenseIds, idempotencyKey }) =>
      idempotent("finance.payExpenses", idempotencyKey, () => {
        const u = currentUser();
        need(u, "expenses.pay", "pay expenses");
        return bulk(expenseIds, (id) => {
          const e = expenses.find((x) => x.id === id);
          if (!e) throw notFound("Expense");
          if (e.status !== "approved") throw new Error("Only approved expenses can be paid");
          if (payeeUserId(e.payee) === u.id)
            throw new Error("You can't pay your own reimbursement");
          e.status = "paid";
          e.paidBy = u.id;
          e.paidAt = nowIso();
          postPayment(e, e.paidAt, u.id);
          audit({
            action: "expense.paid",
            target: { type: "expense", id: e.id, label: e.number },
            before: { status: "approved" },
            after: { status: "paid" },
            idempotencyKey,
          });
        });
      }),

    saveVendor: (input) =>
      idempotent("finance.saveVendor", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "expenses.manage", "manage vendors");
        const name = input.name.trim();
        if (name.length < 2)
          throw invalid("Enter the vendor's name", [
            { field: "name", message: "At least 2 characters." },
          ]);
        const trn = input.taxNumber?.replace(/\s+/g, "") || null;
        if (trn && !/^\d{15}$/.test(trn))
          throw invalid("A TRN / VAT number is 15 digits", [
            { field: "taxNumber", message: "15 digits." },
          ]);
        if (input.defaultCategoryId && !category(input.defaultCategoryId))
          throw invalid("Unknown category");
        const existing = input.id ? vendors.find((v) => v.id === input.id) : undefined;
        if (input.id && !existing) throw notFound("Vendor");
        const before = existing ? { ...existing } : null;
        const v: Vendor = existing ?? {
          id: nid("ven"),
          name,
          taxNumber: trn,
          defaultCategoryId: null,
          archived: false,
        };
        Object.assign(v, {
          name,
          taxNumber: trn,
          defaultCategoryId: input.defaultCategoryId,
          archived: input.archived ?? v.archived,
        });
        if (!existing) vendors.push(v);
        audit({
          action: "vendor.saved",
          target: { type: "vendor", id: v.id, label: v.name },
          before,
          after: v,
          idempotencyKey: input.idempotencyKey,
        });
        return vendorView(v);
      }),

    saveExpenseCategory: (input) =>
      idempotent("finance.saveExpenseCategory", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "expenses.manage", "manage categories");
        const existing = input.id ? categories.find((c) => c.id === input.id) : undefined;
        if (input.id && !existing) throw notFound("Category");
        if (input.name.trim().length < 2)
          throw invalid("Name the category", [
            { field: "name", message: "At least 2 characters." },
          ]);
        // The ledger code is immutable once used — postings already name it.
        const code = existing?.code ?? input.code.trim();
        if (!EXPENSE_CATEGORY_CODE.test(code))
          throw invalid("Codes are lowercase letters and _", [
            { field: "code", message: "e.g. pool_chemicals" },
          ]);
        if (!existing && categories.some((c) => c.code === code))
          throw invalid("That code is taken", [{ field: "code", message: "Taken." }]);
        const c: ExpenseCategory = existing ?? {
          id: `exc_${code}` as ExpenseCategoryId,
          name: "",
          code,
          vatReclaimable: true,
          archived: false,
        };
        Object.assign(c, {
          name: input.name.trim(),
          vatReclaimable: input.vatReclaimable,
          archived: input.archived ?? c.archived,
        });
        if (!existing) categories.push(c);
        audit({
          action: "settings.updated",
          target: { type: "settings", id: c.id, label: `Expense category ${c.name}` },
          after: c,
          idempotencyKey: input.idempotencyKey,
        });
        return c;
      }),

    recurringExpenses: () =>
      run(() => {
        need(currentUser(), "expenses.view", "see recurring expenses");
        raiseRecurring();
        return recurring.map(recurringView);
      }),

    saveRecurringExpense: (input) =>
      idempotent("finance.saveRecurringExpense", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "expenses.manage", "manage recurring expenses");
        const errors = validateExpenseDraft(
          {
            ...input,
            incurredOn: input.startsOn,
            receipt: { fileId: "contract", name: "contract", contentType: null, sizeBytes: null },
          },
          "9999-12-31",
        );
        if (input.endsOn && input.endsOn < input.startsOn) errors.endsOn = "Ends before it starts.";
        const details = Object.entries(errors).map(([field, message]) => ({ field, message }));
        if (details.length) throw invalid(details[0]!.message, details);
        const existing = input.id ? recurring.find((r) => r.id === input.id) : undefined;
        if (input.id && !existing) throw notFound("Recurring expense");
        const r: RecurringExpense = existing ?? {
          id: nid("rex"),
          branchScopeId: input.branchScopeId,
          categoryId: input.categoryId,
          payee: input.payee,
          description: "",
          currency,
          totalMinor: 0,
          vatRateBps: 0,
          cadence: input.cadence,
          startsOn: input.startsOn,
          endsOn: null,
          generated: 0,
          active: true,
          createdBy: u.id,
        };
        // Past occurrences are history: an edit changes future ones only (the schedule is kept).
        Object.assign(r, {
          branchScopeId: input.branchScopeId,
          categoryId: input.categoryId,
          payee: input.payee,
          description: input.description.trim(),
          totalMinor: input.totalMinor,
          vatRateBps: input.vatRateBps,
          endsOn: input.endsOn,
          active: input.active ?? r.active,
          ...(existing ? {} : { cadence: input.cadence, startsOn: input.startsOn }),
        });
        if (!existing) recurring.push(r);
        audit({
          action: "settings.updated",
          target: { type: "settings", id: r.id, label: `Recurring ${r.description}` },
          after: r,
          idempotencyKey: input.idempotencyKey,
        });
        raiseRecurring();
        return recurringView(r);
      }),

    payProfiles: () =>
      run(() => {
        need(currentUser(), "payroll.view", "see payroll");
        return profiles.map(profileView);
      }),

    savePayProfile: (input) =>
      idempotent("finance.savePayProfile", input.idempotencyKey, () => {
        const u = currentUser();
        need(u, "payroll.manage", "manage pay profiles");
        if (!person(input.staffId))
          throw invalid("Unknown staff member", [
            { field: "staffId", message: "Pick a staff member." },
          ]);
        if (!world.branches.some((b) => b.scopeId === input.branchScopeId))
          throw invalid("Unknown branch");
        const existing = input.id
          ? profiles.find((p) => p.id === input.id)
          : profiles.find((p) => p.staffId === input.staffId);
        if (input.id && !existing) throw notFound("Pay profile");
        const bankIn =
          input.bank === undefined
            ? (existing?.bank ?? null)
            : input.bank === null
              ? null
              : {
                  ...input.bank,
                  iban: normalizeIban(input.bank.iban),
                  accountName: input.bank.accountName.trim(),
                  bankName: input.bank.bankName.trim(),
                };
        const wps =
          input.wpsPersonId === undefined
            ? (existing?.wpsPersonId ?? null)
            : input.wpsPersonId?.trim() || null;
        const next = {
          staffId: input.staffId,
          branchScopeId: input.branchScopeId,
          currency,
          startsOn: input.startsOn,
          endsOn: input.endsOn,
          salaryMonthlyMinor: input.salaryMonthlyMinor,
          allowances: input.allowances.filter((a) => a.label.trim() && a.monthlyMinor > 0),
          perSessionMinor: input.perSessionMinor,
          perMatchMinor: input.perMatchMinor,
          assistantRateBps: input.assistantRateBps,
          commissionBps: input.commissionBps,
          bank: bankIn,
          wpsPersonId: wps,
        };
        const errors = validatePayProfile(next);
        const details = Object.entries(errors).map(([field, message]) => ({ field, message }));
        if (details.length) throw invalid(details[0]!.message, details);
        // Audit carries the masked view only — bank details never enter the log in clear.
        const before = existing ? profileView(existing) : null;
        const p: PayProfile = existing ?? { ...next, id: nid("ppf"), active: true };
        Object.assign(p, next, { active: input.active ?? p.active });
        if (!existing) profiles.push(p);
        const after = profileView(p);
        audit({
          action: "pay_profile.saved",
          target: { type: "pay_profile", id: p.id, label: after.staff.name },
          before,
          after,
          idempotencyKey: input.idempotencyKey,
        });
        return after;
      }),

    payrollPreview: ({ month }) =>
      run(() => {
        need(currentUser(), "payroll.view", "see payroll");
        monthOk(month);
        return slipsFor(month, []).map((s) => slipView(s, null));
      }),

    payRuns: () =>
      run(() => {
        need(currentUser(), "payroll.view", "see payroll");
        return [...runs].sort((a, b) => b.period.start.localeCompare(a.period.start)).map(summary);
      }),

    payRun: (id) =>
      run(() => {
        const u = currentUser();
        need(u, "payroll.view", "see payroll");
        const r = runOr404(id);
        if (r.status === "draft") recalc(r);
        return runView(r, u);
      }),

    preparePayRun: ({ month, idempotencyKey }) =>
      idempotent("finance.preparePayRun", idempotencyKey, () => {
        const u = currentUser();
        need(u, "payroll.prepare", "prepare payroll");
        monthOk(month);
        const existing = runs.find((r) => r.period.start.slice(0, 7) === month);
        if (existing && existing.status !== "draft")
          throw bad(`${existing.number} is already ${existing.status}`);
        const r: PayRun = existing ?? {
          id: nid("prn"),
          number: `PR-${month}`,
          period: monthPeriod(month),
          currency,
          status: "draft",
          payslips: [],
          preparedBy: u.id,
          preparedAt: nowIso(),
          approvedBy: null,
          approvedAt: null,
          exportedBy: null,
          exportedAt: null,
          paidBy: null,
          paidAt: null,
        };
        r.preparedBy = u.id;
        r.preparedAt = nowIso();
        recalc(r);
        if (!existing) runs.push(r);
        audit({
          action: "pay_run.prepared",
          target: { type: "pay_run", id: r.id, label: r.number },
          after: summary(r),
          idempotencyKey,
        });
        return runView(r, u);
      }),

    addPayAdjustment: ({ runId, staffId, kind, label, amountMinor, idempotencyKey }) =>
      idempotent("finance.addPayAdjustment", idempotencyKey, () => {
        const u = currentUser();
        need(u, "payroll.prepare", "adjust payroll");
        const r = runOr404(runId);
        if (r.status !== "draft") throw bad("Only a draft run can be adjusted");
        if (!r.payslips.some((s) => s.staffId === staffId))
          throw invalid("That person isn't on this run");
        if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
          throw invalid("Enter a positive amount", [
            { field: "amountMinor", message: "A positive amount." },
          ]);
        if (label.trim().length < 3)
          throw invalid("Describe the adjustment", [
            { field: "label", message: "At least 3 characters." },
          ]);
        const list = adjustments.get(r.id) ?? [];
        list.push({
          id: nid("pad") as PayAdjustmentId,
          staffId,
          kind,
          label: label.trim(),
          amountMinor,
          addedBy: u.id,
          addedAt: nowIso(),
        });
        adjustments.set(r.id, list);
        recalc(r);
        audit({
          action: "pay_run.prepared",
          target: { type: "pay_run", id: r.id, label: r.number },
          after: { adjustment: { staffId, kind, label, amountMinor } },
          reason: label.trim(),
          idempotencyKey,
        });
        return runView(r, u);
      }),

    removePayAdjustment: ({ runId, adjustmentId, idempotencyKey }) =>
      idempotent("finance.removePayAdjustment", idempotencyKey, () => {
        const u = currentUser();
        need(u, "payroll.prepare", "adjust payroll");
        const r = runOr404(runId);
        if (r.status !== "draft") throw bad("Only a draft run can be adjusted");
        const list = adjustments.get(r.id) ?? [];
        if (!list.some((a) => a.id === adjustmentId)) throw notFound("Adjustment");
        adjustments.set(
          r.id,
          list.filter((a) => a.id !== adjustmentId),
        );
        recalc(r);
        return runView(r, u);
      }),

    approvePayRun: ({ runId, idempotencyKey }) =>
      idempotent("finance.approvePayRun", idempotencyKey, () => {
        const u = currentUser();
        need(u, "payroll.approve", "approve payroll");
        const r = runOr404(runId);
        if (r.status === "draft") recalc(r);
        const blocker = payRunApprovalBlocker({ run: r, approverUserId: u.id, canApprove: true });
        if (blocker) throw bad(blocker);
        r.status = "approved";
        r.approvedBy = u.id;
        r.approvedAt = nowIso();
        postRun(r, "payroll_accrued", r.approvedAt, u.id);
        audit({
          action: "pay_run.approved",
          target: { type: "pay_run", id: r.id, label: r.number },
          before: { status: "draft" },
          after: { status: "approved" },
          idempotencyKey,
        });
        return runView(r, u);
      }),

    exportPayRun: ({ runId, format, idempotencyKey }) =>
      idempotent("finance.exportPayRun", idempotencyKey, () => {
        const u = currentUser();
        need(u, "payroll.export", "export payroll");
        const r = runOr404(runId);
        if (r.status !== "approved" && r.status !== "exported")
          throw bad("Approve the run before exporting it");
        let file;
        if (format === "wps_sif") {
          const problems = wpsIssues(r);
          if (problems.length) throw bad(`WPS file not ready: ${problems.join("; ")}`);
          file = {
            filename: `${WPS_EMPLOYER.employerId}${r.period.start.slice(0, 7).replace("-", "")}.SIF`,
            contentType: "text/plain",
            content: wpsSif(wpsFileOf(r)),
          };
        } else {
          const missing = missingBank(r);
          if (missing.length) throw bad(`Add bank details for ${missing.join(", ")}`);
          file = {
            filename: `payroll-${r.number}.csv`,
            contentType: "text/csv",
            content: bankTransferCsv(
              r.payslips
                .filter((s) => s.netMinor > 0)
                .map((s) => {
                  const b = profiles.find((p) => p.staffId === s.staffId)!.bank!;
                  return {
                    name: b.accountName,
                    iban: b.iban,
                    bankName: b.bankName,
                    amountMinor: s.netMinor,
                    currency: s.currency,
                    reference: `${r.number} ${personRef(s.staffId).name}`,
                  };
                }),
            ),
          };
        }
        if (r.status === "approved") {
          r.status = "exported";
          r.exportedBy = u.id;
          r.exportedAt = nowIso();
        }
        // Who exported which people's bank details — never the values themselves.
        audit({
          action: "pay_run.exported",
          target: { type: "pay_run", id: r.id, label: r.number },
          after: {
            format,
            filename: file.filename,
            people: r.payslips.filter((s) => s.netMinor > 0).length,
          },
          idempotencyKey,
        });
        return file;
      }),

    markPayRunPaid: ({ runId, idempotencyKey }) =>
      idempotent("finance.markPayRunPaid", idempotencyKey, () => {
        const u = currentUser();
        need(u, "payroll.export", "mark payroll paid");
        const r = runOr404(runId);
        if (r.status !== "exported")
          throw bad("Export the bank file first, then mark it paid once the bank confirms");
        r.status = "paid";
        r.paidBy = u.id;
        r.paidAt = nowIso();
        postRun(r, "payroll_paid", r.paidAt, u.id);
        audit({
          action: "pay_run.paid",
          target: { type: "pay_run", id: r.id, label: r.number },
          before: { status: "exported" },
          after: { status: "paid" },
          idempotencyKey,
        });
        return runView(r, u);
      }),

    financeOverview: ({ from, to, branchId }) =>
      run(() => {
        need(currentUser(), "finance.manage", "see finance reports");
        if (!from || !to || from > to) throw invalid("Pick a valid period");
        ledger.sync();
        raiseRecurring();
        const txns = ledger.txns();
        const report = profitAndLoss(txns, {
          from,
          to,
          currency,
          branchOf: branchOfInvoice(),
          branchId: branchId ?? null,
        });
        const tb = trialBalance(txns, currency);
        const sumWhere = (pred: (acc: string) => boolean) =>
          [...tb.entries()].filter(([a]) => pred(a)).reduce((s, [, v]) => s + v, 0);
        return {
          report,
          branchNames: Object.fromEntries(world.branches.map((b) => [b.scopeId, b.name])),
          ledgerBalanced: [...trialBalance(txns).values()].reduce((s, v) => s + v, 0) === 0,
          transactions: txns.length,
          payables: m(-sumWhere((a) => a.startsWith("payable:"))),
          wagesPayable: m(-sumWhere((a) => a.startsWith("wages_payable:"))),
          vatInput: m(sumWhere((a) => a === "vat_input")),
          pendingApproval: expenses.filter((e) => e.status === "submitted").length,
          awaitingPayment: expenses.filter((e) => e.status === "approved").length,
        };
      }),
  };

  return {
    methods,
    /** Test hooks. */
    expenses: () => expenses as readonly Expense[],
    runs: () => runs as readonly PayRun[],
    profiles: () => profiles as readonly PayProfile[],
    raiseRecurring,
    ids: {
      expense: (n: string) => expenses.find((e) => e.number === n)?.id as ExpenseId | undefined,
    },
  };
}

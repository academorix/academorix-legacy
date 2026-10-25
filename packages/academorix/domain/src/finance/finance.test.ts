import { describe, expect, it } from "vitest";

import { postTransaction, trialBalance, type LedgerTransaction } from "../commerce/ledger";
import type { CoachAssignment } from "../people";
import type { ScheduledEvent } from "../schedule";
import {
  bankTransferCsv,
  calculatePayslip,
  csvCell,
  deliveredSessions,
  dueOccurrences,
  employedDays,
  expenseAccrualEntries,
  expenseDecisionBlocker,
  expensePaymentEntries,
  expenseVat,
  formatMinorPlain,
  isValidIban,
  maskIban,
  monthPeriod,
  nextOccurrence,
  payRunApprovalBlocker,
  payrollAccrualEntries,
  payrollCostByBranch,
  payrollPaymentEntries,
  payslipsByBranch,
  profitAndLoss,
  validateExpenseDraft,
  validatePayProfile,
  vatReclaim,
  wpsProblems,
  wpsSif,
  type DeliveredSession,
  type Expense,
  type PayProfile,
  type Payslip,
} from "./index";

const IBAN = "AE070331234567890123456"; // valid mod-97 test IBAN
const SEPT = monthPeriod("2026-09");

let n = 0;
const txn = (
  kind: LedgerTransaction["kind"],
  entries: Parameters<typeof postTransaction>[0]["entries"],
  at = "2026-09-10T10:00:00.000Z",
  costCentre: string | null = "scp_marina",
) =>
  postTransaction({
    id: `ltx_${++n}`,
    at,
    kind,
    memo: kind,
    entries,
    ref: null,
    actorUserId: null,
    costCentre,
  });

const sumsToZero = (txns: readonly LedgerTransaction[]) =>
  [...trialBalance(txns).values()].reduce((s, v) => s + v, 0);

// --- expenses --------------------------------------------------------------------------------

const expense = (over: Partial<Expense> = {}): Expense => ({
  id: "exp_1",
  number: "EXP-0001",
  branchScopeId: "scp_marina",
  categoryId: "exc_rent",
  payee: { kind: "vendor", vendorId: "ven_landlord" },
  description: "September rent",
  incurredOn: "2026-09-01",
  currency: "AED",
  netMinor: 2_000_000,
  vatMinor: 100_000,
  vatRateBps: 500,
  vatReclaimable: true,
  totalMinor: 2_100_000,
  receipt: { fileId: "fil_1", name: "rent.pdf", contentType: "application/pdf", sizeBytes: 1000 },
  status: "submitted",
  submittedBy: "usr_finance",
  submittedAt: "2026-09-01T08:00:00.000Z",
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  paidBy: null,
  paidAt: null,
  recurringId: null,
  ...over,
});

describe("expense VAT", () => {
  it("splits a VAT-inclusive total so the parts sum back", () => {
    expect(expenseVat(105_00, 500)).toEqual({ netMinor: 100_00, vatMinor: 5_00 });
    const odd = expenseVat(33_33, 1_500);
    expect(odd.netMinor + odd.vatMinor).toBe(33_33);
    expect(expenseVat(1_000, 0)).toEqual({ netMinor: 1_000, vatMinor: 0 });
  });

  it("reclaims input VAT only with a tax invoice from a registered supplier on an eligible category", () => {
    const receipt = expense().receipt;
    const ok = {
      vatMinor: 500,
      category: { vatReclaimable: true },
      vendor: { taxNumber: "100123456700003" },
      receipt,
    };
    expect(vatReclaim(ok).reclaimable).toBe(true);
    expect(vatReclaim({ ...ok, receipt: null }).reclaimable).toBe(false);
    expect(vatReclaim({ ...ok, vendor: { taxNumber: null } }).reason).toMatch(
      /isn't VAT-registered/,
    );
    expect(vatReclaim({ ...ok, category: { vatReclaimable: false } }).reclaimable).toBe(false);
    expect(vatReclaim({ ...ok, vatMinor: 0 }).reclaimable).toBe(false);
  });
});

describe("expense validation", () => {
  const draft = {
    branchScopeId: "scp_marina",
    categoryId: "exc_rent",
    payee: { kind: "vendor" as const, vendorId: "ven_x" as const },
    description: "Cones",
    incurredOn: "2026-09-01",
    totalMinor: 5_000,
    vatRateBps: 500,
    receipt: null,
  };
  it("accepts a small expense without a receipt", () => {
    expect(validateExpenseDraft(draft, "2026-09-28")).toEqual({});
  });
  it("needs a receipt above the limit, a positive amount and a past date", () => {
    expect(
      validateExpenseDraft({ ...draft, totalMinor: 50_000 }, "2026-09-28").receipt,
    ).toBeDefined();
    expect(
      validateExpenseDraft({ ...draft, totalMinor: 0 }, "2026-09-28").totalMinor,
    ).toBeDefined();
    expect(
      validateExpenseDraft({ ...draft, incurredOn: "2026-10-01" }, "2026-09-28").incurredOn,
    ).toBeDefined();
    expect(
      validateExpenseDraft({ ...draft, branchScopeId: null }, "2026-09-28").branchScopeId,
    ).toBeDefined();
  });
});

describe("expense approval rules", () => {
  const base = {
    approverUserId: "usr_owner",
    payeeUserId: null,
    canApprove: true,
    canApproveLarge: true,
  };
  it("never lets the submitter approve their own expense", () => {
    expect(
      expenseDecisionBlocker({ ...base, expense: expense(), approverUserId: "usr_finance" }),
    ).toMatch(/someone else/);
  });
  it("never lets staff approve their own reimbursement", () => {
    const e = expense({ payee: { kind: "staff", staffId: "stf_coach" }, submittedBy: "usr_desk" });
    expect(
      expenseDecisionBlocker({
        ...base,
        expense: e,
        approverUserId: "usr_coach",
        payeeUserId: "usr_coach",
      }),
    ).toMatch(/own reimbursement/);
  });
  it("sends expenses over the threshold to an owner or admin", () => {
    const big = expense({ totalMinor: 2_100_000 });
    expect(expenseDecisionBlocker({ ...base, expense: big, canApproveLarge: false })).toMatch(
      /threshold/,
    );
    expect(
      expenseDecisionBlocker({
        ...base,
        expense: expense({ totalMinor: 400_000, netMinor: 380_952, vatMinor: 19_048 }),
        canApproveLarge: false,
      }),
    ).toBeNull();
    expect(expenseDecisionBlocker({ ...base, expense: big })).toBeNull();
  });
  it("needs the approve permission and a submitted expense", () => {
    expect(expenseDecisionBlocker({ ...base, expense: expense(), canApprove: false })).toMatch(
      /role/,
    );
    expect(expenseDecisionBlocker({ ...base, expense: expense({ status: "approved" }) })).toMatch(
      /submitted/,
    );
  });
});

describe("expense ledger postings", () => {
  it("accrues expense + input VAT against the payable, then pays it from the bank — balanced", () => {
    const e = expense();
    const accrual = txn("expense_accrued", expenseAccrualEntries(e, "rent"));
    const payment = txn("expense_paid", expensePaymentEntries(e));
    const tb = trialBalance([accrual, payment]);
    expect(tb.get("expense:rent")).toBe(2_000_000);
    expect(tb.get("vat_input")).toBe(100_000);
    expect(tb.get("payable:ven_landlord")).toBe(0);
    expect(tb.get("bank")).toBe(-2_100_000);
    expect(sumsToZero([accrual, payment])).toBe(0);
  });
  it("folds VAT it can't reclaim into the expense", () => {
    const e = expense({ vatReclaimable: false, payee: { kind: "staff", staffId: "stf_1" } });
    const t = txn("expense_accrued", expenseAccrualEntries(e, "travel"));
    expect(trialBalance([t]).get("expense:travel")).toBe(2_100_000);
    expect(trialBalance([t]).has("vat_input")).toBe(false);
    expect(trialBalance([t]).get("payable:stf_1")).toBe(-2_100_000);
  });
  it("refuses net + VAT that don't add up", () => {
    expect(() => expenseAccrualEntries(expense({ totalMinor: 1 }), "rent")).toThrow(/total/);
  });
});

describe("recurring expenses", () => {
  const r = {
    startsOn: "2026-01-31",
    cadence: "monthly" as const,
    endsOn: null,
    generated: 0,
    active: true,
  };
  it("raises every missed occurrence without end-of-month drift", () => {
    const due = dueOccurrences(r, "2026-04-30");
    expect(due.map((d) => d.on)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(nextOccurrence({ ...r, generated: 4 })).toBe("2026-05-31");
  });
  it("stops at the end date and when paused", () => {
    expect(dueOccurrences({ ...r, endsOn: "2026-02-28" }, "2026-06-30")).toHaveLength(2);
    expect(dueOccurrences({ ...r, active: false }, "2026-06-30")).toEqual([]);
    expect(nextOccurrence({ ...r, endsOn: "2026-02-28", generated: 2 })).toBeNull();
    expect(dueOccurrences({ ...r, cadence: "quarterly" }, "2026-09-28").map((d) => d.on)).toEqual([
      "2026-01-31",
      "2026-04-30",
      "2026-07-31",
    ]);
  });
});

// --- payroll ------------------------------------------------------------------------------------

const ev = (id: string, day: string, over: Partial<ScheduledEvent> = {}): ScheduledEvent => ({
  id: `evt_${id}` as const,
  kind: "training",
  status: "scheduled",
  teamId: "tea_u10",
  branchScopeId: "scp_marina",
  sportKey: "football",
  title: "Training",
  startsAt: `${day}T16:00:00.000Z`,
  endsAt: `${day}T17:30:00.000Z`,
  meetAt: null,
  venue: "Pitch 1",
  opponent: null,
  homeAway: null,
  notes: null,
  cancelReason: null,
  result: null,
  ...over,
});

const assignments: CoachAssignment[] = [
  {
    staffId: "stf_coach",
    teamId: "tea_u10",
    role: "head_coach",
    startedOn: "2026-01-01",
    endedOn: null,
  },
  {
    staffId: "stf_coach",
    teamId: "tea_u12",
    role: "assistant",
    startedOn: "2026-09-15",
    endedOn: null,
  },
];

const events: ScheduledEvent[] = [
  ev("a", "2026-09-02", { status: "completed" }), // delivered (completed)
  ev("b", "2026-09-04"), // delivered (register submitted)
  ev("c", "2026-09-06", { kind: "match", status: "completed" }), // match
  ev("d", "2026-09-08", { status: "cancelled" }), // cancelled — never paid
  ev("e", "2026-09-10"), // finished, no register — unconfirmed
  ev("f", "2026-09-20", { teamId: "tea_u12", status: "completed" }), // assistant
  ev("g", "2026-09-12", { teamId: "tea_u12", status: "completed" }), // before the assistant assignment
  ev("h", "2026-09-29", { status: "completed" }), // after `now`
  ev("i", "2026-08-30", { status: "completed" }), // previous period
  ev("j", "2026-09-14", { kind: "private_session", status: "completed" }), // commission instead
];
const sheets = new Map([
  ["evt_b", { state: "submitted" as const }],
  ["evt_e", { state: "draft" as const }],
]);

const profile = (over: Partial<PayProfile> = {}): PayProfile => ({
  id: "ppf_1",
  staffId: "stf_coach",
  branchScopeId: "scp_marina",
  currency: "AED",
  startsOn: "2025-01-01",
  endsOn: null,
  salaryMonthlyMinor: 0,
  allowances: [],
  perSessionMinor: 150_00,
  perMatchMinor: 250_00,
  assistantRateBps: 6_000,
  commissionBps: 0,
  bank: { bankName: "Emirates NBD", accountName: "Coach", iban: IBAN, routingCode: "302620122" },
  wpsPersonId: "10020030040050",
  active: true,
  ...over,
});

describe("delivered sessions", () => {
  const got = deliveredSessions({
    staffId: "stf_coach",
    period: SEPT,
    now: "2026-09-28T12:00:00.000Z",
    events,
    assignments,
    attendance: (id) => sheets.get(id),
  });
  it("pays completed or registered sessions the coach was assigned to, in the period, already over", () => {
    expect(got.delivered.map((d) => d.eventId)).toEqual(["evt_a", "evt_b", "evt_c", "evt_f"]);
    expect(got.delivered.find((d) => d.eventId === "evt_b")?.evidence).toBe("register");
    expect(got.delivered.find((d) => d.eventId === "evt_f")?.role).toBe("assistant");
  });
  it("holds back finished sessions with no submitted register", () => {
    expect(got.unconfirmed.map((d) => d.eventId)).toEqual(["evt_e"]);
  });
});

describe("payslip calculation", () => {
  const { delivered, unconfirmed } = deliveredSessions({
    staffId: "stf_coach",
    period: SEPT,
    now: "2026-09-28T12:00:00.000Z",
    events,
    assignments,
    attendance: (id) => sheets.get(id),
  });

  it("pays per delivered session, per match, and assistants at their rate", () => {
    const s = calculatePayslip({
      profile: profile(),
      period: SEPT,
      delivered,
      unconfirmed,
      sales: [],
      adjustments: [],
    });
    const byLabel = Object.fromEntries(s.lines.map((l) => [l.label, l]));
    expect(byLabel.Sessions).toMatchObject({ quantity: 2, rateMinor: 150_00, amountMinor: 300_00 });
    expect(byLabel["Sessions (assistant)"]).toMatchObject({
      quantity: 1,
      rateMinor: 90_00,
      amountMinor: 90_00,
    });
    expect(byLabel.Matches).toMatchObject({ quantity: 1, amountMinor: 250_00 });
    expect(s.grossMinor).toBe(640_00);
    expect(s.netMinor).toBe(640_00);
    expect(s.fixedMinor).toBe(0);
    expect(s.variableMinor).toBe(640_00);
    expect(s.unconfirmedSessions).toBe(1);
    expect(s.warnings.join()).toMatch(/without a submitted register/);
  });

  it("pro-rates salary and allowances by employed days, adds commission and adjustments", () => {
    const s = calculatePayslip({
      profile: profile({
        startsOn: "2026-09-16",
        salaryMonthlyMinor: 9_000_00,
        allowances: [{ label: "Housing", monthlyMinor: 3_000_00 }],
        perSessionMinor: 0,
        perMatchMinor: null,
        commissionBps: 2_000,
      }),
      period: SEPT,
      delivered,
      sales: [
        {
          id: "pss_1",
          staffId: "stf_coach",
          branchScopeId: "scp_marina",
          deliveredOn: "2026-09-20",
          netMinor: 400_00,
          currency: "AED",
          label: "1:1",
        },
        {
          id: "pss_2",
          staffId: "stf_coach",
          branchScopeId: "scp_marina",
          deliveredOn: "2026-08-20",
          netMinor: 999_00,
          currency: "AED",
          label: "old",
        },
        {
          id: "pss_3",
          staffId: "stf_other",
          branchScopeId: "scp_marina",
          deliveredOn: "2026-09-20",
          netMinor: 999_00,
          currency: "AED",
          label: "other",
        },
      ],
      adjustments: [
        {
          id: "pad_1",
          staffId: "stf_coach",
          kind: "bonus",
          label: "Tournament bonus",
          amountMinor: 500_00,
          addedBy: "usr_f",
          addedAt: "",
        },
        {
          id: "pad_2",
          staffId: "stf_coach",
          kind: "advance_recovery",
          label: "Advance",
          amountMinor: 1_000_00,
          addedBy: "usr_f",
          addedAt: "",
        },
      ],
    });
    expect(employedDays({ startsOn: "2026-09-16", endsOn: null }, SEPT)).toBe(15);
    expect(s.lines.find((l) => l.kind === "salary")?.amountMinor).toBe(4_500_00);
    expect(s.lines.find((l) => l.kind === "allowance")?.amountMinor).toBe(1_500_00);
    expect(s.lines.find((l) => l.kind === "commission")).toMatchObject({
      quantity: 1,
      amountMinor: 80_00,
    });
    expect(s.lines.some((l) => l.kind === "sessions")).toBe(false);
    expect(s.grossMinor).toBe(4_500_00 + 1_500_00 + 80_00 + 500_00);
    expect(s.deductionsMinor).toBe(1_000_00);
    expect(s.netMinor).toBe(s.grossMinor - 1_000_00);
    expect(s.fixedMinor).toBe(6_000_00);
  });

  it("flags negative net pay and missing bank details", () => {
    const s = calculatePayslip({
      profile: profile({ bank: null }),
      period: SEPT,
      delivered: [],
      sales: [],
      adjustments: [
        {
          id: "pad_x",
          staffId: "stf_coach",
          kind: "deduction",
          label: "Fine",
          amountMinor: 10_00,
          addedBy: "usr_f",
          addedAt: "",
        },
      ],
    });
    expect(s.netMinor).toBe(-10_00);
    expect(s.warnings.join()).toMatch(/negative/);
  });

  it("validates profiles (IBAN, routing, MOL id, at least one pay model)", () => {
    const { id: _id, active: _a, ...p } = profile();
    expect(validatePayProfile(p)).toEqual({});
    expect(
      validatePayProfile({ ...p, perSessionMinor: 0, perMatchMinor: null }).salaryMonthlyMinor,
    ).toBeDefined();
    expect(
      validatePayProfile({ ...p, bank: { ...p.bank!, iban: "AE070331234567890123457" } }).iban,
    ).toBeDefined();
    expect(validatePayProfile({ ...p, wpsPersonId: "123" }).wpsPersonId).toBeDefined();
  });
});

describe("pay run approval and ledger", () => {
  const slip = (
    staffId: `stf_${string}`,
    branch: `scp_${string}`,
    gross: number,
    ded = 0,
  ): Payslip => ({
    staffId,
    branchScopeId: branch,
    currency: "AED",
    period: SEPT,
    lines: [],
    grossMinor: gross,
    deductionsMinor: ded,
    netMinor: gross - ded,
    fixedMinor: gross,
    variableMinor: 0,
    employedDays: 30,
    periodDays: 30,
    unconfirmedSessions: 0,
    warnings: [],
  });
  const run = {
    status: "draft" as const,
    preparedBy: "usr_finance" as const,
    payslips: [slip("stf_a", "scp_marina", 5_000_00, 200_00)],
  };

  it("is four-eyes: the preparer can't approve, only an approver role can", () => {
    expect(payRunApprovalBlocker({ run, approverUserId: "usr_finance", canApprove: true })).toMatch(
      /someone else/,
    );
    expect(payRunApprovalBlocker({ run, approverUserId: "usr_owner", canApprove: false })).toMatch(
      /owner or admin/,
    );
    expect(
      payRunApprovalBlocker({ run, approverUserId: "usr_owner", canApprove: true }),
    ).toBeNull();
    expect(
      payRunApprovalBlocker({
        run: { ...run, status: "approved" },
        approverUserId: "usr_owner",
        canApprove: true,
      }),
    ).toMatch(/draft/);
    expect(
      payRunApprovalBlocker({
        run: { ...run, payslips: [slip("stf_a", "scp_marina", 10, 20)] },
        approverUserId: "usr_owner",
        canApprove: true,
      }),
    ).toMatch(/negative/);
  });

  it("accrues gross against net payable + withholdings, pays net from the bank — the ledger nets to zero", () => {
    const slips = [
      slip("stf_a", "scp_marina", 5_000_00, 200_00),
      slip("stf_b", "scp_marina", 3_000_00),
    ];
    const accrual = txn("payroll_accrued", payrollAccrualEntries(slips, "AED"));
    const pay = txn("payroll_paid", payrollPaymentEntries(slips, "AED"));
    const tb = trialBalance([accrual, pay]);
    expect(tb.get("payroll_expense")).toBe(8_000_00);
    expect(tb.get("payroll_withholdings")).toBe(-200_00);
    expect(tb.get("wages_payable:stf_a")).toBe(0);
    expect(tb.get("bank")).toBe(-7_800_00);
    expect(sumsToZero([accrual, pay])).toBe(0);
  });
});

// --- cost allocation by branch (2.58) ------------------------------------------------------------

describe("payroll cost allocation per delivered session", () => {
  const session = (i: number, branch?: string): DeliveredSession => ({
    eventId: `evt_${i}` as never,
    teamId: "tea_u10" as never,
    kind: "training",
    on: "2026-09-10",
    role: "head_coach",
    evidence: "completed",
    ...(branch ? { branchScopeId: branch as never } : {}),
  });

  it("splits a coach 3:1 across two branches into two payroll_paid postings summing to net", () => {
    const s = calculatePayslip({
      profile: profile({ perSessionMinor: 100_00 }),
      period: SEPT,
      delivered: [session(1), session(2), session(3), session(4, "scp_jumeirah")],
      sales: [],
      adjustments: [
        {
          id: "pad_f",
          staffId: "stf_coach",
          kind: "deduction",
          label: "Fine",
          amountMinor: 10_00,
          addedBy: "usr_f",
          addedAt: "",
        },
      ],
    });
    expect(s.netMinor).toBe(390_00);
    expect(s.branchAllocations).toEqual([
      { branchScopeId: "scp_marina", ratio: 0.75, grossMinor: 300_00, amountMinor: 292_50 },
      { branchScopeId: "scp_jumeirah", ratio: 0.25, grossMinor: 100_00, amountMinor: 97_50 },
    ]);
    const byBranch = payslipsByBranch([s]);
    const postings = [...byBranch].map(([, slips]) =>
      txn("payroll_paid", payrollPaymentEntries(slips, "AED")),
    );
    expect(postings).toHaveLength(2);
    const accruals = [...byBranch].map(([, slips]) =>
      txn("payroll_accrued", payrollAccrualEntries(slips, "AED")),
    );
    const tb = trialBalance([...accruals, ...postings]);
    expect(tb.get("bank")).toBe(-390_00);
    expect(tb.get("payroll_expense")).toBe(400_00);
    expect(tb.get("payroll_withholdings")).toBe(-10_00);
    expect(tb.get("wages_payable:stf_coach")).toBe(0);
  });

  it("keeps a salaried coach with no sessions 100% on the profile branch", () => {
    const s = calculatePayslip({
      profile: profile({ salaryMonthlyMinor: 9_000_00, perSessionMinor: 0 }),
      period: SEPT,
      delivered: [],
      sales: [],
      adjustments: [],
    });
    expect(s.branchAllocations).toEqual([
      { branchScopeId: "scp_marina", ratio: 1, grossMinor: 9_000_00, amountMinor: 9_000_00 },
    ]);
    expect([...payslipsByBranch([s]).keys()]).toEqual(["scp_marina"]);
  });

  it("books commission to the branch the private session was sold in", () => {
    const s = calculatePayslip({
      profile: profile({ perSessionMinor: 0, commissionBps: 1_000 }),
      period: SEPT,
      delivered: [],
      sales: [
        {
          id: "pss_j" as never,
          staffId: "stf_coach",
          branchScopeId: "scp_jumeirah",
          deliveredOn: "2026-09-12",
          netMinor: 500_00,
          currency: "AED",
          label: "1:1",
        },
      ],
      adjustments: [],
    });
    expect(s.branchAllocations).toEqual([
      { branchScopeId: "scp_jumeirah", ratio: 1, grossMinor: 50_00, amountMinor: 50_00 },
    ]);
  });

  it("treats a slip without allocations (older runs) as 100% its profile branch", () => {
    const { branchAllocations: _drop, ...legacy } = calculatePayslip({
      profile: profile({ perSessionMinor: 100_00 }),
      period: SEPT,
      delivered: [session(1), session(2, "scp_jumeirah")],
      sales: [],
      adjustments: [],
    });
    expect([...payslipsByBranch([legacy]).keys()]).toEqual(["scp_marina"]);
    expect(payslipsByBranch([legacy]).get("scp_marina")?.[0]?.netMinor).toBe(200_00);
  });

  it("totals a run's cost per branch, counting a split person in each branch", () => {
    const split = calculatePayslip({
      profile: profile({ perSessionMinor: 100_00 }),
      period: SEPT,
      delivered: [session(1), session(2), session(3), session(4, "scp_jumeirah")],
      sales: [],
      adjustments: [],
    });
    const salaried = calculatePayslip({
      profile: profile({ staffId: "stf_admin", salaryMonthlyMinor: 9_000_00, perSessionMinor: 0 }),
      period: SEPT,
      delivered: [],
      sales: [],
      adjustments: [],
    });
    expect(payrollCostByBranch([split, salaried])).toEqual([
      { branchScopeId: "scp_marina", headcount: 2, grossMinor: 9_300_00, netMinor: 9_300_00 },
      { branchScopeId: "scp_jumeirah", headcount: 1, grossMinor: 100_00, netMinor: 100_00 },
    ]);
  });

  it("carries the event's branch onto the delivered session", () => {
    const got = deliveredSessions({
      staffId: "stf_coach",
      period: SEPT,
      now: "2026-09-28T12:00:00.000Z",
      events: events.map((e) => ({ ...e, branchScopeId: "scp_jumeirah" as never })),
      assignments,
      attendance: (id) => sheets.get(id),
    });
    expect(got.delivered.every((d) => d.branchScopeId === "scp_jumeirah")).toBe(true);
  });
});

// --- exports ------------------------------------------------------------------------------------

describe("bank and WPS files", () => {
  it("formats minor units without floats, 2 and 3 decimals", () => {
    expect(formatMinorPlain(123456, "AED")).toBe("1234.56");
    expect(formatMinorPlain(5, "AED")).toBe("0.05");
    expect(formatMinorPlain(1234567, "BHD")).toBe("1234.567");
    expect(formatMinorPlain(-150, "AED")).toBe("-1.50");
  });
  it("checks and masks IBANs", () => {
    expect(isValidIban(IBAN)).toBe(true);
    expect(isValidIban("AE070331234567890123450")).toBe(false);
    expect(maskIban(IBAN)).toBe("AE07 •••• 3456");
  });
  it("writes a bank CSV with neutralised formulas", () => {
    const csv = bankTransferCsv([
      {
        name: "=HYPERLINK()",
        iban: IBAN,
        bankName: "ENBD",
        amountMinor: 7_800_00,
        currency: "AED",
        reference: "PR-2026-09",
      },
    ]);
    expect(csv.split("\r\n")[1]).toBe(`'=HYPERLINK(),${IBAN},ENBD,7800.00,AED,PR-2026-09`);
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
  });
  it("writes a WPS SIF with EDR lines and a matching SCR total", () => {
    const file = {
      employerId: "1234567890123",
      employerRoutingCode: "302620122",
      createdAt: new Date("2026-09-30T07:05:00.000Z"),
      salaryMonth: "2026-09",
      reference: "PR-2026-09",
      rows: [
        {
          personId: "10020030040050",
          routingCode: "302620122",
          iban: IBAN,
          periodStart: SEPT.start,
          periodEnd: SEPT.end,
          daysInPeriod: 30,
          fixedMinor: 6_000_00,
          variableMinor: 640_00,
          daysOnLeave: 0,
        },
      ],
    };
    const lines = wpsSif(file).trim().split("\r\n");
    expect(lines[0]).toBe(
      `EDR,10020030040050,302620122,${IBAN},2026-09-01,2026-09-30,30,6000.00,640.00,0`,
    );
    expect(lines[1]).toBe(
      "SCR,1234567890123,302620122,2026-09-30,0705,092026,1,6640.00,AED,PR-2026-09",
    );
    expect(wpsProblems({ ...file, employerId: "1" })).toHaveLength(1);
    expect(() =>
      wpsSif({ ...file, rows: [{ ...file.rows[0]!, iban: "GB82WEST12345698765432" }] }),
    ).toThrow(/UAE IBAN/);
  });
});

describe("P&L from the ledger", () => {
  it("is revenue − refunds − expenses − payroll per branch and month", () => {
    const txns = [
      txn(
        "invoice_issued",
        [
          { account: "receivable:usr_p", amountMinor: 1_050_00, currency: "AED" },
          { account: "revenue", amountMinor: -1_000_00, currency: "AED" },
          { account: "vat", amountMinor: -50_00, currency: "AED" },
        ],
        "2026-09-01T08:00:00.000Z",
        null,
      ),
      txn(
        "refund_to_card",
        [
          { account: "refunds", amountMinor: 100_00, currency: "AED" },
          { account: "vat", amountMinor: 5_00, currency: "AED" },
          { account: "cash", amountMinor: -105_00, currency: "AED" },
        ],
        "2026-09-05T08:00:00.000Z",
        null,
      ),
      txn(
        "expense_accrued",
        expenseAccrualEntries(
          expense({ netMinor: 200_00, vatMinor: 10_00, totalMinor: 210_00 }),
          "rent",
        ),
        "2026-09-02T08:00:00.000Z",
        "scp_jlt",
      ),
      txn(
        "payroll_accrued",
        payrollAccrualEntries(
          [
            {
              staffId: "stf_a",
              branchScopeId: "scp_marina",
              grossMinor: 300_00,
              deductionsMinor: 0,
              netMinor: 300_00,
            } as unknown as Payslip,
          ],
          "AED",
        ),
        "2026-10-01T08:00:00.000Z",
      ),
    ];
    const r = profitAndLoss(txns, {
      from: "2026-09-01",
      to: "2026-10-31",
      currency: "AED",
      branchOf: () => "scp_marina",
    });
    expect(r.total).toEqual({
      revenueMinor: 1_000_00,
      refundsMinor: 100_00,
      expensesMinor: 200_00,
      payrollMinor: 300_00,
      netMinor: 400_00,
    });
    expect(r.branches.map((b) => [b.branchId, b.netMinor])).toEqual([
      ["scp_jlt", -200_00],
      ["scp_marina", 600_00],
    ]);
    expect(r.months.map((m) => [m.month, m.netMinor])).toEqual([
      ["2026-09", 700_00],
      ["2026-10", -300_00],
    ]);
    expect(r.expensesByCategory).toEqual([{ account: "expense:rent", amountMinor: 200_00 }]);
    expect(
      profitAndLoss(txns, {
        from: "2026-09-01",
        to: "2026-09-30",
        currency: "AED",
        branchId: "scp_jlt",
      }).total.netMinor,
    ).toBe(-200_00);
    expect(sumsToZero(txns)).toBe(0);
  });

  it("earns a deferred session lot as it is used, and its expired rest as breakage", () => {
    const lot = (kind: LedgerTransaction["kind"], account: "revenue" | "breakage", v: number) =>
      txn(kind, [
        { account: "deferred_revenue", amountMinor: v, currency: "AED", lotId: "g" },
        { account, amountMinor: -v, currency: "AED" },
      ]);
    const txns = [
      txn("invoice_issued", [
        { account: "receivable:usr_p", amountMinor: 300_00, currency: "AED" },
        { account: "revenue", amountMinor: -300_00, currency: "AED" },
      ]),
      lot("revenue_deferred", "revenue", -300_00),
      lot("revenue_recognised", "revenue", 200_00),
      lot("deferred_breakage", "breakage", 100_00),
    ];
    const r = profitAndLoss(txns, { from: "2026-09-01", to: "2026-09-30", currency: "AED" });
    expect(r.total.revenueMinor).toBe(300_00);
    expect(sumsToZero(txns)).toBe(0);
  });
});

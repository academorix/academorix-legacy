import type { HttpRoutes } from "./routes";

/*
 * Finance's slice of the method map (services/academorix/money/finance): expenses (setup, list, submit,
 * categories, recurring templates) and payroll (pay profiles, preview, runs, adjustments,
 * approval, bank / WPS export, paid). Spread into `HTTP_ROUTES` (routes.ts) — its own file so
 * parallel lanes don't edit one table. `saveVendor`, `decideExpenses` and `payExpenses` were
 * mapped earlier and stay in routes.ts. Same rules as routes.ts: the wire types are pinned to the
 * contract by services/platform/service-kit/contracts-finance.test.ts; the `owner-finance` contract scenario
 * checks the shapes against the recorded backend.
 *
 * Bank details: every read returns them masked (`AE07 •••• 3456`, MOL id `•••• 0050`); the full
 * values only come back inside `exportPayRun`'s file (payroll.export, audited server-side).
 *
 * Still on the fixture: `financeOverview` (the wire is `GET /finance/pnl`, a different shape).
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
/** Contract inputs use readonly arrays; the generated params are mutable — same fields. */
const w = <T>(v: T) => v as Writable<T>;
type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;

export const FINANCE_ROUTES: HttpRoutes = {
  financeSetup: {
    service: "finance",
    endpoint: "GET /finance/setup",
    impl: (c) => () => wire(c.enc.finance.financeSetup()),
  },

  // --- expenses -------------------------------------------------------------------------------
  adminExpenses: {
    service: "finance",
    endpoint: "GET /finance/expenses",
    impl:
      (c) =>
      async (q = {}) =>
        wire(
          (
            await c.enc.finance.expenses({
              ...(q.status ? { status: q.status } : {}),
              ...(q.branchId ? { branchId: q.branchId } : {}),
            })
          ).expenses,
        ),
  },
  submitExpense: {
    service: "finance",
    endpoint: "POST /finance/expenses",
    impl: (c) => (i) => wire(c.enc.finance.submitExpense(w(i))),
  },
  saveExpenseCategory: {
    service: "finance",
    endpoint: "POST /finance/categories",
    impl: (c) => (i) => wire(c.enc.finance.saveCategory(w(i))),
  },
  recurringExpenses: {
    service: "finance",
    endpoint: "GET /finance/recurring",
    impl: (c) => async () => wire((await c.enc.finance.recurringExpenses()).items),
  },
  saveRecurringExpense: {
    service: "finance",
    endpoint: "POST /finance/recurring",
    impl: (c) => (i) => wire(c.enc.finance.saveRecurringExpense(w(i))),
  },

  // --- payroll --------------------------------------------------------------------------------
  payProfiles: {
    service: "finance",
    endpoint: "GET /finance/pay-profiles",
    impl: (c) => async () => wire((await c.enc.finance.payProfiles()).profiles),
  },
  savePayProfile: {
    service: "finance",
    endpoint: "POST /finance/pay-profiles",
    impl: (c) => (i) => wire(c.enc.finance.savePayProfile(w(i))),
  },
  payrollPreview: {
    service: "finance",
    endpoint: "GET /finance/payroll/preview",
    impl: (c) => async (i) =>
      wire((await c.enc.finance.payrollPreview({ month: i.month })).payslips),
  },
  payRuns: {
    service: "finance",
    endpoint: "GET /finance/pay-runs",
    impl: (c) => async () => wire((await c.enc.finance.payRuns()).runs),
  },
  payRun: {
    service: "finance",
    endpoint: "GET /finance/pay-runs/:id",
    impl: (c) => (id) => wire(c.enc.finance.payRun(id)),
  },
  preparePayRun: {
    service: "finance",
    endpoint: "POST /finance/pay-runs",
    impl: (c) => (i) =>
      wire(c.enc.finance.preparePayRun({ idempotencyKey: i.idempotencyKey, month: i.month })),
  },
  addPayAdjustment: {
    service: "finance",
    endpoint: "POST /finance/pay-runs/:id/adjustments",
    impl: (c) => (i) =>
      wire(
        c.enc.finance.adjustPayRun(i.runId, {
          idempotencyKey: i.idempotencyKey,
          add: { staffId: i.staffId, kind: i.kind, label: i.label, amountMinor: i.amountMinor },
        }),
      ),
  },
  removePayAdjustment: {
    service: "finance",
    endpoint: "POST /finance/pay-runs/:id/adjustments (remove)",
    impl: (c) => (i) =>
      wire(
        c.enc.finance.adjustPayRun(i.runId, {
          idempotencyKey: i.idempotencyKey,
          remove: i.adjustmentId,
        }),
      ),
  },
  approvePayRun: {
    service: "finance",
    endpoint: "PUT /finance/pay-runs/:id/approve",
    impl: (c) => (i) =>
      wire(c.enc.finance.approvePayRun(i.runId, { idempotencyKey: i.idempotencyKey })),
  },
  exportPayRun: {
    service: "finance",
    endpoint: "POST /finance/pay-runs/:id/export",
    impl: (c) => (i) =>
      wire(
        c.enc.finance.exportPayRun(i.runId, {
          idempotencyKey: i.idempotencyKey,
          format: i.format,
        }),
      ),
  },
  markPayRunPaid: {
    service: "finance",
    endpoint: "PUT /finance/pay-runs/:id/paid",
    impl: (c) => (i) =>
      wire(c.enc.finance.markPayRunPaid(i.runId, { idempotencyKey: i.idempotencyKey })),
  },

  // --- budgets + the ledger journal (row 2.60) -------------------------------------------------
  budgets: {
    service: "finance",
    endpoint: "GET /finance/budgets",
    impl:
      (c) =>
      async (q = {}) =>
        wire((await c.enc.finance.budgets(q.period ? { period: q.period } : {})).items),
  },
  saveBudget: {
    service: "finance",
    endpoint: "POST /finance/budgets",
    impl: (c) => (i) => wire(c.enc.finance.saveBudget(w(i))),
  },
  exportLedgerJournal: {
    service: "finance",
    endpoint: "GET /finance/ledger/export",
    impl: (c) => (i) =>
      wire(c.enc.finance.exportLedgerJournal({ from: i.from, to: i.to, format: "csv" })),
  },

  // --- the staff file (Staff 360 / Coach 360) ---------------------------------------------------
  staffFile: {
    service: "finance",
    endpoint: "GET /finance/staff/:staffId/file",
    impl: (c) => (staffId) => wire(c.enc.finance.staffFile(staffId)),
  },
  saveStaffDocument: {
    service: "finance",
    endpoint: "POST /finance/staff/:staffId/documents",
    impl:
      (c) =>
      ({ staffId, ...i }) =>
        wire(c.enc.finance.saveStaffDocument(staffId, w(i))),
  },
  saveStaffExperience: {
    service: "finance",
    endpoint: "POST /finance/staff/:staffId/experience",
    impl:
      (c) =>
      ({ staffId, ...i }) =>
        wire(c.enc.finance.saveStaffExperience(staffId, w(i))),
  },
  saveStaffBenefit: {
    service: "finance",
    endpoint: "POST /finance/staff/:staffId/benefits",
    impl:
      (c) =>
      ({ staffId, ...i }) =>
        wire(c.enc.finance.saveStaffBenefit(staffId, w(i))),
  },
  saveStaffAchievement: {
    service: "finance",
    endpoint: "POST /finance/staff/:staffId/achievements",
    impl:
      (c) =>
      ({ staffId, ...i }) =>
        wire(c.enc.finance.saveStaffAchievement(staffId, w(i))),
  },
  archiveStaffFileEntry: {
    service: "finance",
    endpoint: "PUT /finance/staff/:staffId/file/:section/:entryId/archive",
    impl: (c) => (i) =>
      wire(
        c.enc.finance.archiveStaffFileEntry(i.staffId, i.section, i.entryId, {
          idempotencyKey: i.idempotencyKey,
        }),
      ),
  },
};

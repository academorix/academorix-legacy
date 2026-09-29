import {
  bankTransferCsv,
  calculatePayslip,
  deliveredSessions,
  EXPENSE_CATEGORY_CODE,
  expenseAccrualEntries,
  expenseDecisionBlocker,
  expensePaymentEntries,
  expenseVat,
  isValidIban,
  maskIban,
  maskTail,
  monthPeriod,
  payRunApprovalBlocker,
  payRunTotals,
  payrollAccrualEntries,
  payrollPaymentEntries,
  payslipsByBranch,
  profitAndLoss,
  validateExpenseDraft,
  validatePayProfile,
  vatReclaim,
  wpsProblems,
  wpsSif,
  DEFAULT_EXPENSE_POLICY,
  type BankDetails,
  type ExpensePayee,
  type FileRef,
  type LedgerTransaction,
  type PayAdjustmentKind,
  type PayProfile as DomainProfile,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import { commerce, scheduling, tenancy } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../lib/authz";
import { guard } from "../lib/errors";
import {
  CategoryRow,
  ExpenseRow,
  PayProfileRow,
  PayRunRow,
  VendorRow,
  type Category,
  type Expense,
  type PayProfile,
  type PayRun,
  type Vendor,
} from "./entities";
import { writeOp, type Caller, type Tx } from "./op";
import { getOrm } from "./orm";

/*
 * finance endpoints. Gated by the finance-ops permissions (@academorix/iam, matching the
 * domain's FINANCE_OPS_PERMISSIONS); expenses and pay profiles are scoped to their branch.
 * Bank details are PII: every read masks them; only an export (payroll.export) carries them.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const me = (): Caller => tenantCaller();
const read = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);
const readScoped = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withScope(await getOrm(), a, (em) => fn(em));

interface FinanceSettings {
  approvalThresholdMinor: number;
  receiptRequiredOverMinor: number;
  wpsEmployerId: string | null;
  wpsEmployerRoutingCode: string | null;
}

async function loadSettings(em: EntityManager): Promise<FinanceSettings> {
  const rows = await em.execute<{ settings: Partial<FinanceSettings> }[]>(
    `SELECT settings FROM finance_settings`,
  );
  return {
    approvalThresholdMinor: DEFAULT_EXPENSE_POLICY.approvalThresholdMinor,
    receiptRequiredOverMinor: DEFAULT_EXPENSE_POLICY.receiptRequiredOverMinor,
    wpsEmployerId: null,
    wpsEmployerRoutingCode: null,
    ...(rows[0]?.settings ?? {}),
  };
}

async function nextNumber(em: EntityManager, kind: "expense" | "pay_run", prefix: string) {
  const rows = await em.execute<{ n: string }[]>(
    `INSERT INTO counters (tenant_id, kind, next) VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 1)
     ON CONFLICT (tenant_id, kind) DO UPDATE SET next = counters.next + 1 RETURNING next::text AS n`,
    [kind],
  );
  return `${prefix}-${String(rows[0]!.n).padStart(4, "0")}`;
}

const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "unknown";
const within = (a: Caller, path: string) =>
  a.grantedPaths.some((g) => path === g || path.startsWith(`${g}.`));

// --- settings --------------------------------------------------------------------------------------

/** `GET /finance/settings` */
export const financeSettings = api(
  { expose: true, auth: true, method: "GET", path: "/finance/settings" },
  async (): Promise<FinanceSettings> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.manage", null);
      return read(a, loadSettings);
    }),
);

/** `PATCH /finance/settings` — expense policy + WPS employer ids (expenses.manage). */
export const updateFinanceSettings = api(
  { expose: true, auth: true, method: "PATCH", path: "/finance/settings" },
  async (req: Idem & { patch: Partial<FinanceSettings> }): Promise<FinanceSettings> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.manage", null);
      const p = req.patch;
      if (p.wpsEmployerId && !/^\d{13}$/.test(p.wpsEmployerId))
        throw APIError.invalidArgument("Employer MOL id is 13 digits");
      if (p.wpsEmployerRoutingCode && !/^\d{9}$/.test(p.wpsEmployerRoutingCode))
        throw APIError.invalidArgument("Routing code is 9 digits");
      return writeOp(
        a,
        { op: "updateFinanceSettings", key: req.idempotencyKey, request: req },
        async (tx) => {
          const next = { ...(await loadSettings(tx.em)), ...p };
          await tx.em.execute(
            `INSERT INTO finance_settings (tenant_id, settings, updated_at) VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::jsonb, now())
           ON CONFLICT (tenant_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()`,
            [JSON.stringify(next)],
          );
          await tx.audit({
            action: "settings.updated",
            scopePath: rootOf(a),
            target: { type: "settings", id: "finance", label: "Expenses & payroll" },
            changes: Object.keys(p).map((k) => ({
              field: k,
              after: (next as unknown as Record<string, unknown>)[k],
              class: "internal",
            })),
          });
          return next;
        },
      );
    }),
);

// --- categories + vendors ---------------------------------------------------------------------------

interface CategoryWire {
  id: string;
  code: string;
  name: string;
  vatReclaimable: boolean;
  archived: boolean;
}
const categoryWire = (c: Category): CategoryWire => ({
  id: c.id,
  code: c.code,
  name: c.name,
  vatReclaimable: c.vatReclaimable,
  archived: c.archived,
});

/** `GET /finance/categories` */
export const categories = api(
  { expose: true, auth: true, method: "GET", path: "/finance/categories" },
  async (): Promise<{ categories: CategoryWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.submit", null);
      return read(a, async (em) => ({
        categories: (await em.find(CategoryRow, {}, { orderBy: { name: "asc" } })).map(
          categoryWire,
        ),
      }));
    }),
);

/** `POST /finance/categories` — create / update (the code becomes the ledger account expense:<code>). */
export const saveCategory = api(
  { expose: true, auth: true, method: "POST", path: "/finance/categories" },
  async (
    req: Idem & {
      id?: string;
      code: string;
      name: string;
      vatReclaimable: boolean;
      archived?: boolean;
    },
  ): Promise<CategoryWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.manage", null);
      if (!EXPENSE_CATEGORY_CODE.test(req.code))
        throw APIError.invalidArgument("Code: lowercase letters and _ (2–40)");
      return writeOp(
        a,
        { op: "saveCategory", key: req.idempotencyKey, request: req },
        async (tx) => {
          let c = req.id
            ? await tx.em.findOne(CategoryRow, { id: req.id as never })
            : await tx.em.findOne(CategoryRow, { code: req.code });
          if (req.id && !c) throw APIError.notFound("category not found");
          if (c && req.id && c.code !== req.code)
            throw APIError.failedPrecondition(
              "A category's code can't change (it names a ledger account)",
            );
          if (!c)
            c = tx.em.create(CategoryRow, {
              id: newPublicId("expenseCategory"),
              tenantId: a.tenantID as never,
              code: req.code,
              name: req.name,
              vatReclaimable: req.vatReclaimable,
              archived: false,
            });
          c.name = req.name.trim();
          c.vatReclaimable = req.vatReclaimable;
          c.archived = req.archived ?? false;
          return categoryWire(c);
        },
      );
    }),
);

interface VendorWire {
  id: string;
  name: string;
  taxNumber: string | null;
  defaultCategoryId: string | null;
  archived: boolean;
}
const vendorWire = (v: Vendor): VendorWire => ({
  id: v.id,
  name: v.name,
  taxNumber: v.taxNumber ?? null,
  defaultCategoryId: v.defaultCategoryId ?? null,
  archived: v.archived,
});

/** `GET /finance/vendors` */
export const vendors = api(
  { expose: true, auth: true, method: "GET", path: "/finance/vendors" },
  async (): Promise<{ vendors: VendorWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.submit", null);
      return read(a, async (em) => ({
        vendors: (await em.find(VendorRow, {}, { orderBy: { name: "asc" } })).map(vendorWire),
      }));
    }),
);

/** `POST /finance/vendors` */
export const saveVendor = api(
  { expose: true, auth: true, method: "POST", path: "/finance/vendors" },
  async (
    req: Idem & {
      id?: string;
      name: string;
      taxNumber: string | null;
      defaultCategoryId?: string | null;
      archived?: boolean;
    },
  ): Promise<VendorWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.manage", null);
      if (req.name.trim().length < 2) throw APIError.invalidArgument("Name the vendor");
      return writeOp(a, { op: "saveVendor", key: req.idempotencyKey, request: req }, async (tx) => {
        let v = req.id ? await tx.em.findOne(VendorRow, { id: req.id as never }) : null;
        if (req.id && !v) throw APIError.notFound("vendor not found");
        const fields = {
          name: req.name.trim(),
          taxNumber: req.taxNumber?.trim() || null,
          defaultCategoryId: (req.defaultCategoryId ?? null) as never,
          archived: req.archived ?? false,
        };
        if (v) Object.assign(v, fields);
        else
          v = tx.em.create(VendorRow, {
            id: newPublicId("vendor"),
            tenantId: a.tenantID as never,
            ...fields,
          });
        await tx.audit({
          action: "vendor.saved",
          scopePath: rootOf(a),
          target: { type: "vendor", id: v.id, label: v.name },
          changes: [{ field: "taxNumber", after: v.taxNumber, class: "internal" }],
        });
        return vendorWire(v);
      });
    }),
);

// --- expenses ----------------------------------------------------------------------------------------

export interface ExpenseWire {
  id: string;
  number: string;
  branchScopeId: string;
  categoryId: string;
  categoryCode: string;
  payee: { kind: string; id: string };
  description: string;
  incurredOn: string;
  currency: string;
  netMinor: number;
  vatMinor: number;
  vatRateBps: number;
  vatReclaimable: boolean;
  totalMinor: number;
  receipt: FileRef | null;
  status: string;
  submittedBy: string;
  submittedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  paidBy: string | null;
  paidAt: string | null;
  can: { decide: boolean; blocker: string | null; pay: boolean };
}

function expenseWire(a: Caller, e: Expense, s: FinanceSettings): ExpenseWire {
  const blocker = expenseDecisionBlocker({
    expense: {
      status: e.status as "submitted",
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
  });
  return {
    id: e.id,
    number: e.number,
    branchScopeId: e.scopeId,
    categoryId: e.categoryId,
    categoryCode: e.categoryCode,
    payee: { kind: e.payeeKind, id: e.payeeId },
    description: e.description,
    incurredOn: e.incurredOn,
    currency: e.currency,
    netMinor: e.netMinor,
    vatMinor: e.vatMinor,
    vatRateBps: e.vatRateBps,
    vatReclaimable: e.vatReclaimable,
    totalMinor: e.totalMinor,
    receipt: e.receipt ?? null,
    status: e.status,
    submittedBy: e.submittedBy,
    submittedAt: e.submittedAt.toISOString(),
    decidedBy: e.decidedBy ?? null,
    decidedAt: e.decidedAt?.toISOString() ?? null,
    decisionNote: e.decisionNote ?? null,
    paidBy: e.paidBy ?? null,
    paidAt: e.paidAt?.toISOString() ?? null,
    can: {
      decide: !blocker,
      blocker,
      pay: e.status === "approved" && can(a, "expenses.pay", e.scopePath),
    },
  };
}

/** `GET /finance/expenses` — under the caller's granted scopes. */
export const expenses = api(
  { expose: true, auth: true, method: "GET", path: "/finance/expenses" },
  async (req: { status?: Query<"status"> }): Promise<{ expenses: ExpenseWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.view", null);
      return readScoped(a, async (em) => {
        const s = await loadSettings(em);
        const rows = await em.find(ExpenseRow, req.status ? { status: req.status } : {}, {
          orderBy: { submittedAt: "desc" },
          limit: 200,
        });
        return { expenses: rows.map((e) => expenseWire(a, e, s)) };
      });
    }),
);

/** `GET /finance/expenses/:id` */
export const expense = api(
  { expose: true, auth: true, method: "GET", path: "/finance/expenses/:id" },
  async ({ id }: { id: string }): Promise<ExpenseWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.view", null);
      fromPublicId("expense", id);
      return readScoped(a, async (em) => {
        const e = await em.findOne(ExpenseRow, { id: id as never });
        if (!e) throw APIError.notFound("expense not found");
        return expenseWire(a, e, await loadSettings(em));
      });
    }),
);

interface SubmitExpenseRequest extends Idem {
  branchScopeId: string;
  categoryId: string;
  payee:
    | { kind: "vendor"; vendorId: string }
    | { kind: "staff"; staffId: string; userId?: string | null };
  description: string;
  incurredOn: string;
  totalMinor: number;
  currency: string;
  vatRateBps: number;
  receipt: FileRef | null;
  taxInvoice: boolean;
}

/** `POST /finance/expenses` — submit a bill or a reimbursement claim (VAT split + reclaim decided now). */
export const submitExpense = api(
  { expose: true, auth: true, method: "POST", path: "/finance/expenses" },
  async (req: SubmitExpenseRequest): Promise<ExpenseWire> =>
    guard(async () => {
      const a = me();
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      requirePermission(a, "expenses.submit", scope.path);
      const payee: ExpensePayee =
        req.payee.kind === "vendor"
          ? { kind: "vendor", vendorId: req.payee.vendorId as never }
          : { kind: "staff", staffId: req.payee.staffId as never };
      return writeOp(
        a,
        { op: "submitExpense", key: req.idempotencyKey, request: req },
        async (tx) => {
          const s = await loadSettings(tx.em);
          const problems = validateExpenseDraft(
            {
              branchScopeId: req.branchScopeId,
              categoryId: req.categoryId,
              payee,
              description: req.description,
              incurredOn: req.incurredOn,
              totalMinor: req.totalMinor,
              vatRateBps: req.vatRateBps,
              receipt: req.receipt,
            },
            tx.today,
            {
              approvalThresholdMinor: s.approvalThresholdMinor,
              receiptRequiredOverMinor: s.receiptRequiredOverMinor,
            },
          );
          const first = Object.values(problems)[0];
          if (first) throw APIError.invalidArgument(first);
          const cat = await tx.em.findOne(CategoryRow, {
            id: req.categoryId as never,
            archived: false,
          });
          if (!cat) throw APIError.invalidArgument("Unknown category");
          const vendor =
            req.payee.kind === "vendor"
              ? await tx.em.findOne(VendorRow, { id: req.payee.vendorId as never })
              : null;
          if (req.payee.kind === "vendor" && !vendor)
            throw APIError.invalidArgument("Unknown vendor");
          const { netMinor, vatMinor } = expenseVat(req.totalMinor, req.vatRateBps);
          const reclaim = vatReclaim({
            vatMinor,
            category: cat,
            vendor: vendor ? { taxNumber: vendor.taxNumber ?? null } : null,
            receipt: req.taxInvoice ? req.receipt : null,
          });
          const e = tx.em.create(ExpenseRow, {
            id: newPublicId("expense"),
            tenantId: a.tenantID as never,
            scopeId: scope.id as never,
            scopePath: scope.path,
            number: await nextNumber(tx.em, "expense", "EXP"),
            categoryId: cat.id as never,
            categoryCode: cat.code,
            payeeKind: req.payee.kind,
            payeeId: req.payee.kind === "vendor" ? req.payee.vendorId : req.payee.staffId,
            payeeUserId: (req.payee.kind === "staff"
              ? (req.payee.userId ?? a.userID)
              : null) as never,
            description: req.description.trim(),
            incurredOn: req.incurredOn,
            currency: req.currency,
            netMinor,
            vatMinor,
            vatRateBps: req.vatRateBps,
            vatReclaimable: reclaim.reclaimable,
            totalMinor: req.totalMinor,
            receipt: req.receipt,
            status: "submitted",
            submittedBy: a.userID as never,
            submittedAt: tx.now,
            decidedBy: null,
            decidedAt: null,
            decisionNote: null,
            paidBy: null,
            paidAt: null,
          });
          await tx.audit({
            action: "expense.submitted",
            scopePath: e.scopePath,
            target: { type: "expense", id: e.id, label: e.number },
            changes: [
              { field: "totalMinor", after: e.totalMinor, class: "public" },
              { field: "vatReclaimable", after: e.vatReclaimable, class: "public" },
              { field: "payee", after: `${e.payeeKind}:${e.payeeId}`, class: "internal" },
            ],
          });
          return expenseWire(a, e, s);
        },
      );
    }),
);

interface Bulk {
  ok: string[];
  failed: { id: string; message: string }[];
}
async function bulk(ids: string[], fn: (id: string) => Promise<unknown>): Promise<Bulk> {
  const out: Bulk = { ok: [], failed: [] };
  for (const id of ids)
    try {
      await fn(id);
      out.ok.push(id);
    } catch (e) {
      out.failed.push({ id, message: e instanceof Error ? e.message : "failed" });
    }
  return out;
}

async function scopedExpense(tx: Tx, id: string) {
  fromPublicId("expense", id);
  const e = await tx.em.findOne(ExpenseRow, { id: id as never });
  if (!e || !within(tx.a, e.scopePath)) throw APIError.notFound("expense not found");
  return e;
}

/**
 * `POST /finance/expenses/decide` — approve / reject (four eyes: never the submitter, never your
 * own reimbursement; over the threshold only `expenses.approve_large`). Approval accrues:
 * Dr expense:<code> (+ non-reclaimable VAT), Dr vat_input, Cr payable:<payee>.
 */
export const decideExpenses = api(
  { expose: true, auth: true, method: "POST", path: "/finance/expenses/decide" },
  async (req: Idem & { ids: string[]; approve: boolean; note?: string | null }): Promise<Bulk> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.approve", null);
      return bulk(req.ids, (id) =>
        writeOp(
          a,
          {
            op: "decideExpense",
            key: `${req.idempotencyKey}.${id}`,
            request: { id, approve: req.approve },
          },
          async (tx) => {
            const e = await scopedExpense(tx, id);
            const s = await loadSettings(tx.em);
            const blocker = expenseDecisionBlocker({
              expense: {
                status: e.status as "submitted",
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
            });
            if (blocker) throw APIError.failedPrecondition(blocker);
            if (!req.approve && !req.note?.trim())
              throw APIError.invalidArgument("Say why it's rejected");
            e.status = req.approve ? "approved" : "rejected";
            e.decidedBy = a.userID as never;
            e.decidedAt = tx.now;
            e.decisionNote = req.note ?? null;
            if (req.approve)
              await tx.post({
                key: `expense_accrued:${e.id}`,
                kind: "expense_accrued",
                memo: `${e.number} · ${e.description}`,
                entries: expenseAccrualEntries(
                  { ...e, payee: payeeOf(e) } as never,
                  e.categoryCode,
                ).filter((x) => x.amountMinor !== 0),
                expenseId: e.id,
                costCentre: e.scopePath,
              });
            await tx.audit({
              action: "expense.decided",
              scopePath: e.scopePath,
              target: { type: "expense", id: e.id, label: e.number },
              changes: [{ field: "status", before: "submitted", after: e.status, class: "public" }],
              reason: req.note ?? null,
            });
          },
        ),
      );
    }),
);

const payeeOf = (e: Expense): ExpensePayee =>
  e.payeeKind === "vendor"
    ? { kind: "vendor", vendorId: e.payeeId as never }
    : { kind: "staff", staffId: e.payeeId as never };

/** `POST /finance/expenses/pay` — mark approved expenses paid: Dr payable, Cr bank. */
export const payExpenses = api(
  { expose: true, auth: true, method: "POST", path: "/finance/expenses/pay" },
  async (req: Idem & { ids: string[] }): Promise<Bulk> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.pay", null);
      return bulk(req.ids, (id) =>
        writeOp(
          a,
          { op: "payExpense", key: `${req.idempotencyKey}.${id}`, request: { id } },
          async (tx) => {
            const e = await scopedExpense(tx, id);
            requirePermission(a, "expenses.pay", e.scopePath);
            if (e.status !== "approved")
              throw APIError.failedPrecondition("Only an approved expense can be paid");
            e.status = "paid";
            e.paidBy = a.userID as never;
            e.paidAt = tx.now;
            await tx.post({
              key: `expense_paid:${e.id}`,
              kind: "expense_paid",
              memo: `Paid ${e.number}`,
              entries: expensePaymentEntries({
                totalMinor: e.totalMinor,
                currency: e.currency,
                payee: payeeOf(e),
              }),
              expenseId: e.id,
              costCentre: e.scopePath,
            });
            await tx.audit({
              action: "expense.paid",
              scopePath: e.scopePath,
              target: { type: "expense", id: e.id, label: e.number },
              changes: [{ field: "status", before: "approved", after: "paid", class: "public" }],
            });
          },
        ),
      );
    }),
);

// --- pay profiles ------------------------------------------------------------------------------------

export interface PayProfileWire {
  id: string;
  staffId: string;
  userId: string | null;
  displayName: string;
  branchScopeId: string;
  currency: string;
  startsOn: string;
  endsOn: string | null;
  salaryMonthlyMinor: number;
  allowances: { label: string; monthlyMinor: number }[];
  perSessionMinor: number;
  perMatchMinor: number | null;
  assistantRateBps: number;
  commissionBps: number;
  /** Masked: "AE07 •••• 1234". The full IBAN never leaves except in an export. */
  bank: {
    bankName: string;
    accountName: string;
    ibanMasked: string;
    routingCode: string | null;
  } | null;
  wpsPersonIdMasked: string | null;
  active: boolean;
}

const profileWire = (p: PayProfile): PayProfileWire => ({
  id: p.id,
  staffId: p.staffId,
  userId: p.userId ?? null,
  displayName: p.displayName,
  branchScopeId: p.scopeId,
  currency: p.currency,
  startsOn: p.startsOn,
  endsOn: p.endsOn ?? null,
  salaryMonthlyMinor: p.salaryMonthlyMinor,
  allowances: p.allowances.map((x) => ({ ...x })),
  perSessionMinor: p.perSessionMinor,
  perMatchMinor: p.perMatchMinor ?? null,
  assistantRateBps: p.assistantRateBps,
  commissionBps: p.commissionBps,
  bank: p.bank
    ? {
        bankName: p.bank.bankName,
        accountName: p.bank.accountName,
        ibanMasked: maskIban(p.bank.iban),
        routingCode: p.bank.routingCode,
      }
    : null,
  wpsPersonIdMasked: p.wpsPersonId ? maskTail(p.wpsPersonId) : null,
  active: p.active,
});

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

/** `GET /finance/pay-profiles` — masked bank details. */
export const payProfiles = api(
  { expose: true, auth: true, method: "GET", path: "/finance/pay-profiles" },
  async (): Promise<{ profiles: PayProfileWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.view", null);
      return readScoped(a, async (em) => ({
        profiles: (await em.find(PayProfileRow, {}, { orderBy: { displayName: "asc" } })).map(
          profileWire,
        ),
      }));
    }),
);

interface SavePayProfileRequest extends Idem {
  id?: string;
  staffId: string;
  userId?: string | null;
  displayName: string;
  branchScopeId: string;
  currency: string;
  startsOn: string;
  endsOn: string | null;
  salaryMonthlyMinor: number;
  allowances: { label: string; monthlyMinor: number }[];
  perSessionMinor: number;
  perMatchMinor: number | null;
  assistantRateBps: number;
  commissionBps: number;
  /** Leave `iban` empty on an update to keep the stored one. */
  bank: BankDetails | null;
  wpsPersonId: string | null;
  active: boolean;
}

/** `POST /finance/pay-profiles` — create / update (payroll.manage). Bank fields are PII: the audit keeps the masked view. */
export const savePayProfile = api(
  { expose: true, auth: true, method: "POST", path: "/finance/pay-profiles" },
  async (req: SavePayProfileRequest): Promise<PayProfileWire> =>
    guard(async () => {
      const a = me();
      fromPublicId("staff", req.staffId);
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      requirePermission(a, "payroll.manage", scope.path);
      return writeOp(
        a,
        { op: "savePayProfile", key: req.idempotencyKey, request: req },
        async (tx) => {
          let p = req.id ? await tx.em.findOne(PayProfileRow, { id: req.id as never }) : null;
          if (req.id && (!p || !within(a, p.scopePath)))
            throw APIError.notFound("pay profile not found");
          const bank = req.bank
            ? { ...req.bank, iban: req.bank.iban.trim() || p?.bank?.iban || "" }
            : null;
          const draft = {
            staffId: req.staffId as never,
            branchScopeId: scope.id as never,
            currency: req.currency,
            startsOn: req.startsOn,
            endsOn: req.endsOn,
            salaryMonthlyMinor: req.salaryMonthlyMinor,
            allowances: req.allowances,
            perSessionMinor: req.perSessionMinor,
            perMatchMinor: req.perMatchMinor,
            assistantRateBps: req.assistantRateBps,
            commissionBps: req.commissionBps,
            bank,
            wpsPersonId: req.wpsPersonId,
          };
          const errors = validatePayProfile(draft);
          const first = Object.values(errors)[0];
          if (first) throw APIError.invalidArgument(first);
          if (bank && !isValidIban(bank.iban))
            throw APIError.invalidArgument("That IBAN doesn't check out.");
          const fields = {
            scopeId: scope.id as never,
            scopePath: scope.path,
            staffId: req.staffId as never,
            userId: (req.userId ?? null) as never,
            displayName: req.displayName.trim(),
            currency: req.currency,
            startsOn: req.startsOn,
            endsOn: req.endsOn,
            salaryMonthlyMinor: req.salaryMonthlyMinor,
            allowances: req.allowances,
            perSessionMinor: req.perSessionMinor,
            perMatchMinor: req.perMatchMinor,
            assistantRateBps: req.assistantRateBps,
            commissionBps: req.commissionBps,
            bank,
            wpsPersonId: req.wpsPersonId,
            active: req.active,
            updatedAt: tx.now,
          };
          const before = p ? profileWire(p) : null;
          if (p) Object.assign(p, fields);
          else
            p = tx.em.create(PayProfileRow, {
              id: newPublicId("payProfile"),
              tenantId: a.tenantID as never,
              ...fields,
            });
          const after = profileWire(p);
          await tx.audit({
            action: "pay_profile.saved",
            scopePath: p.scopePath,
            target: { type: "pay_profile", id: p.id, label: p.displayName },
            changes: [
              {
                field: "salaryMonthlyMinor",
                before: before?.salaryMonthlyMinor,
                after: after.salaryMonthlyMinor,
                class: "internal",
              },
              {
                field: "bank",
                before: before?.bank?.ibanMasked ?? null,
                after: after.bank?.ibanMasked ?? null,
                class: "pii",
              },
            ],
          });
          return after;
        },
      );
    }),
);

// --- pay runs ------------------------------------------------------------------------------------------

export interface PayslipWire {
  staffId: string;
  displayName: string;
  branchScopeId: string;
  currency: string;
  period: { start: string; end: string };
  lines: {
    kind: string;
    label: string;
    quantity: number | null;
    rateMinor: number | null;
    amountMinor: number;
    refs: string[];
  }[];
  grossMinor: number;
  deductionsMinor: number;
  netMinor: number;
  fixedMinor: number;
  variableMinor: number;
  employedDays: number;
  periodDays: number;
  unconfirmedSessions: number;
  warnings: string[];
}

export interface PayRunWire {
  id: string;
  number: string;
  period: { start: string; end: string };
  currency: string;
  status: string;
  payslips: PayslipWire[];
  adjustments: {
    id: string;
    staffId: string;
    kind: string;
    label: string;
    amountMinor: number;
    addedBy: string;
    addedAt: string;
  }[];
  totals: { grossMinor: number; deductionsMinor: number; netMinor: number; headcount: number };
  preparedBy: string;
  preparedAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  exportedAt: string | null;
  paidAt: string | null;
  can: { approve: boolean; blocker: string | null };
}

function runWire(a: Caller, r: PayRun, names: Map<string, string>): PayRunWire {
  const blocker = payRunApprovalBlocker({
    run: { status: r.status as "draft", preparedBy: r.preparedBy as never, payslips: r.payslips },
    approverUserId: a.userID,
    canApprove: can(a, "payroll.approve", null),
  });
  return {
    id: r.id,
    number: r.number,
    period: { start: r.periodStart, end: r.periodEnd },
    currency: r.currency,
    status: r.status,
    payslips: r.payslips.map((s) => ({
      ...s,
      displayName: names.get(s.staffId) ?? s.staffId,
    })) as never,
    adjustments: r.adjustments as never,
    totals: payRunTotals(r.payslips),
    preparedBy: r.preparedBy,
    preparedAt: r.preparedAt.toISOString(),
    approvedBy: r.approvedBy ?? null,
    approvedAt: r.approvedAt?.toISOString() ?? null,
    exportedAt: r.exportedAt?.toISOString() ?? null,
    paidAt: r.paidAt?.toISOString() ?? null,
    can: { approve: !blocker, blocker },
  };
}

async function names(em: EntityManager) {
  return new Map(
    (await em.find(PayProfileRow, {}, { filters: { scope: false } })).map((p) => [
      p.staffId as string,
      p.displayName,
    ]),
  );
}

/** `GET /finance/pay-runs` */
export const payRuns = api(
  { expose: true, auth: true, method: "GET", path: "/finance/pay-runs" },
  async (): Promise<{ runs: PayRunWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.view", null);
      return read(a, async (em) => {
        const n = await names(em);
        return {
          runs: (await em.find(PayRunRow, {}, { orderBy: { periodStart: "desc" } })).map((r) =>
            runWire(a, r, n),
          ),
        };
      });
    }),
);

/** `GET /finance/pay-runs/:id` */
export const payRun = api(
  { expose: true, auth: true, method: "GET", path: "/finance/pay-runs/:id" },
  async ({ id }: { id: string }): Promise<PayRunWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.view", null);
      fromPublicId("payRun", id);
      return read(a, async (em) => {
        const r = await em.findOne(PayRunRow, { id: id as never });
        if (!r) throw APIError.notFound("pay run not found");
        return runWire(a, r, await names(em));
      });
    }),
);

/**
 * Delivered sessions from scheduling (sessions in the period listing the coach, not cancelled,
 * over) with this service's register read model as evidence (attendance-submitted).
 */
async function sessionsFor(em: EntityManager, from: string, to: string, now: Date) {
  let sessions: Awaited<ReturnType<typeof scheduling.sessionsBetween>>["sessions"] = [];
  try {
    sessions = (
      await scheduling.sessionsBetween({ from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` })
    ).sessions;
  } catch {
    sessions = [];
  }
  const regs = await em.execute<{ event_id: string; state: string }[]>(
    `SELECT event_id::text AS event_id, state FROM registers`,
  );
  const state = new Map(regs.map((r) => [r.event_id, r.state]));
  return (staffId: string, period: { start: string; end: string }) => {
    const mine = sessions.filter((s) => s.coachStaffIds.includes(staffId));
    return deliveredSessions({
      staffId,
      period,
      now: now.toISOString(),
      events: mine.map((s) => ({ ...s.event, teamId: s.team.id })) as never,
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

function slipsFor(
  profiles: PayProfile[],
  period: { start: string; end: string },
  adjustments: PayRun["adjustments"],
  sessions: Awaited<ReturnType<typeof sessionsFor>>,
) {
  return profiles.map((p) => {
    const d = sessions(p.staffId, period);
    return calculatePayslip({
      profile: domainProfile(p),
      period,
      delivered: d.delivered,
      unconfirmed: d.unconfirmed,
      sales: [],
      adjustments,
    });
  });
}

/** `POST /finance/pay-runs` — prepare a month's draft run (payroll.prepare). */
export const preparePayRun = api(
  { expose: true, auth: true, method: "POST", path: "/finance/pay-runs" },
  async (req: Idem & { month: string; currency: string }): Promise<PayRunWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.prepare", null);
      let period: { start: string; end: string };
      try {
        period = monthPeriod(req.month);
      } catch {
        throw APIError.invalidArgument("month is YYYY-MM");
      }
      const sessions = await read(a, (em) => sessionsFor(em, period.start, period.end, new Date()));
      return writeOp(
        a,
        { op: "preparePayRun", key: req.idempotencyKey, request: req },
        async (tx) => {
          const existing = await tx.em.findOne(PayRunRow, {
            periodStart: period.start,
            currency: req.currency,
          });
          if (existing)
            throw APIError.alreadyExists(`${existing.number} already covers ${req.month}`);
          const profiles = await tx.em.find(
            PayProfileRow,
            { active: true, currency: req.currency },
            { filters: { scope: false } },
          );
          const slips = slipsFor(profiles, period, [], sessions).filter(
            (s) => s.grossMinor > 0 || s.deductionsMinor > 0,
          );
          const r = tx.em.create(PayRunRow, {
            id: newPublicId("payRun"),
            tenantId: a.tenantID as never,
            number: `PR-${req.month}${req.currency === "AED" ? "" : `-${req.currency}`}`,
            periodStart: period.start,
            periodEnd: period.end,
            currency: req.currency,
            status: "draft",
            payslips: slips as never,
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
          return runWire(a, r, await names(tx.em));
        },
      );
    }),
);

/** `POST /finance/pay-runs/:id/adjustments` — add (or `remove`) a bonus / deduction while draft; payslips recalculate. */
export const adjustPayRun = api(
  { expose: true, auth: true, method: "POST", path: "/finance/pay-runs/:id/adjustments" },
  async (
    req: Idem & {
      id: string;
      add?: { staffId: string; kind: string; label: string; amountMinor: number };
      remove?: string;
    },
  ): Promise<PayRunWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.prepare", null);
      const r0 = await read(a, (em) => em.findOne(PayRunRow, { id: req.id as never }));
      if (!r0) throw APIError.notFound("pay run not found");
      const sessions = await read(a, (em) =>
        sessionsFor(em, r0.periodStart, r0.periodEnd, new Date()),
      );
      return writeOp(
        a,
        { op: "adjustPayRun", key: req.idempotencyKey, request: req },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r) throw APIError.notFound("pay run not found");
          if (r.status !== "draft")
            throw APIError.failedPrecondition("Only a draft run can change");
          let adj = [...r.adjustments];
          if (req.add) {
            if (!Number.isSafeInteger(req.add.amountMinor) || req.add.amountMinor <= 0)
              throw APIError.invalidArgument(
                "Adjustments are positive amounts; the kind sets the sign",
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
          if (req.remove) adj = adj.filter((x) => x.id !== req.remove);
          const profiles = await tx.em.find(
            PayProfileRow,
            { active: true, currency: r.currency },
            { filters: { scope: false } },
          );
          const period = { start: r.periodStart, end: r.periodEnd };
          r.adjustments = adj;
          r.payslips = slipsFor(profiles, period, adj, sessions).filter(
            (s) => s.grossMinor > 0 || s.deductionsMinor > 0,
          ) as never;
          return runWire(a, r, await names(tx.em));
        },
      );
    }),
);

/**
 * `PUT /finance/pay-runs/:id/approve` — four eyes (never the preparer; payroll.approve = owner /
 * admin). Accrues one ledger transaction per branch: Dr payroll_expense, Cr wages_payable:<stf>,
 * Cr payroll_withholdings.
 */
export const approvePayRun = api(
  { expose: true, auth: true, method: "PUT", path: "/finance/pay-runs/:id/approve" },
  async (req: Idem & { id: string }): Promise<PayRunWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.approve", null);
      return writeOp(
        a,
        { op: "approvePayRun", key: req.idempotencyKey, request: req },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r) throw APIError.notFound("pay run not found");
          const blocker = payRunApprovalBlocker({
            run: {
              status: r.status as "draft",
              preparedBy: r.preparedBy as never,
              payslips: r.payslips,
            },
            approverUserId: a.userID,
            canApprove: true,
          });
          if (blocker) throw APIError.failedPrecondition(blocker);
          r.status = "approved";
          r.approvedBy = a.userID as never;
          r.approvedAt = tx.now;
          const paths = await branchPaths(tx.em);
          for (const [branch, slips] of payslipsByBranch(r.payslips))
            await tx.post({
              key: `payroll_accrued:${r.id}:${branch}`,
              kind: "payroll_accrued",
              memo: `${r.number} accrual`,
              entries: payrollAccrualEntries(slips, r.currency).filter((x) => x.amountMinor !== 0),
              payRunId: r.id,
              costCentre: paths.get(branch) ?? null,
            });
          await tx.audit({
            action: "pay_run.approved",
            scopePath: rootOf(a),
            target: { type: "pay_run", id: r.id, label: r.number },
            changes: [{ field: "status", before: "draft", after: "approved", class: "public" }],
          });
          return runWire(a, r, await names(tx.em));
        },
      );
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

/**
 * `POST /finance/pay-runs/:id/export` — the bank transfer CSV or the UAE WPS SIF. The only place
 * full IBANs / MOL ids leave the service; the audit records who, format and headcount only.
 */
export const exportPayRun = api(
  { expose: true, auth: true, method: "POST", path: "/finance/pay-runs/:id/export" },
  async (
    req: Idem & { id: string; format: "bank_csv" | "wps_sif" },
  ): Promise<{ filename: string; contentType: string; body: string; problems: string[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.export", null);
      return writeOp(
        a,
        { op: "exportPayRun", key: req.idempotencyKey, request: req },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r) throw APIError.notFound("pay run not found");
          if (r.status === "draft")
            throw APIError.failedPrecondition("Approve the run before exporting it");
          const profiles = new Map(
            (await tx.em.find(PayProfileRow, {}, { filters: { scope: false } })).map((p) => [
              p.staffId as string,
              p,
            ]),
          );
          const slips = r.payslips.filter((s) => s.netMinor > 0);
          let out: { filename: string; contentType: string; body: string; problems: string[] };
          if (req.format === "bank_csv") {
            const missing = slips
              .filter((s) => !profiles.get(s.staffId)?.bank)
              .map((s) => `${profiles.get(s.staffId)?.displayName ?? s.staffId}: no bank details`);
            out = {
              filename: `${r.number}.csv`,
              contentType: "text/csv",
              problems: missing,
              body: missing.length
                ? ""
                : bankTransferCsv(
                    slips.map((s) => {
                      const p = profiles.get(s.staffId)!;
                      return {
                        name: p.bank!.accountName,
                        iban: p.bank!.iban,
                        bankName: p.bank!.bankName,
                        amountMinor: s.netMinor,
                        currency: r.currency,
                        reference: r.number,
                      };
                    }),
                  ),
            };
          } else {
            const s = await loadSettings(tx.em);
            const file = {
              employerId: s.wpsEmployerId ?? "",
              employerRoutingCode: s.wpsEmployerRoutingCode ?? "",
              createdAt: tx.now,
              salaryMonth: r.periodStart.slice(0, 7),
              reference: r.number,
              rows: slips.map((x) => {
                const p = profiles.get(x.staffId);
                return {
                  personId: p?.wpsPersonId ?? "",
                  routingCode: p?.bank?.routingCode ?? "",
                  iban: p?.bank?.iban ?? "",
                  periodStart: r.periodStart,
                  periodEnd: r.periodEnd,
                  daysInPeriod: x.periodDays,
                  fixedMinor: x.fixedMinor,
                  variableMinor: x.variableMinor,
                  daysOnLeave: 0,
                };
              }),
            };
            const problems = wpsProblems(file);
            out = {
              filename: `${r.number}.sif`,
              contentType: "text/plain",
              problems,
              body: problems.length ? "" : wpsSif(file),
            };
          }
          if (out.problems.length === 0) {
            if (r.status === "approved") r.status = "exported";
            r.exportedBy = a.userID as never;
            r.exportedAt = tx.now;
            await tx.audit({
              action: "pay_run.exported",
              scopePath: rootOf(a),
              target: { type: "pay_run", id: r.id, label: r.number },
              changes: [
                { field: "format", after: req.format, class: "public" },
                { field: "headcount", after: slips.length, class: "public" },
              ],
            });
          }
          return out;
        },
      );
    }),
);

/** `PUT /finance/pay-runs/:id/paid` — record the salaries paid: Dr wages_payable, Cr bank (per branch). */
export const markPayRunPaid = api(
  { expose: true, auth: true, method: "PUT", path: "/finance/pay-runs/:id/paid" },
  async (req: Idem & { id: string }): Promise<PayRunWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "payroll.manage", null);
      return writeOp(
        a,
        { op: "markPayRunPaid", key: req.idempotencyKey, request: req },
        async (tx) => {
          const r = await tx.em.findOne(PayRunRow, { id: req.id as never });
          if (!r) throw APIError.notFound("pay run not found");
          if (r.status !== "approved" && r.status !== "exported")
            throw APIError.failedPrecondition("Approve (and export) the run first");
          r.status = "paid";
          r.paidBy = a.userID as never;
          r.paidAt = tx.now;
          const paths = await branchPaths(tx.em);
          for (const [branch, slips] of payslipsByBranch(r.payslips.filter((s) => s.netMinor > 0)))
            await tx.post({
              key: `payroll_paid:${r.id}:${branch}`,
              kind: "payroll_paid",
              memo: `${r.number} paid`,
              entries: payrollPaymentEntries(slips, r.currency),
              payRunId: r.id,
              costCentre: paths.get(branch) ?? null,
            });
          await tx.audit({
            action: "pay_run.paid",
            scopePath: rootOf(a),
            target: { type: "pay_run", id: r.id, label: r.number },
            changes: [{ field: "status", after: "paid", class: "public" }],
          });
          return runWire(a, r, await names(tx.em));
        },
      );
    }),
);

// --- P&L -------------------------------------------------------------------------------------------------

export interface PnlFiguresWire {
  revenueMinor: number;
  refundsMinor: number;
  expensesMinor: number;
  payrollMinor: number;
  netMinor: number;
}

/**
 * `GET /finance/pnl` — revenue − refunds − expenses − payroll from the ONE ledger (commerce),
 * per cost centre (branch scope path) and per month; nothing is stored here.
 */
export const pnl = api(
  { expose: true, auth: true, method: "GET", path: "/finance/pnl" },
  async (req: {
    from: Query<"from">;
    to: Query<"to">;
    currency?: Query<"currency">;
    branchPath?: Query<"branchPath">;
  }): Promise<{
    currency: string;
    from: string;
    to: string;
    total: PnlFiguresWire;
    branches: (PnlFiguresWire & { branchId: string | null })[];
    months: (PnlFiguresWire & { month: string })[];
    expensesByCategory: { account: string; amountMinor: number }[];
  }> =>
    guard(async () => {
      const a = me();
      if (!can(a, "reports.finance", null) && !can(a, "finance.manage", null))
        throw APIError.permissionDenied("missing permission reports.finance");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.from) || !/^\d{4}-\d{2}-\d{2}$/.test(req.to))
        throw APIError.invalidArgument("from / to are YYYY-MM-DD");
      const next = new Date(Date.parse(`${req.to}T00:00:00Z`) + 86_400_000).toISOString();
      const { transactions } = await commerce.ledgerTransactions({
        from: `${req.from}T00:00:00Z`,
        to: next,
      });
      const r = profitAndLoss(transactions as unknown as LedgerTransaction[], {
        from: req.from,
        to: req.to,
        currency: req.currency ?? "AED",
        branchId: req.branchPath ?? null,
      });
      return {
        ...r,
        branches: [...r.branches],
        months: [...r.months],
        expensesByCategory: [...r.expensesByCategory],
      };
    }),
);

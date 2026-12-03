import {
  bankTransferCsv,
  calculatePayslip,
  deliveredSessions,
  EXPENSE_CATEGORY_CODE,
  expenseAccrualEntries,
  expenseDecisionBlocker,
  expensePaymentEntries,
  isValidIban,
  monthPeriod,
  normalizeIban,
  payRunApprovalBlocker,
  payRunTotals,
  payrollAccrualEntries,
  payrollPaymentEntries,
  payslipsByBranch,
  profitAndLoss,
  validateExpenseDraft,
  validatePayProfile,
  wpsSif,
  PAY_ADJUSTMENT_KINDS,
  parseIsoDate,
  VAT_RATES_BPS,
  type ExpensePayee,
  type FileRef,
  type LedgerTransaction,
  type NotificationIntent,
  type PayAdjustmentKind,
  type PayProfile as DomainProfile,
  type QueuedJob,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError, api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import {
  commerce,
  files,
  iam,
  identity,
  notifications,
  payroll,
  scheduling,
  tenancy,
} from "~encore/clients";
import { assertClaimPayeeAllowed } from "../functions/claim-payees.function";
import { attachDocuments, nextDocuments } from "../functions/documents.function";
import { expenseOutcomeIntents } from "../functions/expense-notices.function";
import { logDeprecatedAlias, payrollCarved } from "../functions/payroll-carve.function";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { guard, coded, withCode } from "#lib/errors";
import { sendIntents } from "#lib/notify-intents";
import { pushToStaff } from "#lib/staff-push";
import {
  contentKey,
  queueJob,
  storeExportFile,
  type JobOutcome,
  type JobProgress,
} from "#lib/queued-jobs";
import { exportFiles, jobs } from "../../reporting/functions/job-ports.function";
import { jobInputs } from "../../reporting/actions/job-inputs.action";
import { financeJobRequested } from "../../../infra/topics";
import { expensesCaller, gate } from "../functions/gate.function";
import { stepUpReaders } from "../services/step-up-readers.service";
import { requireEnrolledSecondFactor } from "#lib/step-up";
import { requireStepUpFor } from "#lib/step-up-policy";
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
} from "../../../database/entities/entities";
import { writeOp, type Caller } from "./op.action";
import { getOrm } from "../../../database/orm";
import {
  expenseLookups,
  expenseView,
  loadDirectory,
  loadSettings,
  payable,
  profilesByStaff,
  profileView,
  runSummary,
  runUserIds,
  runView,
  slipView,
  vendorOwed,
  vendorView,
  wpsFileOf,
  wpsIssues,
  type Directory,
  type FinanceSettings,
} from "../services/present.service";
import { writeSettings } from "./settings.action";
import { raiseRecurring } from "../../expense_planning/actions/recurring.action";
import { createExpense } from "../functions/records.function";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type {
  BulkResultWire,
  ExpenseCategoryWire,
  ExpenseViewWire,
  FinanceSetupWire,
  PayeeInputWire,
  PayProfileViewWire,
  PayRunSummaryWire,
  PayRunViewWire,
  PayrollExportFileWire,
  PayslipViewWire,
  VendorViewWire,
} from "../functions/wire.function";

/*
 * finance endpoints. Gated by the finance-ops permissions (@academorix/iam, matching the
 * domain's FINANCE_OPS_PERMISSIONS); expenses and pay profiles are scoped to their branch.
 * Bank details are PII: every read masks them; only an export (payroll.export) carries them —
 * as a file in platform/files that only the exporting member can download, removed after a day.
 * Responses are the @academorix/api `FinanceApi` shapes (./wire.ts, pinned by
 * services/platform/service-kit/contracts-finance.test.ts); names come from ./present.ts.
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
const byName = <T extends { name: string }>(x: T, y: T) => x.name.localeCompare(y.name);

// --- settings + setup ------------------------------------------------------------------------------

/** `GET /finance/settings` */
export const financeSettings = api(
  { expose: true, auth: true, method: "GET", path: "/finance/settings", sensitive: true },
  async (): Promise<FinanceSettings> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.manage", null);
      return read(a, loadSettings);
    }),
);

/** `PATCH /finance/settings` — expense policy + WPS employer ids (expenses.manage). */
export const updateFinanceSettings = api(
  { expose: true, auth: true, method: "PATCH", path: "/finance/settings", sensitive: true },
  async (req: Idem & { patch: Partial<FinanceSettings> }): Promise<FinanceSettings> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "expenses.manage", null);
      const p = req.patch;
      for (const k of ["approvalThresholdMinor", "receiptRequiredOverMinor"] as const)
        if (p[k] !== undefined && (!Number.isSafeInteger(p[k]) || p[k]! < 0))
          throw coded.invalidArgument(
            "finance_amounts_are_whole_minor_units_zero",
            "Amounts are whole minor units, zero or more",
          );
      if (p.vendorClaimsNeedView !== undefined && typeof p.vendorClaimsNeedView !== "boolean")
        throw coded.invalidArgument("finance_api_invalid_input", "Choose on or off");
      if (p.wpsEmployerId && !/^\d{13}$/.test(p.wpsEmployerId))
        throw coded.invalidArgument(
          "finance_employer_mol_id_is_13_digits",
          "Employer MOL id is 13 digits",
        );
      if (p.wpsEmployerRoutingCode && !/^\d{9}$/.test(p.wpsEmployerRoutingCode))
        throw coded.invalidArgument("finance_routing_code_is_9_digits", "Routing code is 9 digits");
      return writeOp(
        a,
        { op: "updateFinanceSettings", key: req.idempotencyKey, request: req },
        async (tx) => {
          const next = await writeSettings(tx.em, p, a.userID);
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

/**
 * MB-8 (ACA-743, with F42 / ACA-828): who sees the whole finance directory, every staff member and
 * what each vendor is owed: a caller who can view expenses, payroll or the books. A caller who can
 * only file their own claims sees their own staff records and the vendors as a payee picker only.
 */
const seesWholeDirectory = (c: (p: Parameters<typeof can>[1]) => boolean): boolean =>
  c("expenses.view") || c("payroll.view") || c("finance.manage");

/**
 * The vendor list a submit-only caller gets: the live vendors to name as a payee, with no owed
 * figure, tax number or papers; none at all while `finance.expenses.vendorClaimsNeedView` is on
 * (such a caller can't name a vendor then).
 */
function vendorPicker(
  list: readonly Parameters<typeof vendorView>[0][],
  vendorClaimsNeedView: boolean,
  currency: string,
): VendorViewWire[] {
  if (vendorClaimsNeedView) return [];
  return list
    .filter((v) => !v.archived)
    .sort(byName)
    .map((v) => ({
      ...vendorView(v, new Map(), currency),
      taxNumber: null,
      documentFileIds: [],
    }));
}

/**
 * `GET /finance/setup` — what the finance pages need to render pickers (branches, categories,
 * vendors with what they're owed, staff, policy, VAT rates) and what the caller may do.
 */
export const financeSetup = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/setup" },
  async (): Promise<FinanceSetupWire> =>
    guard(async () => {
      const a = me();
      const c = (p: Parameters<typeof can>[1]) => can(a, p, null);
      if (!c("expenses.submit") && !c("payroll.view") && !c("finance.manage"))
        throw coded.permissionDenied(
          "finance_your_role_cannot_use_finance",
          "Your role can't use finance",
        );
      const d = await loadDirectory();
      return read(a, async (em) => {
        const s = await loadSettings(em);
        const l = await expenseLookups(em);
        const wide = seesWholeDirectory(c);
        const owed = wide ? await vendorOwed(em, d.currency) : new Map<string, number>();
        return {
          currency: d.currency,
          branches: d.branches,
          categories: [...l.categories.values()]
            .filter((x) => !x.archived)
            .sort(byName)
            .map(categoryWire),
          // MB-8 (ACA-743): a submit-only caller never reads what a vendor is owed.
          vendors: wide
            ? [...l.vendors.values()].sort(byName).map((v) => vendorView(v, owed, d.currency))
            : vendorPicker([...l.vendors.values()], s.vendorClaimsNeedView, d.currency),
          // F42 (ACA-828): a submitter who can't view expenses, payroll or finance files claims for
          // themselves only, so they get only their own staff records, never the whole list.
          staff: (wide
            ? d.staff
            : d.staff.filter((x) => x.userId != null && x.userId === a.userID)
          ).map((x) => ({ id: x.id, name: x.name })),
          policy: {
            approvalThresholdMinor: s.approvalThresholdMinor,
            receiptRequiredOverMinor: s.receiptRequiredOverMinor,
          },
          vatRates: [
            { id: "ae", label: "UAE VAT 5%", bps: VAT_RATES_BPS.AE },
            { id: "sa", label: "KSA VAT 15%", bps: VAT_RATES_BPS.SA },
            { id: "zero", label: "No VAT / out of scope", bps: 0 },
          ],
          can: {
            viewExpenses: c("expenses.view"),
            submit: c("expenses.submit"),
            approve: c("expenses.approve"),
            approveLarge: c("expenses.approve_large"),
            pay: c("expenses.pay"),
            manage: c("expenses.manage"),
            viewPayroll: c("payroll.view"),
            preparePayroll: c("payroll.prepare"),
            approvePayroll: c("payroll.approve"),
            exportPayroll: c("payroll.export"),
            managePayroll: c("payroll.manage"),
            viewReports: c("finance.manage"),
          },
        };
      });
    }),
);

// --- categories + vendors ---------------------------------------------------------------------------

const categoryWire = (c: Category): ExpenseCategoryWire => ({
  id: c.id,
  code: c.code,
  name: c.name,
  vatReclaimable: c.vatReclaimable,
  archived: c.archived,
});

/** `GET /finance/categories` */
export const categories = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/categories" },
  async (): Promise<{ categories: ExpenseCategoryWire[] }> =>
    guard(async () => {
      const a = await expensesCaller();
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
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/finance/categories" },
  async (
    req: Idem & {
      id?: string;
      code: string;
      name: string;
      vatReclaimable: boolean;
      archived?: boolean;
    },
  ): Promise<ExpenseCategoryWire> =>
    guard(async () => {
      const a = await expensesCaller();
      requirePermission(a, "expenses.manage", null);
      if (!EXPENSE_CATEGORY_CODE.test(req.code))
        throw coded.invalidArgument(
          "finance_code_lowercase_letters_and_2_40",
          "Code: lowercase letters and _ (2–40)",
        );
      if (req.name.trim().length < 2)
        throw coded.invalidArgument("finance_name_category", "Name the category");
      return writeOp(
        a,
        { op: "saveCategory", key: req.idempotencyKey, request: req },
        async (tx) => {
          let c = req.id
            ? await tx.em.findOne(CategoryRow, { id: req.id as never })
            : await tx.em.findOne(CategoryRow, { code: req.code });
          if (req.id && !c)
            throw coded.notFound("finance_category_not_found", "category not found");
          // A create never takes over another category: the code names its ledger account.
          if (!req.id && c)
            throw coded.alreadyExists(
              "finance_category_with_this_code_already_exists",
              "A category with this code already exists",
            );
          if (c && req.id && c.code !== req.code)
            throw coded.failedPrecondition(
              "finance_category_s_code_cannot_change",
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
          await tx.audit({
            action: "settings.updated",
            scopePath: rootOf(a),
            target: { type: "settings", id: c.id, label: `Expense category ${c.name}` },
            changes: [{ field: "vatReclaimable", after: c.vatReclaimable, class: "public" }],
          });
          const op = req.id ? "update" : "create";
          await announce(
            recordChanged.publish(
              recordChange(a.tenantID, rootOf(a), "expense_category", c.id, op),
            ),
          );
          return categoryWire(c);
        },
      );
    }),
);

async function presentVendor(a: Caller, id: string): Promise<VendorViewWire> {
  const d = await loadDirectory();
  return read(a, async (em) => {
    const v = await em.findOne(VendorRow, { id: id as never });
    if (!v) throw coded.notFound("finance_vendor_not_found", "vendor not found");
    return vendorView(v, await vendorOwed(em, d.currency), d.currency);
  });
}

/** `GET /finance/vendors` — with what each is owed (approved, unpaid). */
export const vendors = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/vendors" },
  async (): Promise<{ vendors: VendorViewWire[] }> =>
    guard(async () => {
      const a = await expensesCaller();
      requirePermission(a, "expenses.submit", null);
      const wide = seesWholeDirectory((p) => can(a, p, null));
      const d = await loadDirectory();
      return read(a, async (em) => {
        const rows = await em.find(VendorRow, {}, { orderBy: { name: "asc" } });
        // MB-8 (ACA-743): a submit-only caller gets the payee picker, never what a vendor is owed.
        if (!wide)
          return {
            vendors: vendorPicker(rows, (await loadSettings(em)).vendorClaimsNeedView, d.currency),
          };
        const owed = await vendorOwed(em, d.currency);
        return { vendors: rows.map((v) => vendorView(v, owed, d.currency)) };
      });
    }),
);

/** `POST /finance/vendors` */
export const saveVendor = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/finance/vendors",
    tags: ["financial"],
  },
  async (
    req: Idem & {
      id?: string;
      name: string;
      taxNumber: string | null;
      defaultCategoryId?: string | null;
      archived?: boolean;
      /** The vendor's papers; replaces the list (omit to keep it). New ids: own `finance_document` uploads. */
      documentFileIds?: string[];
    },
  ): Promise<VendorViewWire> =>
    guard(async () => {
      const a = await expensesCaller();
      requirePermission(a, "expenses.manage", null);
      if (req.name.trim().length < 2)
        throw coded.invalidArgument("finance_name_vendor", "Name the vendor");
      const trn = req.taxNumber?.replace(/\s+/g, "") || null;
      if (trn && !/^\d{15}$/.test(trn))
        throw coded.invalidArgument(
          "finance_trn_vat_number_is_15_digits",
          "A TRN / VAT number is 15 digits",
        );
      if (req.defaultCategoryId) fromPublicId("expenseCategory", req.defaultCategoryId);
      const id = await writeOp(
        a,
        { op: "saveVendor", key: req.idempotencyKey, request: req },
        async (tx) => {
          let v = req.id ? await tx.em.findOne(VendorRow, { id: req.id as never }) : null;
          if (req.id && !v) throw coded.notFound("finance_vendor_not_found", "vendor not found");
          const docs = await nextDocuments(a.userID, req.documentFileIds, v?.documentFileIds ?? []);
          if (
            req.defaultCategoryId &&
            !(await tx.em.findOne(CategoryRow, { id: req.defaultCategoryId as never }))
          )
            throw coded.invalidArgument("finance_unknown_category", "Unknown category");
          const fields = {
            name: req.name.trim(),
            taxNumber: trn,
            defaultCategoryId: (req.defaultCategoryId ?? null) as never,
            archived: req.archived ?? v?.archived ?? false,
            documentFileIds: docs.ids,
          };
          if (v) Object.assign(v, fields);
          else
            v = tx.em.create(VendorRow, {
              id: newPublicId("vendor"),
              tenantId: a.tenantID as never,
              ...fields,
            });
          await attachDocuments(v.id, docs.added);
          await tx.audit({
            action: "vendor.saved",
            scopePath: rootOf(a),
            target: { type: "vendor", id: v.id, label: v.name },
            changes: [{ field: "taxNumber", after: v.taxNumber, class: "internal" }],
          });
          const op = req.id ? "update" : "create";
          await announce(
            recordChanged.publish(recordChange(a.tenantID, rootOf(a), "vendor", v.id, op)),
          );
          return v.id as string;
        },
      );
      return presentVendor(a, id);
    }),
);

// --- expenses ----------------------------------------------------------------------------------------

const STATUSES = ["submitted", "approved", "rejected", "paid"];

export async function presentExpenses(a: Caller, rows: Expense[]): Promise<ExpenseViewWire[]> {
  const d = await loadDirectory(rows.flatMap((e) => [e.submittedBy, e.decidedBy]));
  return read(a, async (em) => {
    const s = await loadSettings(em);
    const l = await expenseLookups(em);
    return rows.map((e) => expenseView(a, e, s, d, l));
  });
}

/**
 * `GET /finance/expenses` — under the caller's granted scopes (expenses.view); a submitter
 * without expenses.view sees only their own claims. Raises due recurring expenses first.
 */
export const expenses = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/expenses" },
  async (req: {
    status?: Query<"status">;
    branchId?: Query<"branchId">;
  }): Promise<{ expenses: ExpenseViewWire[] }> =>
    guard(async () => {
      const a = await expensesCaller();
      const all = can(a, "expenses.view", null);
      if (!all && !can(a, "expenses.submit", null))
        throw coded.permissionDenied(
          "finance_missing_permission_expenses_view",
          "missing permission expenses.view",
        );
      if (req.status && !STATUSES.includes(req.status))
        throw coded.invalidArgument(
          "finance_status_is_submitted_approved_rejected_or_paid",
          "status is submitted, approved, rejected or paid",
        );
      if (req.branchId) fromPublicId("scope", req.branchId);
      await raiseRecurring(a);
      const where = {
        ...(req.status ? { status: req.status } : {}),
        ...(req.branchId ? { scopeId: req.branchId as never } : {}),
        ...(all ? {} : { submittedBy: a.userID as never }),
      };
      const rows = await (all ? readScoped : read)(a, (em) =>
        em.find(ExpenseRow, where, {
          orderBy: { incurredOn: "desc", number: "desc" },
          limit: 500,
        }),
      );
      return { expenses: await presentExpenses(a, rows) };
    }),
);

/** `GET /finance/expenses/:id` */
export const expense = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/expenses/:id" },
  async ({ id }: { id: string }): Promise<ExpenseViewWire> =>
    guard(async () => {
      const a = await expensesCaller();
      const all = can(a, "expenses.view", null);
      if (!all && !can(a, "expenses.submit", null))
        throw coded.permissionDenied(
          "finance_missing_permission_expenses_view",
          "missing permission expenses.view",
        );
      fromPublicId("expense", id);
      const e = await (all ? readScoped : read)(a, (em) =>
        em.findOne(ExpenseRow, { id: id as never }),
      );
      if (!e || (!all && e.submittedBy !== a.userID))
        throw coded.notFound("finance_expense_not_found", "expense not found");
      return (await presentExpenses(a, [e]))[0]!;
    }),
);

interface SubmitExpenseRequest extends Idem {
  branchScopeId: string;
  categoryId: string;
  payee: PayeeInputWire & { userId?: string | null };
  description: string;
  incurredOn: string;
  totalMinor: number;
  vatRateBps: number;
  receipt: FileRef | null;
  /** Defaults to the academy's reporting currency. */
  currency?: string;
  /** Whether the receipt is the supplier's tax invoice; defaults to "a receipt is attached". */
  taxInvoice?: boolean;
}

/** `POST /finance/expenses` — submit a bill or a reimbursement claim (VAT split + reclaim decided now). */
export const submitExpense = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/finance/expenses" },
  async (req: SubmitExpenseRequest): Promise<ExpenseViewWire> =>
    guard(async () => {
      const a = await expensesCaller();
      fromPublicId("scope", req.branchScopeId);
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      requirePermission(a, "expenses.submit", scope.path);
      if (req.receipt) {
        // A receipt is a real upload by the caller: right purpose, clean, then attached to the expense.
        const [f] = (await files.fileInfo({ fileIds: [req.receipt.fileId] })).files;
        if (!f || f.uploadedBy !== a.userID)
          throw coded.notFound("finance_file_not_found", "file not found");
        if (f.purpose !== "expense_receipt")
          throw coded.invalidArgument(
            "finance_choose_file_uploaded_as_expense",
            "Choose a file uploaded as an expense receipt",
          );
        if (f.status !== "clean")
          throw coded.failedPrecondition(
            "finance_api_not_allowed_now",
            f.status === "infected"
              ? "This file failed the virus scan"
              : "The receipt is still being checked; try again in a moment",
          );
      }
      const d = await loadDirectory();
      const payee: ExpensePayee =
        req.payee.kind === "vendor"
          ? { kind: "vendor", vendorId: req.payee.vendorId as never }
          : { kind: "staff", staffId: req.payee.staffId as never };
      const staff = req.payee.kind === "staff" ? d.staffEntry(req.payee.staffId) : undefined;
      // F42: a submitter without expenses.view files a claim for themselves only. The payee comes from
      // AuthData, never from the request: the staff member must be the caller's own record and the
      // payee user is the caller.
      const ownClaimOnly = !can(a, "expenses.view", scope.path);
      if (ownClaimOnly && req.payee.kind === "staff") {
        // Every staff record of the caller counts (a person can hold more than one), not only the first.
        const claimedStaffId = req.payee.staffId;
        const ownRecords = d.staff.filter((s) => s.userId === a.userID);
        if (!ownRecords.length)
          throw coded.permissionDenied(
            "finance_claim_for_yourself_only",
            "You have no staff record to file a claim for",
          );
        if (!ownRecords.some((s) => s.id === claimedStaffId))
          throw coded.permissionDenied(
            "finance_claim_for_yourself_only",
            "You can only file a claim for yourself",
          );
      }
      // A staff id the directory doesn't know is refused whenever the directory has entries; a
      // client-sent user id never stands in for it (it feeds the self-approve and self-pay checks).
      if (req.payee.kind === "staff" && !staff && d.staff.length)
        throw coded.invalidArgument("finance_unknown_staff_member", "Unknown staff member");
      // MS-3 (ACA-814): with `finance.expenses.vendorClaimsNeedView` on, a vendor needs
      // expenses.view and a branch manager names only staff in their grants. The payee user is
      // the directory's, never a client-sent id.
      if ((await read(a, loadSettings)).vendorClaimsNeedView)
        await assertClaimPayeeAllowed(
          a,
          scope.path,
          req.payee.kind === "vendor"
            ? { kind: "vendor" }
            : { kind: "staff", userId: staff?.userId ?? null },
        );
      const id = await writeOp(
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
          if (first) throw coded.invalidArgument("finance_api_invalid_input", first);
          const cat = await tx.em.findOne(CategoryRow, {
            id: req.categoryId as never,
            archived: false,
          });
          if (!cat) throw coded.invalidArgument("finance_unknown_category", "Unknown category");
          const vendor =
            req.payee.kind === "vendor"
              ? await tx.em.findOne(VendorRow, { id: req.payee.vendorId as never })
              : null;
          if (req.payee.kind === "vendor" && !vendor)
            throw coded.invalidArgument("finance_unknown_vendor", "Unknown vendor");
          if (vendor?.archived)
            throw coded.failedPrecondition(
              "finance_this_vendor_is_archived_restore_it",
              "This vendor is archived — restore it to bill it",
            );
          const e = await createExpense(tx, {
            scope: { id: scope.id, path: scope.path },
            category: cat,
            payee:
              req.payee.kind === "vendor"
                ? { kind: "vendor", vendor: vendor! }
                : {
                    kind: "staff",
                    staffId: req.payee.staffId,
                    // A staff member found in the directory decides the payee user; a client-sent user id only stands in when the
                    // directory has no such staff member (an empty directory).
                    userId: ownClaimOnly
                      ? a.userID
                      : staff
                        ? (staff.userId ?? null)
                        : (req.payee.userId ?? null),
                  },
            description: req.description,
            incurredOn: req.incurredOn,
            currency: req.currency ?? d.currency,
            totalMinor: req.totalMinor,
            vatRateBps: req.vatRateBps,
            receipt: req.receipt,
            taxInvoice: req.taxInvoice ?? req.receipt !== null,
            submittedBy: a.userID,
            submittedAt: tx.now,
          });
          if (req.receipt)
            await files.attachFiles({
              fileIds: [req.receipt.fileId],
              ownerId: e.id as string,
              readers: [],
            });
          return e.id as string;
        },
      );
      const e = await read(a, (em) => em.findOne(ExpenseRow, { id: id as never }));
      if (!e) throw coded.notFound("finance_expense_not_found", "expense not found");
      await announce(
        recordChanged.publish(recordChange(a.tenantID, e.scopePath, "expense", e.id, "create")),
      );
      const view = (await presentExpenses(a, [e]))[0]!;
      if (e.status === "submitted") await notifyApprovers(e, view.overThreshold);
      return view;
    }),
);

/**
 * NL5: tell the claimant (and a different person reimbursed) that a claim was decided or paid
 * (rules: `expense-notices.ts`). A new claim reaches its reviewers through `notifyApprovers`
 * (spec 054 B5), not here, so nobody is told twice.
 * Best effort, after the write committed and outside its transaction: a failed lookup or
 * hand-off never fails the claim.
 */
async function tellExpenses(
  a: Caller,
  ids: readonly string[],
  change: "approved" | "rejected" | "paid",
): Promise<void> {
  if (ids.length === 0) return;
  try {
    const rows = await read(a, (em) => em.find(ExpenseRow, { id: { $in: [...ids] as never[] } }));
    const at = new Date().toISOString();
    const facts = (e: Expense) => ({
      id: e.id as string,
      submittedBy: e.submittedBy as string,
      payeeUserId: (e.payeeUserId as string | null) ?? null,
    });
    const intents: NotificationIntent[] = [];
    for (const e of rows)
      if (e.status === change)
        intents.push(
          ...expenseOutcomeIntents({ expense: facts(e), change, actorUserId: a.userID, at }),
        );
    await sendIntents((r, o) => notifications.emitIntents(r, o), intents, "finance");
  } catch (e) {
    warn("finance: expense notice not sent", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}

/**
 * Spec 054 B5: a submitted expense pushes `staff.expense_submitted` to the people who can decide
 * it — `expenses.approve` holders in its branch's scope, or `expenses.approve_large` over the
 * academy's threshold — never the submitter or the payee. Kind-only copy: no amount, no payee.
 */
export async function notifyApprovers(e: Expense, overThreshold: boolean): Promise<void> {
  await pushToStaff(
    {
      holders: (req) => iam.permissionHolders(req),
      emit: (req) => notifications.emitIntents(req),
    },
    {
      kind: "expense_submitted",
      recordId: e.id,
      data: { expenseId: e.id },
      permissions: [overThreshold ? "expenses.approve_large" : "expenses.approve"],
      scopePath: e.scopePath,
      exceptUserIds: [e.submittedBy as string, (e.payeeUserId as string | null) ?? null],
    },
  );
}

async function bulk(ids: string[], fn: (id: string) => Promise<unknown>): Promise<BulkResultWire> {
  if (ids.length === 0)
    throw coded.invalidArgument(
      "finance_select_at_least_one_expense",
      "Select at least one expense",
    );
  if (ids.length > 200)
    throw coded.invalidArgument("finance_most_200_at_time", "At most 200 at a time");
  const out: BulkResultWire = { ok: [], failed: [] };
  for (const id of ids)
    try {
      await fn(id);
      out.ok.push(id);
    } catch (e) {
      out.failed.push({ id, message: e instanceof Error ? e.message : "failed" });
    }
  return out;
}

async function scopedExpense(tx: { em: EntityManager; a: Caller }, id: string) {
  fromPublicId("expense", id);
  const e = await tx.em.findOne(ExpenseRow, { id: id as never });
  if (!e || !within(tx.a, e.scopePath))
    throw coded.notFound("finance_expense_not_found", "expense not found");
  return e;
}

/**
 * `POST /finance/expenses/decide` — approve / reject (four eyes: never the submitter, never your
 * own reimbursement; over the threshold only `expenses.approve_large`). Approval accrues:
 * Dr expense:<code> (+ non-reclaimable VAT), Dr vat_input, Cr payable:<payee>.
 */
export const decideExpenses = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/finance/expenses/decide" },
  async (
    req: Idem & { ids: string[]; approve: boolean; note?: string | null },
  ): Promise<BulkResultWire> =>
    guard(async () => {
      const a = await expensesCaller();
      requirePermission(a, "expenses.approve", null);
      const out = await bulk(req.ids, (id) =>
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
            if (blocker) throw coded.failedPrecondition("finance_api_not_allowed_now", blocker);
            if (!req.approve && !req.note?.trim())
              throw coded.invalidArgument("finance_say_why_it_s_rejected", "Say why it's rejected");
            e.status = req.approve ? "approved" : "rejected";
            e.decidedBy = a.userID as never;
            e.decidedAt = tx.now;
            e.decisionNote = req.note?.trim() || null;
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
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, e.scopePath, "expense", e.id, "update"),
              ),
            );
          },
        ),
      );
      await tellExpenses(a, out.ok, req.approve ? "approved" : "rejected");
      return out;
    }),
);

const payeeOf = (e: Expense): ExpensePayee =>
  e.payeeKind === "vendor"
    ? { kind: "vendor", vendorId: e.payeeId as never }
    : { kind: "staff", staffId: e.payeeId as never };

/** `POST /finance/expenses/pay` — mark approved expenses paid: Dr payable, Cr bank. */
export const payExpenses = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/finance/expenses/pay",
    tags: ["financial"],
  },
  async (req: Idem & { ids: string[] }): Promise<BulkResultWire> =>
    guard(async () => {
      const a = await expensesCaller();
      requirePermission(a, "expenses.pay", null);
      const out = await bulk(req.ids, (id) =>
        writeOp(
          a,
          { op: "payExpense", key: `${req.idempotencyKey}.${id}`, request: { id } },
          async (tx) => {
            const e = await scopedExpense(tx, id);
            requirePermission(a, "expenses.pay", e.scopePath);
            if (e.status !== "approved")
              throw coded.failedPrecondition(
                "finance_only_approved_expense_can_be_paid",
                "Only an approved expense can be paid",
              );
            if (e.payeeUserId && e.payeeUserId === a.userID)
              throw coded.failedPrecondition(
                "finance_you_cannot_pay_your_own_reimbursement",
                "You can't pay your own reimbursement",
              );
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
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, e.scopePath, "expense", e.id, "update"),
              ),
            );
          },
        ),
      );
      await tellExpenses(a, out.ok, "paid");
      return out;
    }),
);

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

/** `GET /finance/pay-profiles` — masked bank details. */
export const payProfiles = api(
  { expose: true, auth: true, method: "GET", path: "/finance/pay-profiles", sensitive: true },
  async (): Promise<{ profiles: PayProfileViewWire[] }> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.payProfiles", target: "payroll.payProfiles" });
        return payroll.payProfiles();
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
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

/** `POST /finance/pay-profiles` — create / update (payroll.manage). Bank fields are PII: the audit keeps the masked view. */
export const savePayProfile = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/finance/pay-profiles",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: SavePayProfileRequest): Promise<PayProfileViewWire> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.savePayProfile", target: "payroll.savePayProfile" });
        return payroll.savePayProfile(req);
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      fromPublicId("staff", req.staffId);
      fromPublicId("scope", req.branchScopeId);
      parseIsoDate(req.startsOn, "startsOn");
      if (req.endsOn) parseIsoDate(req.endsOn, "endsOn");
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      requirePermission(a, "payroll.manage", scope.path);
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
async function sessionsFor(
  em: EntityManager,
  from: string,
  to: string,
  now: Date,
  tenantUuid: string,
) {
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
  const regs = await em.execute<{ event_id: string; state: string }[]>(
    `SELECT event_id::text AS event_id, state FROM registers WHERE tenant_id = ?::uuid`,
    [tenantUuid],
  );
  const state = new Map(regs.map((r) => [r.event_id, r.state]));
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
  return read(a, async (em) => runView(a, r, d, await loadSettings(em), await profilesByStaff(em)));
}

/** `GET /finance/payroll/preview?month=` — what a run for the month would pay today; nothing is saved. */
export const payrollPreview = api(
  { expose: true, auth: true, method: "GET", path: "/finance/payroll/preview", sensitive: true },
  async (req: { month: Query<"month"> }): Promise<{ payslips: PayslipViewWire[] }> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.payrollPreview", target: "payroll.payrollPreview" });
        return payroll.payrollPreview({ month: req.month });
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
      const period = monthOk(req.month);
      const d = await loadDirectory();
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      return read(a, async (em) => {
        const sessions = await sessionsFor(em, period.start, period.end, new Date(), tenantUuid);
        const slips = await slipsFor(em, d.currency, period, [], sessions);
        const profiles = await profilesByStaff(em);
        return { payslips: slips.map((s) => slipView(s, d, profiles, [])) };
      });
    }),
);

/** `GET /finance/pay-runs` */
export const payRuns = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/pay-runs" },
  async (): Promise<{ runs: PayRunSummaryWire[] }> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.payRuns", target: "payroll.payRuns" });
        return payroll.payRuns();
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
      const rows = await read(a, (em) =>
        em.find(PayRunRow, {}, { orderBy: { periodStart: "desc" } }),
      );
      const d = await loadDirectory(rows.flatMap(runUserIds));
      return { runs: rows.map((r) => runSummary(r, d)) };
    }),
);

/** `GET /finance/pay-runs/:id` */
export const payRun = api(
  { expose: true, auth: true, method: "GET", path: "/finance/pay-runs/:id", sensitive: true },
  async ({ id }: { id: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.payRun", target: "payroll.payRun" });
        return payroll.payRun({ id });
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.view", null);
      fromPublicId("payRun", id);
      return presentRun(a, id);
    }),
);

/** `POST /finance/pay-runs` — prepare (or recalculate) a month's draft run (payroll.prepare). */
export const preparePayRun = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/finance/pay-runs",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: Idem & { month: string; currency?: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.preparePayRun", target: "payroll.preparePayRun" });
        return payroll.preparePayRun(req);
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.prepare", null);
      const period = monthOk(req.month);
      const d = await loadDirectory();
      const currency = req.currency ?? d.currency;
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const sessions = await read(a, (em) =>
        sessionsFor(em, period.start, period.end, new Date(), tenantUuid),
      );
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

/** `POST /finance/pay-runs/:id/adjustments` — add (or `remove`) a bonus / deduction while draft; payslips recalculate. */
export const adjustPayRun = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/finance/pay-runs/:id/adjustments",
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
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.adjustPayRun", target: "payroll.adjustPayRun" });
        return payroll.adjustPayRun(req);
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.prepare", null);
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
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const sessions = await read(a, (em) =>
        sessionsFor(em, r0.periodStart, r0.periodEnd, new Date(), tenantUuid),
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
 * `PUT /finance/pay-runs/:id/approve` — four eyes (never the preparer; payroll.approve = owner /
 * admin). Accrues one ledger transaction per branch: Dr payroll_expense, Cr wages_payable:<stf>,
 * Cr payroll_withholdings.
 */
export const approvePayRun = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/finance/pay-runs/:id/approve",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: Idem & { id: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.approvePayRun", target: "payroll.approvePayRun" });
        return payroll.approvePayRun(req);
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.approve", null);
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
  s: FinanceSettings,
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

/**
 * `POST /finance/pay-runs/:id/export` — the bank transfer CSV or the UAE WPS SIF. The only place
 * full IBANs / MOL ids leave the service. Row 20.14: a background job — the request checks the
 * run and answers the job at once; finance's worker (`jobs.ts`) builds the file as the same
 * member, stores it in platform/files (purpose `export`: downloadable by that member alone,
 * removed after one day — never in the idempotency table) and moves an approved run to exported.
 * The audit records who, format and headcount only.
 */
export const exportPayRun = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/finance/pay-runs/:id/export",
    tags: ["financial"],
  },
  async (req: Idem & { id: string; format: "bank_csv" | "wps_sif" }): Promise<QueuedJob> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.export", null);
      // Row 20.7: a payroll export (bank details) needs a passkey or two-step verification.
      await requireEnrolledSecondFactor(a, () => identity.secondFactorEnrolled());
      // ACA-3565: the payroll bank file is always asked (a passkey or app code, again after 10 min).
      // ACA-3978: an API key, a delegated caller (chat write, OAuth app) or a support session is
      // refused, flag or not (a support session is refused first by the impersonation guard: the
      // endpoint is tagged financial; this is defence in depth).
      await requireStepUpFor(a, "payrollBankFile", stepUpReaders(a.tenantID));
      fromPublicId("payRun", req.id);
      if (req.format !== "bank_csv" && req.format !== "wps_sif")
        throw coded.invalidArgument(
          "finance_format_is_bank_csv_or_wps_sif",
          "format is bank_csv or wps_sif",
        );
      if (!req.idempotencyKey)
        throw coded.invalidArgument(
          "idempotency_key_required",
          "Idempotency-Key header is required",
        );
      // ACA-2800: with carve.payroll.enabled on, the run lives in the payroll service; this
      // endpoint keeps the queued job (finance's worker) and asks payroll for the run's state.
      const carved = await payrollCarved();
      if (carved)
        logDeprecatedAlias({ alias: "finance.exportPayRun", target: "payroll.payRunExportState" });
      const run = carved
        ? await payroll.payRunExportState({ id: req.id })
        : await read(a, (em) => em.findOne(PayRunRow, { id: req.id as never }));
      if (!run) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
      if (!exportReady(run.status))
        throw coded.failedPrecondition(
          "finance_approve_run_before_exporting_it",
          "Approve the run before exporting it",
        );
      return {
        jobId: await queueJob({
          jobs,
          store: jobInputs,
          actor: a,
          kind: "export",
          label: `${run.number} ${req.format === "wps_sif" ? "WPS file" : "bank file"}`,
          total: null,
          link: null,
          service: "finance",
          // V3: the same file for the same member once at a time; one export of a run at a time
          // (it moves the run to exported).
          dedupeKey: `exportPayRun:${contentKey(a.userID, req.id, req.format)}`,
          lockKey: `exportPayRun:${req.id}`,
          op: "exportPayRun",
          input: { id: req.id, format: req.format, idempotencyKey: req.idempotencyKey },
          publish: (m) => financeJobRequested.publish(m),
        }),
      };
    }),
);

/** The background run of a queued pay-run export (`jobs.ts`), as the member who started it. */
export async function runPayRunExport(
  a: Caller,
  jobId: string,
  input: { id: string; format: "bank_csv" | "wps_sif"; idempotencyKey: string },
  progress?: JobProgress,
): Promise<JobOutcome> {
  // Checked again: the member's role or the run may have changed since the request.
  requirePermission(a, "payroll.export", null);
  fromPublicId("payRun", input.id);
  if (await payrollCarved()) return runCarvedPayRunExport(a, jobId, input, progress);
  const d = await loadDirectory();
  const built = await read(a, async (em) => {
    const r = await em.findOne(PayRunRow, { id: input.id as never });
    if (!r) throw coded.notFound("finance_pay_run_not_found", "pay run not found");
    if (!exportReady(r.status))
      throw coded.failedPrecondition(
        "finance_approve_run_before_exporting_it",
        "Approve the run before exporting it",
      );
    const file = buildExport(r, input.format, await loadSettings(em), await profilesByStaff(em), d);
    return { file, people: payable(r).length };
  });
  // V2: a resumed export finishes with the file an earlier attempt already stored.
  const fileId = await storeExportFile(exportFiles, jobId, built.file, progress);
  try {
    await writeOp(
      a,
      {
        op: "exportPayRun",
        key: input.idempotencyKey,
        request: { id: input.id, format: input.format },
      },
      async (tx) => {
        const r = await tx.em.findOne(PayRunRow, { id: input.id as never });
        if (!r || !exportReady(r.status))
          throw coded.failedPrecondition(
            "finance_approve_run_before_exporting_it",
            "Approve the run before exporting it",
          );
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
            { field: "format", after: input.format, class: "public" },
            { field: "filename", after: built.file.filename, class: "public" },
            { field: "headcount", after: built.people, class: "public" },
          ],
        });
        if (r.status === "exported")
          await announce(
            recordChanged.publish(recordChange(a.tenantID, rootOf(a), "pay_run", r.id, "update")),
          );
        return null;
      },
    );
  } catch (e) {
    // The export wasn't recorded, so its file (full bank details) must not stay behind.
    await files.removeOwnedFiles({ ownerId: jobId, purpose: "export" }).catch(() => undefined);
    throw e;
  }
  return { fileId };
}

/**
 * The carved run of a queued pay-run export (ACA-2800): the payroll service builds the file (the
 * only call that carries full bank values, in memory, as the same member), this worker stores it
 * in platform/files for that member alone and then has payroll record the export (status moves to
 * exported; the audit keeps who, format and headcount only). A failed record removes the stored
 * file, exactly as the local path does.
 */
async function runCarvedPayRunExport(
  a: Caller,
  jobId: string,
  input: { id: string; format: "bank_csv" | "wps_sif"; idempotencyKey: string },
  progress?: JobProgress,
): Promise<JobOutcome> {
  const built = await payroll.buildPayRunExport({ id: input.id, format: input.format });
  // V2: a resumed export finishes with the file an earlier attempt already stored.
  const fileId = await storeExportFile(exportFiles, jobId, built.file, progress);
  try {
    await payroll.recordPayRunExport({
      id: input.id,
      format: input.format,
      filename: built.file.filename,
      people: built.people,
      idempotencyKey: input.idempotencyKey,
    });
  } catch (e) {
    // The export wasn't recorded, so its file (full bank details) must not stay behind.
    await files.removeOwnedFiles({ ownerId: jobId, purpose: "export" }).catch(() => undefined);
    throw e;
  }
  return { fileId };
}

/** `PUT /finance/pay-runs/:id/paid` — after the bank confirms: Dr wages_payable, Cr bank (per branch). */
export const markPayRunPaid = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/finance/pay-runs/:id/paid",
    sensitive: true,
    tags: ["financial"],
  },
  async (req: Idem & { id: string }): Promise<PayRunViewWire> =>
    guard(async () => {
      // ACA-2800: served by the payroll service while carve.payroll.enabled is on.
      if (await payrollCarved()) {
        logDeprecatedAlias({ alias: "finance.markPayRunPaid", target: "payroll.markPayRunPaid" });
        return payroll.markPayRunPaid(req);
      }
      const a = me();
      await gate.requireModule("payroll", a.tenantID);
      requirePermission(a, "payroll.export", null);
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
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/pnl" },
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
      await gate.requireModule("financeOps", a.tenantID);
      if (!can(a, "reports.finance", null) && !can(a, "finance.manage", null))
        throw coded.permissionDenied(
          "finance_missing_permission_reports_finance",
          "missing permission reports.finance",
        );
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.from) || !/^\d{4}-\d{2}-\d{2}$/.test(req.to))
        throw coded.invalidArgument("finance_are_yyyy_mm_dd", "from / to are YYYY-MM-DD");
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

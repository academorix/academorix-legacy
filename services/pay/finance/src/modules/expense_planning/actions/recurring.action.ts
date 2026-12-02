import { dueOccurrences, validateExpenseDraft, type RecurrenceCadence } from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { can, requirePermission } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import {
  CategoryRow,
  RecurringRow,
  VendorRow,
  type Recurring,
} from "../../../database/entities/entities";
import { expensesCaller } from "../../finance/functions/gate.function";
import { DERIVED_KEY, writeOp, type Caller, type Tx } from "../../finance/actions/op.action";
import { getOrm } from "../../../database/orm";
import { attachDocuments, nextDocuments } from "../../finance/functions/documents.function";
import {
  expenseLookups,
  loadDirectory,
  recurringView,
} from "../../finance/services/present.service";
import { createExpense } from "../../finance/functions/records.function";
import type {
  PayeeInputWire,
  RecurringExpenseViewWire,
} from "../../finance/functions/wire.function";

/*
 * Recurring expenses (rent, utilities, subscriptions). A template raises a submitted expense on
 * each due date — lazily, whenever the expenses or recurring lists are read and when a template
 * is saved — idempotent by the template's `generated` counter, under a per-template lock.
 * Past occurrences are history: an edit changes future ones only (cadence + start are kept).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const CADENCES: readonly RecurrenceCadence[] = ["monthly", "quarterly", "yearly"];

/** Raise every due occurrence of every active template, in `tx`. Returns how many were raised. */
export async function raiseDue(tx: Tx): Promise<number> {
  const templates = await tx.em.find(
    RecurringRow,
    { active: true },
    { filters: { scope: false }, orderBy: { id: "asc" } },
  );
  let raised = 0;
  for (const t of templates) {
    const due = dueOccurrences(
      {
        startsOn: t.startsOn,
        cadence: t.cadence as RecurrenceCadence,
        endsOn: t.endsOn ?? null,
        generated: t.generated,
        active: t.active,
      },
      tx.today,
    );
    if (due.length === 0) continue;
    await tx.em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [`recurring:${t.id}`]);
    await tx.em.refresh(t);
    const category = await tx.em.findOne(CategoryRow, { id: t.categoryId });
    const vendor =
      t.payeeKind === "vendor" ? await tx.em.findOne(VendorRow, { id: t.payeeId as never }) : null;
    if (!category || (t.payeeKind === "vendor" && !vendor)) continue;
    for (const occ of due) {
      if (occ.index < t.generated) continue;
      await createExpense(tx, {
        scope: { id: t.scopeId, path: t.scopePath },
        category,
        payee:
          vendor !== null
            ? { kind: "vendor", vendor }
            : { kind: "staff", staffId: t.payeeId, userId: t.payeeUserId ?? null },
        description: `${t.description} (${occ.on.slice(0, 7)})`,
        incurredOn: occ.on,
        currency: t.currency,
        totalMinor: t.totalMinor,
        vatRateBps: t.vatRateBps,
        // No file is invented: attach the tax invoice on the raised expense to reclaim its VAT.
        receipt: null,
        taxInvoice: false,
        submittedBy: t.createdBy,
        submittedAt: new Date(`${occ.on}T06:00:00.000Z`),
        recurringId: t.id,
      });
      t.generated = occ.index + 1;
      raised++;
    }
  }
  return raised;
}

/** Raise due occurrences for the caller's tenant (once per day per tenant; failures only log). */
export async function raiseRecurring(a: Caller): Promise<void> {
  try {
    const today = new Date().toISOString().slice(0, 10);
    await writeOp(
      a,
      {
        op: "raiseRecurring",
        key: `recurring:${today}`,
        request: { today },
        actorKey: DERIVED_KEY,
      },
      (tx) => raiseDue(tx),
    );
  } catch (e) {
    warn("finance: raising recurring expenses deferred", {
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

async function present(a: Caller, rows: Recurring[]): Promise<RecurringExpenseViewWire[]> {
  const d = await loadDirectory();
  const l = await withTenant(await getOrm(), a, expenseLookups);
  return rows.map((r) => recurringView(r, d, l));
}

/** `GET /finance/recurring` — the templates under the caller's scopes (expenses.view). */
export const recurringExpenses = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/recurring" },
  async (): Promise<{ items: RecurringExpenseViewWire[] }> =>
    guard(async () => {
      const a = await expensesCaller();
      requirePermission(a, "expenses.view", null);
      await raiseRecurring(a);
      const rows = await withScope(await getOrm(), a, (em) =>
        em.find(RecurringRow, {}, { orderBy: { description: "asc", id: "asc" } }),
      );
      return { items: await present(a, rows) };
    }),
);

interface SaveRecurringRequest extends Idem {
  id?: string;
  branchScopeId: string;
  categoryId: string;
  payee: PayeeInputWire;
  description: string;
  totalMinor: number;
  vatRateBps: number;
  cadence: string;
  startsOn: string;
  endsOn: string | null;
  active?: boolean;
  /** The contract / lease; replaces the list (omit to keep it). New ids: own `finance_document` uploads. */
  documentFileIds?: string[];
}

/** `POST /finance/recurring` — create / edit a template (expenses.manage); raises what is due. */
export const saveRecurringExpense = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/finance/recurring" },
  async (req: SaveRecurringRequest): Promise<RecurringExpenseViewWire> =>
    guard(async () => {
      const a = await expensesCaller();
      requirePermission(a, "expenses.manage", null);
      if (req.id && !/^rex_[0-9a-z]{26}$/.test(req.id))
        throw coded.invalidArgument(
          "finance_expected_recurring_expense_id_rex",
          "Expected a recurring expense id (rex_…)",
        );
      fromPublicId("expenseCategory", req.categoryId);
      if (!CADENCES.includes(req.cadence as RecurrenceCadence))
        throw coded.invalidArgument(
          "finance_cadence_is_monthly_quarterly_or_yearly",
          "Cadence is monthly, quarterly or yearly",
        );
      const errors = validateExpenseDraft(
        {
          branchScopeId: req.branchScopeId,
          categoryId: req.categoryId,
          payee: req.payee as never,
          description: req.description,
          incurredOn: req.startsOn,
          totalMinor: req.totalMinor,
          vatRateBps: req.vatRateBps,
          // A recurring contract stands in for the receipt; each raised expense takes its own.
          receipt: { fileId: "contract", name: "contract", contentType: null, sizeBytes: null },
        },
        "9999-12-31",
      );
      if (req.endsOn && req.endsOn < req.startsOn) errors.endsOn = "Ends before it starts.";
      const first = Object.values(errors)[0];
      if (first) throw coded.invalidArgument("finance_recurring_invalid_input", first);
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      requirePermission(a, "expenses.manage", scope.path);
      const d = await loadDirectory();
      const staff = req.payee.kind === "staff" ? d.staffEntry(req.payee.staffId) : undefined;
      if (req.payee.kind === "staff" && !staff && d.staff.length > 0)
        throw coded.invalidArgument("finance_unknown_staff_member", "Unknown staff member");
      const id = await writeOp(
        a,
        { op: "saveRecurringExpense", key: req.idempotencyKey, request: req },
        async (tx) => {
          const cat = await tx.em.findOne(CategoryRow, { id: req.categoryId as never });
          if (!cat) throw coded.invalidArgument("finance_unknown_category", "Unknown category");
          if (
            req.payee.kind === "vendor" &&
            !(await tx.em.findOne(VendorRow, { id: req.payee.vendorId as never }))
          )
            throw coded.invalidArgument("finance_unknown_vendor", "Unknown vendor");
          const existing = req.id
            ? await tx.em.findOne(RecurringRow, { id: req.id }, { filters: { scope: false } })
            : null;
          if (req.id && (!existing || !can(a, "expenses.manage", existing.scopePath)))
            throw coded.notFound(
              "finance_recurring_expense_not_found",
              "recurring expense not found",
            );
          const docs = await nextDocuments(
            a.userID,
            req.documentFileIds,
            existing?.documentFileIds ?? [],
          );
          const fields = {
            scopeId: scope.id as never,
            scopePath: scope.path,
            categoryId: cat.id as never,
            payeeKind: req.payee.kind,
            payeeId: req.payee.kind === "vendor" ? req.payee.vendorId : req.payee.staffId,
            payeeUserId: (staff?.userId ?? null) as never,
            description: req.description.trim(),
            totalMinor: req.totalMinor,
            vatRateBps: req.vatRateBps,
            endsOn: req.endsOn,
            active: req.active ?? existing?.active ?? true,
            updatedAt: tx.now,
            documentFileIds: docs.ids,
          };
          const before = existing
            ? { totalMinor: existing.totalMinor, active: existing.active }
            : null;
          let r = existing;
          if (r) Object.assign(r, fields);
          else
            r = tx.em.create(RecurringRow, {
              id: `rex_${newPublicId("expense").slice(4)}`,
              tenantId: a.tenantID as never,
              currency: d.currency,
              cadence: req.cadence,
              startsOn: req.startsOn,
              generated: 0,
              createdBy: a.userID as never,
              ...fields,
            });
          await attachDocuments(r.id, docs.added);
          await tx.audit({
            action: "settings.updated",
            scopePath: r.scopePath,
            target: { type: "recurring_expense", id: r.id, label: `Recurring ${r.description}` },
            changes: [
              {
                field: "totalMinor",
                before: before?.totalMinor,
                after: r.totalMinor,
                class: "internal",
              },
              { field: "active", before: before?.active, after: r.active, class: "public" },
            ],
          });
          await tx.em.flush();
          await raiseDue(tx);
          return r.id;
        },
      );
      const row = await withTenant(await getOrm(), a, (em) =>
        em.findOne(RecurringRow, { id }, { filters: { scope: false } }),
      );
      if (!row)
        throw coded.notFound("finance_recurring_expense_not_found", "recurring expense not found");
      // After the transaction commits, so a rollback never leaves a phantom notice.
      await announce(
        recordChanged.publish(
          recordChange(
            a.tenantID,
            row.scopePath,
            "recurring_expense",
            row.id,
            req.id ? "update" : "create",
          ),
        ),
      );
      return (await present(a, [row]))[0]!;
    }),
);

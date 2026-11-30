import { expenseVat, vatReclaim, type FileRef } from "@academorix/domain";
import { newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import {
  ExpenseRow,
  type Category,
  type Expense,
  type Vendor,
} from "../../../database/entities/entities";
import type { Tx } from "../actions/op.action";

/*
 * Record helpers shared by the endpoints and the recurring raiser. Always called inside a
 * writeOp transaction (`tx`), so the row, its number and its audit event commit together.
 */

export async function nextNumber(em: EntityManager, kind: "expense" | "pay_run", prefix: string) {
  const rows = await em.execute<{ n: string }[]>(
    `INSERT INTO counters (tenant_id, kind, next) VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 1)
     ON CONFLICT (tenant_id, kind) DO UPDATE SET next = counters.next + 1 RETURNING next::text AS n`,
    [kind],
  );
  return `${prefix}-${String(rows[0]!.n).padStart(4, "0")}`;
}

export interface NewExpense {
  scope: { id: string; path: string };
  category: Category;
  payee:
    | { kind: "vendor"; vendor: Vendor }
    | { kind: "staff"; staffId: string; userId: string | null };
  description: string;
  incurredOn: string;
  currency: string;
  totalMinor: number;
  vatRateBps: number;
  receipt: FileRef | null;
  /** Whether the receipt is the supplier's tax invoice (decides the VAT reclaim). */
  taxInvoice: boolean;
  submittedBy: string;
  submittedAt: Date;
  recurringId?: string | null;
}

/** Create a submitted expense (VAT split + reclaim decided now) and stage its audit event. */
export async function createExpense(tx: Tx, input: NewExpense): Promise<Expense> {
  const { netMinor, vatMinor } = expenseVat(input.totalMinor, input.vatRateBps);
  const reclaim = vatReclaim({
    vatMinor,
    category: input.category,
    vendor:
      input.payee.kind === "vendor" ? { taxNumber: input.payee.vendor.taxNumber ?? null } : null,
    receipt: input.taxInvoice ? input.receipt : null,
  });
  const e = tx.em.create(ExpenseRow, {
    id: newPublicId("expense"),
    tenantId: tx.a.tenantID as never,
    scopeId: input.scope.id as never,
    scopePath: input.scope.path,
    number: await nextNumber(tx.em, "expense", "EXP"),
    categoryId: input.category.id as never,
    categoryCode: input.category.code,
    payeeKind: input.payee.kind,
    payeeId: input.payee.kind === "vendor" ? input.payee.vendor.id : input.payee.staffId,
    payeeUserId: (input.payee.kind === "staff" ? input.payee.userId : null) as never,
    description: input.description.trim(),
    incurredOn: input.incurredOn,
    currency: input.currency,
    netMinor,
    vatMinor,
    vatRateBps: input.vatRateBps,
    vatReclaimable: reclaim.reclaimable,
    totalMinor: input.totalMinor,
    receipt: input.receipt,
    status: "submitted",
    submittedBy: input.submittedBy as never,
    submittedAt: input.submittedAt,
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    paidBy: null,
    paidAt: null,
    recurringId: input.recurringId ?? null,
  });
  await tx.audit({
    action: "expense.submitted",
    scopePath: e.scopePath,
    target: { type: "expense", id: e.id, label: e.number },
    changes: [
      { field: "totalMinor", after: e.totalMinor, class: "public" },
      { field: "vatReclaimable", after: e.vatReclaimable, class: "public" },
      { field: "payee", after: `${e.payeeKind}:${e.payeeId}`, class: "internal" },
      ...(e.recurringId
        ? [{ field: "recurringId", after: e.recurringId, class: "public" as const }]
        : []),
    ],
  });
  return e;
}

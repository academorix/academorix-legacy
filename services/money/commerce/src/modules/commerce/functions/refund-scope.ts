import type { EntityManager } from "@mikro-orm/postgresql";

import { coded } from "../../../../../../lib/errors";
import { RefundRow, type Refund } from "../../../database/entities/entities";
import { targetOf } from "../services/refunds";
import { holds, staff, type Caller } from "../services/shared";

/*
 * F-03 (threat model, pilot): a refund belongs to the scope of what it refunds, its invoice's (else its
 * order's) scope path. Deciding a refund and recording its payout need `invoices.refund` AT THAT
 * scope, not just anywhere in the caller's grants, so a finance user granted one branch cannot act on
 * another branch's refund. A refund outside the caller's refund reach (no `refunds.request` or
 * `invoices.refund` at its scope) answers `not_found` (no existence leak, the same answer as an
 * unknown id); inside it `invoices.refund` is checked at the refund's own scope path.
 */

/** The scope path a refund's decision and payout are checked at (null = the academy as a whole). */
export async function refundScopePath(
  em: EntityManager,
  r: { orderId?: string | null; invoiceId?: string | null },
): Promise<string | null> {
  const { o, inv } = await targetOf(em, r.orderId ?? null, r.invoiceId ?? null);
  return inv?.scopePath ?? o?.scopePath ?? null;
}

/**
 * Whether the caller's refund reach covers `path`: they hold `refunds.request` or `invoices.refund`
 * there. Not `grantedPaths`, which counts every grant (a guardian's tenant-wide grant, another
 * branch's coach grant) and is not a staff scope.
 */
export const reachesRefunds = (a: Caller, path: string | null): boolean =>
  holds(a, "refunds.request", path) || holds(a, "invoices.refund", path);

/**
 * The refund queue as the caller may see it: only refunds inside their refund reach, each with `canDecide`
 * computed at the refund's own scope (never "held anywhere"). Rows are read in pages, newest first,
 * so the limit counts the refunds the caller may see, not the ones filtered out.
 */
export async function visibleRefunds<T>(
  em: EntityManager,
  a: Caller,
  where: Record<string, unknown>,
  limit: number,
  view: (r: Refund, canDecide: boolean) => Promise<T>,
): Promise<T[]> {
  const out: T[] = [];
  const page = limit;
  for (let offset = 0; out.length < limit; offset += page) {
    const rows = await em.find(RefundRow, where, {
      orderBy: { requestedAt: "desc", id: "desc" },
      limit: page,
      offset,
    });
    for (const r of rows) {
      if (out.length >= limit) break;
      const scopePath = await refundScopePath(em, r);
      if (!reachesRefunds(a, scopePath)) continue;
      out.push(await view(r, holds(a, "invoices.refund", scopePath)));
    }
    if (rows.length < page) break;
  }
  return out;
}

/** Throws `not_found` outside the caller's refund reach and `permission_denied` without `invoices.refund` at the refund's scope. */
export async function requireRefundScope(
  em: EntityManager,
  a: Caller,
  r: { orderId?: string | null; invoiceId?: string | null },
): Promise<void> {
  const scopePath = await refundScopePath(em, r);
  if (!reachesRefunds(a, scopePath))
    throw coded.notFound("commerce_refund_not_found", "refund not found");
  staff(a, "invoices.refund", scopePath);
}

import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { accountErased, type AccountErasedV1 } from "../../platform/identity/events";
import { writeOp, systemActor, tenantRoot } from "./op";
import { knownTenants } from "./outbox";
import { getOrm } from "./orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8). In every academy where the
 * member paid, commerce clears what it keeps ABOUT THE PERSON and that is not a financial record:
 *
 *   CLEARED  `payment_methods` of the user: brand, last 4, expiry and the provider's `pm_…`
 *            reference (the row stays so payment intents that name it keep a valid id; it is
 *            marked removed, not default, no autopay); `stripe_customers` of the user: the
 *            provider's `cus_…` reference (row deleted).
 *   KEPT     invoices (and their frozen `snapshot` of the payer's name: an issued tax document),
 *            orders, payments / intents / attempts, refunds, credit notes, wallet credit, payment
 *            plans, the ledger, ZATCA submissions — with the payer id, now the anonymised user.
 *
 * Not done here: deleting the Customer / detaching the card AT STRIPE. `PaymentProvider` has no
 * such call and the refs are cleared, so that needs an owner decision (see the report). Academies
 * are the service's `known_tenants`; each one is entered with `withTenant`, only those holding
 * something of the user get a write (one `writeOp`, keyed by the user, so a redelivery replays
 * and changes nothing) and one audit event with counts only.
 */
/** The audit changes of one academy's erasure: counts only. */
export const erasureAuditChanges = (
  cards: number,
  customers: number,
): { field: string; after: number; class: "internal" }[] => [
  { field: "savedCardsCleared", after: cards, class: "internal" },
  { field: "providerCustomersCleared", after: customers, class: "internal" },
];

export async function onAccountErased(msg: AccountErasedV1): Promise<{ tenants: number }> {
  if (msg.version !== 1) return { tenants: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  let tenants = 0;
  for (const tenantID of await knownTenants()) {
    try {
      const t = fromPublicId("tenant", tenantID);
      const holds = await withTenant(orm, { tenantID }, async (em) => {
        const r = await em.execute<{ n: number }[]>(
          `SELECT ((SELECT count(*) FROM payment_methods
                     WHERE tenant_id = ?::uuid AND user_id = ?::uuid
                       AND provider_ref NOT LIKE 'erased:%')
                 + (SELECT count(*) FROM stripe_customers
                     WHERE tenant_id = ?::uuid AND user_id = ?::uuid))::int AS n`,
          [t, u, t, u],
        );
        return (r[0]?.n ?? 0) > 0;
      });
      if (!holds) continue;
      await writeOp(
        systemActor(tenantID, "Account erasure"),
        {
          op: "memberErasure",
          key: `member-erasure:${msg.userId}`,
          request: { userId: msg.userId },
        },
        async (tx) => {
          const cards = await tx.em.execute<{ n: number }[]>(
            `WITH d AS (UPDATE payment_methods
                           SET provider_ref = 'erased:' || id::text, brand = '', last4 = NULL,
                               exp_month = NULL, exp_year = NULL, is_default = false,
                               autopay = false, removed_at = COALESCE(removed_at, now())
                         WHERE tenant_id = ?::uuid AND user_id = ?::uuid
                           AND provider_ref NOT LIKE 'erased:%'
                         RETURNING 1)
             SELECT count(*)::int AS n FROM d`,
            [t, u],
          );
          const customers = await tx.em.execute<{ n: number }[]>(
            `WITH d AS (DELETE FROM stripe_customers
                         WHERE tenant_id = ?::uuid AND user_id = ?::uuid RETURNING 1)
             SELECT count(*)::int AS n FROM d`,
            [t, u],
          );
          const nCards = cards[0]?.n ?? 0;
          const nCustomers = customers[0]?.n ?? 0;
          await tx.audit({
            action: "commerce_member.erased",
            scopePath: await tenantRoot(tx),
            target: { type: "user", id: msg.userId, label: null },
            changes: erasureAuditChanges(nCards, nCustomers),
            dedupeKey: `commerce.erased:${tenantID}:${msg.userId}`,
          });
          return { cards: nCards, customers: nCustomers };
        },
      );
      tenants++;
    } catch (e) {
      logError("commerce member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e; // at-least-once: redeliver rather than keep the member's card details
    }
  }
  return { tenants };
}

export const _accountErased = new Subscription(accountErased, "commerce-account-erased", {
  handler: async (msg) => {
    await onAccountErased(msg);
  },
});

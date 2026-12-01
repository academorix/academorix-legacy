import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { writeOp, systemActor, tenantRoot } from "../services/op.service";
import { knownTenants } from "../actions/outbox.action";
import { getOrm } from "../../../database/orm";
import { paymentProviderFor } from "../services/stripe.service";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8). In every academy where the
 * member paid, commerce clears what it keeps ABOUT THE PERSON and that is not a financial record:
 *
 *   AT THE PROVIDER  first, on the account each one lives on (the academy's connected account,
 *            or the platform): every saved card (`pm_…`) of the user is detached from its
 *            Customer and every `cus_…` of the user is deleted. The provider keeps its own charge
 *            history. "No such card / Customer" (or a card attached to nobody) counts as done;
 *            any other provider failure throws, so the academy's step rolls back and the Pub/Sub
 *            redelivery tries again.
 *   CLEARED  then, in the same step: `payment_methods` of the user: brand, last 4, expiry and the
 *            provider's `pm_…` reference (the row stays so payment intents that name it keep a
 *            valid id; it is marked removed, not default, no autopay); `stripe_customers` of the
 *            user: the provider's `cus_…` reference (row deleted).
 *   KEPT     invoices (and their frozen `snapshot` of the payer's name: an issued tax document),
 *            orders, payments / intents / attempts, refunds, credit notes, wallet credit, payment
 *            plans, the ledger, ZATCA submissions — with the payer id, now the anonymised user.
 *
 * Academies are the service's `known_tenants`; each one is entered with `withTenant`, only those
 * holding something of the user get a write (one `writeOp`, keyed by the user: the provider calls
 * and the clearing commit together, so a redelivery after success finds nothing and calls
 * nothing) and one audit event with counts only. One academy failing does not hold back the
 * others: they are all tried, then the first failure is thrown for the redelivery.
 */
/** The audit changes of one academy's erasure: counts only. */
export const erasureAuditChanges = (
  cards: number,
  customers: number,
  providerDetached = 0,
  providerCustomersDeleted = 0,
): { field: string; after: number; class: "internal" }[] => [
  { field: "savedCardsCleared", after: cards, class: "internal" },
  { field: "providerCustomersCleared", after: customers, class: "internal" },
  { field: "providerDetached", after: providerDetached, class: "internal" },
  { field: "providerCustomersDeleted", after: providerCustomersDeleted, class: "internal" },
];

/** The provider's account of a row: '' / null is the platform account. */
const accountOf = (ref: string | null) => (ref ? ref : null);

export async function onAccountErased(msg: AccountErasedV1): Promise<{ tenants: number }> {
  if (msg.version !== 1) return { tenants: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  let tenants = 0;
  let failure: unknown = null;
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
          // At the provider first; the refs are cleared only once every call has answered.
          const pms = await tx.em.execute<
            { id: string; provider_ref: string; account_ref: string | null }[]
          >(
            `SELECT id::text AS id, provider_ref, account_ref FROM payment_methods
              WHERE tenant_id = ?::uuid AND user_id = ?::uuid
                AND provider_ref NOT LIKE 'erased:%'
              ORDER BY id FOR UPDATE`,
            [t, u],
          );
          const cuses = await tx.em.execute<{ customer_ref: string; account_ref: string }[]>(
            `SELECT customer_ref, account_ref FROM stripe_customers
              WHERE tenant_id = ?::uuid AND user_id = ?::uuid
              ORDER BY account_ref FOR UPDATE`,
            [t, u],
          );
          let nDetached = 0;
          let nDeleted = 0;
          if (pms.length || cuses.length) {
            const provider = await paymentProviderFor(tenantID);
            // Cards before Customers: a deleted Customer takes its cards with it at Stripe.
            for (const pm of pms) {
              const r = await provider.detachPaymentMethod({
                paymentMethodRef: pm.provider_ref,
                accountRef: accountOf(pm.account_ref),
                idempotencyKey: `${tenantID}:member-erasure:detach:${pm.id}`,
              });
              if (r.outcome === "detached") nDetached++;
            }
            for (const c of cuses) {
              const r = await provider.deleteCustomer({
                customerRef: c.customer_ref,
                accountRef: accountOf(c.account_ref),
              });
              if (r.outcome === "deleted") nDeleted++;
            }
          }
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
            changes: erasureAuditChanges(nCards, nCustomers, nDetached, nDeleted),
            dedupeKey: `commerce.erased:${tenantID}:${msg.userId}`,
          });
          return {
            cards: nCards,
            customers: nCustomers,
            providerDetached: nDetached,
            providerCustomersDeleted: nDeleted,
          };
        },
      );
      tenants++;
    } catch (e) {
      logError("commerce member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      failure ??= e;
    }
  }
  // At-least-once: redeliver rather than keep the member's card details anywhere.
  if (failure) throw failure;
  return { tenants };
}

export const _accountErased = new Subscription(accountErased, "commerce-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("commerce-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});

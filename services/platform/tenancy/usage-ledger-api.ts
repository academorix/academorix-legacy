import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { notifications } from "~encore/clients";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { getOrm } from "./orm";
import { planOf, priceNow, pricingQuoteOf } from "./plans";
import { subscriptionRow } from "./subscription-row";
import { usageLedger, type UsageCounts, type UsageLedgerWire } from "./usage-ledger";

/*
 * Billing and usage → usage this month (R1-73, ACA-840): the metered side of the plan, one ledger
 * view (`usage-ledger.ts`).
 *
 *   GET /tenancy/billing/usage    the caller's academy (`settings.billing.manage`: it says what
 *                                 the academy would pay). `ledger` is null outside an active
 *                                 self-serve plan or in a currency the catalogue has no prices in.
 *
 * The managed send counts are `platform/notifications`' own (`GET /notifications/admin/providers/
 * usage`, called with the caller's session, so the tenant is the session's): a member it refuses
 * gets the meters with `used: null` ("not counted"), never another academy's figures. Prices are the
 * academy's quote currency on the catalogue. Display only: nothing is charged or refused here.
 */

export interface AcademyUsageLedgerWire {
  ledger: UsageLedgerWire | null;
}

/** This month's managed SMS / WhatsApp counts of the session's academy; null when not readable. */
async function messagingCounts(): Promise<UsageCounts> {
  try {
    const { items } = await notifications.messagingUsage();
    const of = (channel: string) => {
      const i = items.find((x) => x.channel === channel);
      return i ? { used: i.used, notCounted: i.notCounted } : null;
    };
    return { sms: of("sms"), whatsapp: of("whatsapp") };
  } catch {
    return { sms: null, whatsapp: null };
  }
}

/** `GET /tenancy/billing/usage` — the month's metered usage against the plan's allowances. */
export const academyUsageLedger = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/billing/usage" },
  async (): Promise<AcademyUsageLedgerWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.billing.manage", null))
        throw coded.permissionDenied(
          "tenancy_permission_denied",
          "you can't see what this academy pays for usage",
        );
      const now = priceNow();
      const plan = await withTenant(await getOrm(), a, async (em) => {
        const s = await planOf(em);
        if (!s || s.status !== "active") return null;
        const quote = await pricingQuoteOf(em, await subscriptionRow(em), now);
        return { plan: s.plan, status: s.status, currency: quote.currency };
      });
      if (!plan) return { ledger: null };
      const counts = await messagingCounts();
      return { ledger: usageLedger(plan.plan, plan.status, counts, plan.currency, now) };
    }),
);

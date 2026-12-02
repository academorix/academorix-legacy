import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { ai, files, notifications } from "~encore/clients";

import { can, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { getOrm } from "../../../database/orm";
import { planOf, priceNow, pricingQuoteOf } from "./plans.action";
import { subscriptionRow } from "../functions/subscription-row.function";
import { usageLedger, type UsageInputs, type UsageLedgerWire } from "./usage-ledger";

/*
 * Billing and usage → usage this month (R1-73, ACA-840): the metered side of the plan, one ledger
 * (`usage-ledger.ts`).
 *
 *   GET /tenancy/billing/usage    the caller's academy (`settings.billing.manage`: it says what
 *                                 the academy would pay). `ledger` is null outside an active
 *                                 self-serve plan or in a currency the catalogue has no prices in.
 *
 * The counts are the owning services' own, read through their internal endpoints with the caller's
 * session (so the tenant is the session's, never another academy's): managed sends from
 * `platform/notifications`, Sidekick credits and Video Analytics videos from `platform/ai`, stored
 * bytes from `platform/files`. This endpoint is the gate: a billing manager needs no messaging or
 * AI settings permission to see the meters. A source that fails is logged (its error code, never a
 * figure) and its meters come back unread, never guessed. Prices are the academy's quote currency
 * on the catalogue. Display only: nothing is charged or refused here.
 */

export interface AcademyUsageLedgerWire {
  ledger: UsageLedgerWire | null;
}

const codeOf = (e: unknown): string =>
  e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : "unknown";

/** A count that failed is logged by source and code, and read as not counted. */
function settled<T>(source: string, r: PromiseSettledResult<T>): T | null {
  if (r.status === "fulfilled") return r.value;
  warn("usage ledger: a count was not read", { source, code: codeOf(r.reason) });
  return null;
}

/** This month's counts of the session's academy from the services that keep them. */
async function readInputs(): Promise<UsageInputs> {
  const [sends, pools, stored] = await Promise.allSettled([
    notifications.managedSendUsage(),
    ai.academyAllowancesInternal(),
    files.storageUsage(),
  ]);
  const messages = settled("notifications", sends);
  const of = (channel: "sms" | "whatsapp") => {
    const i = messages?.items.find((x) => x.channel === channel);
    return { used: i?.used ?? 0, notCounted: i?.notCounted ?? 0 };
  };
  const allowances = settled("ai", pools);
  const bytes = settled("files", stored);
  return {
    messaging: messages ? { sms: of("sms"), whatsapp: of("whatsapp") } : null,
    ai: allowances ? { sidekick: allowances.sidekick, video: allowances.video } : null,
    storageBytes: bytes ? bytes.bytes : null,
  };
}

/** `GET /tenancy/billing/usage` — the month's metered usage against the plan's allowances. */
export const academyUsageLedger = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/billing/usage" },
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
      const inputs = await readInputs();
      return { ledger: usageLedger(plan.plan, plan.status, inputs, plan.currency, now) };
    }),
);

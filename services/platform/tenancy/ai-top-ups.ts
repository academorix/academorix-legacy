import {
  AI_TOP_UP_PACK_IDS,
  AI_TOP_UP_PACKS,
  aiTopUpExpiry,
  aiTopUpPriceMinor,
  isAiTopUpPack,
  type AiTopUpPackId,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import type { AuditInput } from "../../lib/audit";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { billingProvider } from "./billing-provider";
import { idempotencyStore } from "./cache";
import { getOrm } from "./orm";
import { pricingQuoteOf } from "./plans";
import { checkUrl } from "./return-url";
import { subscriptionRow } from "./subscription-row";

/*
 * AI top-up packs (row 20.32, docs/AI.md §4.2) on the platform Stripe account. Tenant from
 * AuthData only.
 *
 *   POST /tenancy/billing/ai-top-up        settings.billing.manage: a one-time Checkout for a
 *                                          pack priced in the academy's billing currency
 *   POST /internal/tenancy/ai-top-up/balance   (ai) credits left, unexpired
 *   POST /internal/tenancy/ai-top-up/consume   (ai) spend one credit, oldest-expiring first
 *
 * A pack is granted once per paid Checkout Session (`source_ref` unique): at once by the fake
 * provider, by the signed `checkout.session.completed` webhook on Stripe (billing.ts).
 */

export interface AiTopUpPackOffer {
  id: string;
  credits: number;
  price: { amountMinor: number; currency: string };
}

export interface AiTopUpsWire {
  /** Purchased credits not yet spent and not expired. */
  remaining: number;
  /** When the next unspent credits expire; null with none left. */
  nextExpiresAt: string | null;
  /** Packs sold in the academy's billing currency ([] where none is priced). */
  packs: AiTopUpPackOffer[];
}

export async function topUpBalance(
  em: EntityManager,
  now = new Date(),
): Promise<{ remaining: number; nextExpiresAt: string | null }> {
  const rows = await em.execute<{ remaining: string | number | null; next: Date | null }[]>(
    `SELECT COALESCE(SUM(credits - used), 0) AS remaining, MIN(expires_at) AS next
       FROM ai_credit_top_ups
      WHERE used < credits AND expires_at > ?`,
    [now.toISOString()],
  );
  const r = rows[0];
  return {
    remaining: Number(r?.remaining ?? 0),
    nextExpiresAt: r?.next ? new Date(r.next).toISOString() : null,
  };
}

/** The top-up part of `GET /tenancy/billing`: balance and the packs on sale here. */
export async function aiTopUpsView(em: EntityManager): Promise<AiTopUpsWire> {
  const quote = await pricingQuoteOf(em);
  const packs: AiTopUpPackOffer[] = [];
  for (const id of AI_TOP_UP_PACK_IDS) {
    const amountMinor = aiTopUpPriceMinor(id, quote.currency);
    if (amountMinor !== null)
      packs.push({
        id,
        credits: AI_TOP_UP_PACKS[id].credits,
        price: { amountMinor, currency: quote.currency },
      });
  }
  return { ...(await topUpBalance(em)), packs };
}

/**
 * Record a paid pack under the current tenant (app.tenant_id). Idempotent on `sourceRef`:
 * returns false when this Checkout Session was granted before.
 */
export async function grantTopUp(
  em: EntityManager,
  g: {
    pack: AiTopUpPackId;
    sourceRef: string;
    amountMinor: number;
    currency: string;
    purchasedBy: string | null;
    now?: Date;
  },
): Promise<boolean> {
  const now = g.now ?? new Date();
  const rows = await em.execute<{ id: string }[]>(
    `INSERT INTO ai_credit_top_ups
       (tenant_id, pack, credits, amount_minor, currency, source_ref, purchased_by,
        purchased_at, expires_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source_ref) DO NOTHING
     RETURNING id`,
    [
      g.pack,
      AI_TOP_UP_PACKS[g.pack].credits,
      Math.max(0, Math.trunc(g.amountMinor)),
      g.currency.toUpperCase(),
      g.sourceRef,
      g.purchasedBy,
      now.toISOString(),
      aiTopUpExpiry(now).toISOString(),
    ],
  );
  return rows.length > 0;
}

/** The audit of a granted pack: ids, credits and amount only. */
export function topUpAudit(
  tenantId: string,
  scopePath: string,
  g: { pack: AiTopUpPackId; sourceRef: string; amountMinor: number; currency: string },
): AuditInput {
  return {
    action: "ai_credits.purchased",
    scopePath,
    target: { type: "settings", id: `${tenantId}:ai_credits`, label: "AI credits" },
    changes: [
      { field: "pack", after: g.pack, class: "internal" },
      { field: "credits", after: AI_TOP_UP_PACKS[g.pack].credits, class: "internal" },
      { field: "amountMinor", after: g.amountMinor, class: "internal" },
      { field: "currency", after: g.currency.toUpperCase(), class: "internal" },
    ],
    dedupeKey: `ai_credits.purchased:${g.sourceRef}`,
  };
}

const LIVE_SUB = new Set(["active", "trialing", "past_due"]);

const rootPath = (paths: readonly string[]) =>
  [...paths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "root";

interface BuyTopUpRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  pack: string;
  successUrl: string;
  cancelUrl: string;
}

export interface BuyTopUpResponse {
  /** Open this (Stripe Checkout) to pay; the credits arrive once Stripe confirms. */
  checkoutUrl: string;
  /** True when the credits were granted already (local / test fake provider). */
  granted: boolean;
  aiTopUps: AiTopUpsWire;
}

/** `POST /tenancy/billing/ai-top-up` — buy an AI top-up pack (one-time Stripe Checkout). */
export const buyAiTopUp = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/billing/ai-top-up" },
  async (req: BuyTopUpRequest): Promise<BuyTopUpResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      if (!isAiTopUpPack(req.pack))
        throw coded.invalidArgument("tenancy_unknown_ai_top_up_pack", "unknown AI top-up pack");
      const pack = req.pack;
      const successUrl = checkUrl(req.successUrl, "successUrl");
      const cancelUrl = checkUrl(req.cancelUrl, "cancelUrl");
      const p = billingProvider();
      if (!p)
        throw coded.failedPrecondition(
          "tenancy_subscription_billing_is_not_configured",
          "Subscription billing is not configured for this environment",
        );
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "buyAiTopUp", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { row, currency } = await withTenant(orm, a, async (em) => {
            const r = await subscriptionRow(em);
            return { row: r, currency: (await pricingQuoteOf(em, r)).currency };
          });
          const amountMinor = aiTopUpPriceMinor(pack, currency);
          if (amountMinor === null)
            throw coded.failedPrecondition(
              "tenancy_ai_top_ups_are_not_sold",
              "AI top-ups aren't sold in your currency yet",
            );
          // A live subscription only (as billing.ts's LIVE); a cancelled one keeps its ref.
          if (!row?.subscription_ref || !LIVE_SUB.has(row.status ?? ""))
            throw coded.failedPrecondition(
              "tenancy_choose_paid_plan_before_buying_ai",
              "Choose a paid plan before buying AI credits",
            );
          const out = await p.topUpCheckout({
            customerRef: row.customer_ref,
            tenantId: a.tenantID,
            pack,
            credits: AI_TOP_UP_PACKS[pack].credits,
            amountMinor,
            currency,
            purchasedBy: a.userID,
            successUrl,
            cancelUrl,
            idempotencyKey: `${a.tenantID}:ai-top-up:${req.idempotencyKey}`,
          });
          const g = { pack, sourceRef: out.sessionRef, amountMinor, currency };
          const granted =
            out.paid &&
            (await withTenant(orm, a, (em) => grantTopUp(em, { ...g, purchasedBy: a.userID })));
          if (granted)
            await recordAudit(a, a.tenantID, {
              ...topUpAudit(a.tenantID, rootPath(a.grantedPaths), g),
              idempotencyKey: req.idempotencyKey,
            });
          return {
            checkoutUrl: out.url,
            granted,
            aiTopUps: await withTenant(orm, a, aiTopUpsView),
          };
        },
      );
    }),
);

/** Internal (ai): purchased credits left for the caller's academy. */
export const aiTopUpBalance = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/ai-top-up/balance" },
  async (): Promise<{ remaining: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const b = await withTenant(await getOrm(), a, (em) => topUpBalance(em));
      return { remaining: b.remaining };
    }),
);

/**
 * Internal (ai): spend `count` purchased credits (default 1; at most 10,000), from the packs that
 * expire first (ADR 0038 §8: a step's credits past the plan allowance). `consumed` is true when
 * all of them were spent; `spent` says how many were (fewer when a race used the last ones; the
 * gate already let the call through, so it is kept).
 */
export const consumeAiTopUp = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/ai-top-up/consume" },
  async (req: { count?: number }): Promise<{ consumed: boolean; spent: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const count = Math.min(10_000, Math.max(1, Math.trunc(req.count ?? 1)));
      const spent = await withTenant(await getOrm(), a, async (em) => {
        let left = count;
        // Oldest-expiring pack first; each pack gives what it has, under a row lock.
        while (left > 0) {
          const rows = await em.execute<{ taken: number | string }[]>(
            `WITH pack AS (
               SELECT id, LEAST(credits - used, ?) AS take FROM ai_credit_top_ups
                WHERE used < credits AND expires_at > now()
                ORDER BY expires_at, purchased_at
                LIMIT 1 FOR UPDATE SKIP LOCKED)
             UPDATE ai_credit_top_ups t SET used = t.used + pack.take
               FROM pack WHERE t.id = pack.id
             RETURNING pack.take AS taken`,
            [left],
          );
          const taken = Number(rows[0]?.taken ?? 0);
          if (taken <= 0) break;
          left -= taken;
        }
        return count - left;
      });
      return { consumed: spent === count, spent };
    }),
);

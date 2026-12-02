import {
  AI_TOP_UP_PACK_IDS,
  aiCreditPackPriceMinor,
  aiCreditPackSize,
  aiTopUpExpiry,
  isAiCreditPack,
  SIDEKICK_PACK_IDS,
  type AiCreditPackId,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import type { AuditInput } from "#lib/audit";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { billingProvider } from "../../billing/services/billing-provider.service";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { pricingQuoteOf } from "./plans.action";
import { packOffer, type PackOffer } from "../functions/pack-offer.function";
import { checkUrl } from "../functions/return-url.function";
import { subscriptionRow } from "../functions/subscription-row.function";

/*
 * AI top-up packs (row 20.32, apps/academorix/docs/src/internal/standards/ai.md §4.2) on the platform Stripe account. Tenant from
 * AuthData only.
 *
 *   POST /tenancy/billing/ai-top-up        settings.billing.manage: a one-time Checkout for a
 *                                          pack priced in the academy's billing currency
 *   POST /internal/tenancy/ai-top-up/balance   (ai) credits left, unexpired
 *   POST /internal/tenancy/ai-top-up/consume   (ai) spend one credit, oldest-expiring first
 *
 * Two kinds of pack share the table (owner decision 2026-11-12): the old ANSWER packs (ai_100 /
 * ai_500 / ai_2000, on sale while `billing.packs.sidekick` is off) and the Sidekick CREDIT packs
 * (sidekick_500 / _2000 / _10000, on sale only with `billing.packs.sidekick` and
 * `ai.credits.tokenPriced` on). With token pricing on, the AI gate asks with `tokenPriced: true`
 * and every answer pack left converts once at 2.5 credits per answer (`convertAnswerPacks`).
 * With it off nothing converts, and only packs still counted in ANSWERS are read or spent
 * (`unitFilter`): an answer pack never converted. A converted pack and a Sidekick pack are
 * counted in CREDITS, so if token pricing is switched off again for an academy (a pilot rolled
 * back) they wait, untouched, until it is back on; they are never spent one per answer.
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

/**
 * Convert the academy's old answer packs (not yet converted, answers left) to token-priced
 * credits at 2.5 per answer left, rounded down (`legacyAnswersToCredits`). Once per pack: the
 * pack keeps its old numbers in `legacy_*`; a concurrent run re-checks `converted_at` under the
 * row lock and skips. Only ever called with `ai.credits.tokenPriced` on.
 */
export async function convertAnswerPacks(em: EntityManager): Promise<number> {
  const rows = await em.execute<{ id: string }[]>(
    `UPDATE ai_credit_top_ups
        SET legacy_credits = credits, legacy_used = used,
            credits = ((credits - used) * 5) / 2, used = 0, converted_at = now()
      WHERE converted_at IS NULL AND used < credits AND pack IN (${AI_TOP_UP_PACK_IDS.map(() => "?").join(", ")})
      RETURNING id`,
    [...AI_TOP_UP_PACK_IDS],
  );
  return rows.length;
}

const ANSWER_PACKS_IN = `pack IN (${AI_TOP_UP_PACK_IDS.map((id) => `'${id}'`).join(", ")})`;

/**
 * The packs a read or a spend may use, by unit. Token pricing on: every pack (old answer packs
 * are converted to credits first). Off: answer packs never converted only, so a credit is never
 * spent or counted as an answer.
 */
export const unitFilter = (tokenPriced: boolean): string =>
  tokenPriced ? "" : ` AND converted_at IS NULL AND ${ANSWER_PACKS_IN}`;

export async function topUpBalance(
  em: EntityManager,
  now = new Date(),
  opts: { tokenPriced?: boolean } = {},
): Promise<{ remaining: number; nextExpiresAt: string | null }> {
  if (opts.tokenPriced) await convertAnswerPacks(em);
  const rows = await em.execute<{ remaining: string | number | null; next: Date | null }[]>(
    `SELECT COALESCE(SUM(credits - used), 0) AS remaining, MIN(expires_at) AS next
       FROM ai_credit_top_ups
      WHERE used < credits AND expires_at > ?${unitFilter(opts.tokenPriced === true)}`,
    [now.toISOString()],
  );
  const r = rows[0];
  return {
    remaining: Number(r?.remaining ?? 0),
    nextExpiresAt: r?.next ? new Date(r.next).toISOString() : null,
  };
}

/** The credit packs on sale: the Sidekick ones behind their flag (and token pricing), else the old ones. */
export const creditPacksOnSale = (offer: PackOffer): readonly AiCreditPackId[] =>
  offer.sidekick ? SIDEKICK_PACK_IDS : AI_TOP_UP_PACK_IDS;

/**
 * The top-up part of `GET /tenancy/billing`: balance and the packs on sale here. `offer` comes
 * from `packOffer()` (read before the transaction); without one, the old packs as before.
 */
export async function aiTopUpsView(
  em: EntityManager,
  offer: PackOffer = { sidekick: false, video: false, tokenPriced: false },
): Promise<AiTopUpsWire> {
  const quote = await pricingQuoteOf(em);
  const packs: AiTopUpPackOffer[] = [];
  for (const id of creditPacksOnSale(offer)) {
    const amountMinor = aiCreditPackPriceMinor(id, quote.currency);
    if (amountMinor !== null)
      packs.push({
        id,
        credits: aiCreditPackSize(id),
        price: { amountMinor, currency: quote.currency },
      });
  }
  return {
    ...(await topUpBalance(em, new Date(), { tokenPriced: offer.tokenPriced })),
    packs,
  };
}

/**
 * Record a paid pack under the current tenant (app.tenant_id). Idempotent on `sourceRef`:
 * returns false when this Checkout Session was granted before.
 */
export async function grantTopUp(
  em: EntityManager,
  g: {
    pack: AiCreditPackId;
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
      aiCreditPackSize(g.pack),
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
  g: { pack: AiCreditPackId; sourceRef: string; amountMinor: number; currency: string },
): AuditInput {
  return {
    action: "ai_credits.purchased",
    scopePath,
    target: { type: "settings", id: `${tenantId}:ai_credits`, label: "AI credits" },
    changes: [
      { field: "pack", after: g.pack, class: "internal" },
      { field: "credits", after: aiCreditPackSize(g.pack), class: "internal" },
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
  { expose: true, auth: true, method: "POST", path: "/tenancy/billing/ai-top-up", sensitive: true },
  async (req: BuyTopUpRequest): Promise<BuyTopUpResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      // Only the packs on sale here: the Sidekick ones behind their flag, else the old ones.
      const offer = await packOffer();
      if (!isAiCreditPack(req.pack) || !creditPacksOnSale(offer).includes(req.pack))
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
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "buyAiTopUp",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { row, currency } = await withTenant(orm, a, async (em) => {
            const r = await subscriptionRow(em);
            return { row: r, currency: (await pricingQuoteOf(em, r)).currency };
          });
          const amountMinor = aiCreditPackPriceMinor(pack, currency);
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
            credits: aiCreditPackSize(pack),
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
            aiTopUps: await withTenant(orm, a, (em) => aiTopUpsView(em, offer)),
          };
        },
      );
    }),
);

/**
 * Internal (ai): purchased credits left for the caller's academy. `tokenPriced` (the AI gate with
 * `ai.credits.tokenPriced` on) converts any old answer pack first; absent, nothing changes.
 */
export const aiTopUpBalance = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/ai-top-up/balance" },
  async (req: { tokenPriced?: boolean }): Promise<{ remaining: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const b = await withTenant(await getOrm(), a, (em) =>
        topUpBalance(em, new Date(), { tokenPriced: req.tokenPriced === true }),
      );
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
  async (req: {
    count?: number;
    tokenPriced?: boolean;
  }): Promise<{ consumed: boolean; spent: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const count = Math.min(10_000, Math.max(1, Math.trunc(req.count ?? 1)));
      const spent = await withTenant(await getOrm(), a, async (em) => {
        // Token pricing on: old answer packs are credits by now (2.5 per answer), never answers.
        // Off: answer packs only (`unitFilter`); credits are never spent one per answer.
        const tokenPriced = req.tokenPriced === true;
        if (tokenPriced) await convertAnswerPacks(em);
        let left = count;
        // Oldest-expiring pack first; each pack gives what it has, under a row lock.
        while (left > 0) {
          const rows = await em.execute<{ taken: number | string }[]>(
            `WITH pack AS (
               SELECT id, LEAST(credits - used, ?) AS take FROM ai_credit_top_ups
                WHERE used < credits AND expires_at > now()${unitFilter(tokenPriced)}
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

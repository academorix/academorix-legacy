import {
  aiTopUpExpiry,
  isVideoPack,
  videoPackGrant,
  VIDEO_PACK_IDS,
  VIDEO_PACKS,
  videoPackPriceMinor,
  type VideoPackId,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { video_allowance } from "~encore/clients";

import type { AuditInput } from "#lib/audit";
import { authAs } from "#lib/synthetic-auth";
import { requirePermission, tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { billingProvider } from "../../billing/services/billing-provider.service";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { packOffer, type PackOffer } from "../functions/pack-offer.function";
import { pricingQuoteOf } from "./plans.action";
import { checkUrl } from "../functions/return-url.function";
import { subscriptionRow } from "../functions/subscription-row.function";
import {
  logDeprecatedAlias,
  videoAllowanceCarved,
} from "../functions/video-allowance-carve.function";

/*
 * Video Analytics packs (owner decision 2026-11-12, AI-OWNER-DECISIONS item 7) on the platform
 * Stripe account: 1 / 5 / 20 videos, valid 12 months, spent in videos after the plan's monthly
 * videos, oldest-expiring first. Tenant from AuthData only.
 *
 *   POST /tenancy/billing/video-top-up             settings.billing.manage: a one-time Checkout
 *                                                  for a pack in the academy's billing currency
 *                                                  (only with `billing.packs.video` on)
 *   POST /internal/tenancy/video-top-up/balance    (ai) videos left, unexpired
 *   POST /internal/tenancy/video-top-up/spend      (ai) spend videos for one job, oldest first
 *   POST /internal/tenancy/video-top-up/refund     (ai) give a failed / cancelled job's videos back
 *
 * A pack is granted once per paid Checkout Session (`source_ref` unique): at once by the fake
 * provider, by the signed `checkout.session.completed` webhook on Stripe (billing.ts, kind
 * `video_top_up`). Spends are recorded per job (`video_top_up_spends`), so a refund goes back to
 * the packs that paid, once.
 *
 * Carve (ACA-2796): the packs move to services/vision/video-allowance behind
 * `carve.video_allowance.enabled` (global, off everywhere). Off: everything below runs on
 * tenancy's tables as before. On: the grant and the balance go to video-allowance, the three
 * internal endpoints are one-release aliases of `video-allowance.*` (deprecation log), and
 * `POST /internal/tenancy/video-top-up/export` hands an academy's rows over for the copy.
 */

export interface VideoTopUpPackOffer {
  id: string;
  videos: number;
  price: { amountMinor: number; currency: string };
}

export interface VideoTopUpsWire {
  /** Purchased videos not yet spent and not expired. */
  remaining: number;
  /** When the next unspent videos expire; null with none left. */
  nextExpiresAt: string | null;
  /** Packs on sale in the academy's billing currency ([] with `billing.packs.video` off). */
  packs: VideoTopUpPackOffer[];
}

export async function videoTopUpBalance(
  em: EntityManager,
  now = new Date(),
): Promise<{ remaining: number; nextExpiresAt: string | null }> {
  const rows = await em.execute<{ remaining: string | number | null; next: Date | null }[]>(
    `SELECT COALESCE(SUM(videos - used), 0) AS remaining, MIN(expires_at) AS next
       FROM video_top_ups
      WHERE used < videos AND expires_at > ?`,
    [now.toISOString()],
  );
  const r = rows[0];
  return {
    remaining: Number(r?.remaining ?? 0),
    nextExpiresAt: r?.next ? new Date(r.next).toISOString() : null,
  };
}

/** The video part of `GET /tenancy/billing`: balance and the packs on sale (behind the flag). */
export async function videoTopUpsView(
  em: EntityManager,
  offer: PackOffer,
): Promise<VideoTopUpsWire> {
  const packs: VideoTopUpPackOffer[] = [];
  if (offer.video) {
    const quote = await pricingQuoteOf(em);
    for (const id of VIDEO_PACK_IDS) {
      const amountMinor = videoPackPriceMinor(id, quote.currency);
      if (amountMinor !== null)
        packs.push({
          id,
          videos: VIDEO_PACKS[id].videos,
          price: { amountMinor, currency: quote.currency },
        });
    }
  }
  const balance = (await videoAllowanceCarved())
    ? await video_allowance.videoAllowanceBalance()
    : await videoTopUpBalance(em);
  return { remaining: balance.remaining, nextExpiresAt: balance.nextExpiresAt, packs };
}

/** Record a paid video pack under the current tenant. Idempotent on `sourceRef`. */
export async function grantVideoTopUp(
  em: EntityManager,
  g: {
    /** A current pack id, or a retired one a late webhook still grants (`videoPackGrant`). */
    pack: VideoPackId | string;
    sourceRef: string;
    amountMinor: number;
    currency: string;
    purchasedBy: string | null;
    now?: Date;
  },
): Promise<boolean> {
  const now = g.now ?? new Date();
  const videos = videoPackGrant(g.pack);
  if (videos === null) return false;
  const rows = await em.execute<{ id: string }[]>(
    `INSERT INTO video_top_ups
       (tenant_id, pack, videos, amount_minor, currency, source_ref, purchased_by,
        purchased_at, expires_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source_ref) DO NOTHING
     RETURNING id`,
    [
      g.pack,
      videos,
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

/**
 * Record a paid video pack for `tenantId`: in video-allowance with the carve on (as the academy,
 * synthetic AuthData the server builds from the tenant it already checked), else here under `em`
 * (which must be that tenant's). Idempotent on `sourceRef` either way.
 */
export async function grantVideoTopUpFor(
  em: EntityManager,
  tenantId: string,
  g: {
    pack: VideoPackId | string;
    sourceRef: string;
    amountMinor: number;
    currency: string;
    purchasedBy: string | null;
  },
): Promise<boolean> {
  if (!(await videoAllowanceCarved())) return grantVideoTopUp(em, g);
  const out = await video_allowance.grantVideoAllowance(
    {
      pack: g.pack,
      sourceRef: g.sourceRef,
      amountMinor: g.amountMinor,
      currency: g.currency,
      purchasedBy: g.purchasedBy,
    },
    { authData: authAs({ tenantID: tenantId, name: "Video Analytics billing" }) },
  );
  return out.granted;
}

/** The audit of a granted video pack: ids, videos and amount only. */
export function videoTopUpAudit(
  tenantId: string,
  scopePath: string,
  g: { pack: VideoPackId | string; sourceRef: string; amountMinor: number; currency: string },
): AuditInput {
  return {
    action: "video_allowance.purchased",
    scopePath,
    target: { type: "settings", id: `${tenantId}:video_allowance`, label: "Video Analytics" },
    changes: [
      { field: "pack", after: g.pack, class: "internal" },
      { field: "videos", after: videoPackGrant(g.pack) ?? 0, class: "internal" },
      { field: "amountMinor", after: g.amountMinor, class: "internal" },
      { field: "currency", after: g.currency.toUpperCase(), class: "internal" },
    ],
    dedupeKey: `video_allowance.purchased:${g.sourceRef}`,
  };
}

const LIVE_SUB = new Set(["active", "trialing", "past_due"]);

const rootPath = (paths: readonly string[]) =>
  [...paths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "root";

export const VIDEO_PACKS_OFF = "Video Analytics packs aren't on sale yet";

interface BuyVideoTopUpRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  pack: string;
  successUrl: string;
  cancelUrl: string;
}

export interface BuyVideoTopUpResponse {
  /** Open this (Stripe Checkout) to pay; the videos arrive once Stripe confirms. */
  checkoutUrl: string;
  /** True when the videos were granted already (local / test fake provider). */
  granted: boolean;
  videoTopUps: VideoTopUpsWire;
}

/** `POST /tenancy/billing/video-top-up` — buy a Video Analytics pack (one-time Stripe Checkout). */
export const buyVideoTopUp = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/tenancy/billing/video-top-up",
    sensitive: true,
  },
  async (req: BuyVideoTopUpRequest): Promise<BuyVideoTopUpResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      const offer = await packOffer();
      // Flag off: not on sale, nothing reaches the provider.
      if (!offer.video) throw coded.failedPrecondition("tenancy_video_packs_off", VIDEO_PACKS_OFF);
      if (!isVideoPack(req.pack))
        throw coded.invalidArgument("tenancy_unknown_video_pack", "unknown video pack");
      const pack = req.pack;
      const successUrl = checkUrl(req.successUrl, "successUrl");
      const cancelUrl = checkUrl(req.cancelUrl, "cancelUrl");
      const p = billingProvider();
      if (!p)
        throw coded.failedPrecondition(
          "tenancy_subscription_billing_is_not_configured_for_this",
          "Subscription billing is not configured for this environment",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "buyVideoTopUp",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { row, currency } = await withTenant(orm, a, async (em) => {
            const r = await subscriptionRow(em);
            return { row: r, currency: (await pricingQuoteOf(em, r)).currency };
          });
          const amountMinor = videoPackPriceMinor(pack, currency);
          if (amountMinor === null)
            throw coded.failedPrecondition(
              "tenancy_video_packs_arent_sold_in_your_currency",
              "Video packs aren't sold in your currency yet",
            );
          if (!row?.subscription_ref || !LIVE_SUB.has(row.status ?? ""))
            throw coded.failedPrecondition(
              "tenancy_choose_paid_plan_before_buying_video_packs",
              "Choose a paid plan before buying video packs",
            );
          const out = await p.topUpCheckout({
            customerRef: row.customer_ref,
            tenantId: a.tenantID,
            pack,
            credits: VIDEO_PACKS[pack].videos,
            amountMinor,
            currency,
            purchasedBy: a.userID,
            successUrl,
            cancelUrl,
            idempotencyKey: `${a.tenantID}:video-top-up:${req.idempotencyKey}`,
            kind: "video_top_up",
          });
          const g = { pack, sourceRef: out.sessionRef, amountMinor, currency };
          const granted =
            out.paid &&
            (await withTenant(orm, a, (em) =>
              grantVideoTopUpFor(em, a.tenantID, { ...g, purchasedBy: a.userID }),
            ));
          if (granted)
            await recordAudit(a, a.tenantID, {
              ...videoTopUpAudit(a.tenantID, rootPath(a.grantedPaths), g),
              idempotencyKey: req.idempotencyKey,
            });
          return {
            checkoutUrl: out.url,
            granted,
            videoTopUps: await withTenant(orm, a, (em) => videoTopUpsView(em, offer)),
          };
        },
      );
    }),
);

const REF = /^[A-Za-z0-9_-]{1,64}$/;

function refOf(ref: unknown): string {
  const r = typeof ref === "string" ? ref.trim() : "";
  if (!REF.test(r))
    throw coded.invalidArgument(
      "tenancy_refid_is_required_1_64_letters_digits",
      "refId is required (1–64 letters, digits, _ or -)",
    );
  return r;
}

/**
 * Internal (ai): purchased videos left for the caller's academy. With the carve on, a deprecated
 * alias of `video-allowance.videoAllowanceBalance` (ACA-2796).
 */
export const videoTopUpBalanceOf = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/video-top-up/balance" },
  async (): Promise<{ remaining: number }> =>
    guard(async () => {
      const a = tenantCaller();
      if (await videoAllowanceCarved()) {
        logDeprecatedAlias({
          alias: "tenancy.videoTopUpBalanceOf",
          target: "video-allowance.videoAllowanceBalance",
        });
        return { remaining: (await video_allowance.videoAllowanceBalance()).remaining };
      }
      const b = await withTenant(await getOrm(), a, (em) => videoTopUpBalance(em));
      return { remaining: b.remaining };
    }),
);

/**
 * Internal (ai): spend `count` purchased videos (1–100) for one video job, from the packs that
 * expire first, each under a row lock. Idempotent per job: a job that already spent answers what
 * it spent and spends nothing more. `spent` < `count` when a race used the last ones (the pool
 * then gives the job back and refuses it). With the carve on, a deprecated alias of
 * `video-allowance.spendVideoAllowance` (ACA-2796).
 */
export const spendVideoTopUp = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/video-top-up/spend" },
  async (req: { refId: string; count: number }): Promise<{ spent: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const refId = refOf(req.refId);
      const count = Math.trunc(req.count);
      if (!Number.isInteger(count) || count < 1 || count > 100)
        throw coded.invalidArgument("tenancy_count_must_be_1_100", "count must be 1–100");
      if (await videoAllowanceCarved()) {
        logDeprecatedAlias({
          alias: "tenancy.spendVideoTopUp",
          target: "video-allowance.spendVideoAllowance",
        });
        return video_allowance.spendVideoAllowance({ refId, count });
      }
      const spent = await withTenant(await getOrm(), a, async (em) => {
        const prior = await em.execute<{ n: string | number | null }[]>(
          `SELECT COALESCE(SUM(videos), 0) AS n FROM video_top_up_spends
            WHERE ref_id = ? AND refunded_at IS NULL`,
          [refId],
        );
        const already = Number(prior[0]?.n ?? 0);
        if (already > 0) return already;
        let left = count;
        while (left > 0) {
          const rows = await em.execute<{ id: string; taken: number | string }[]>(
            `WITH pack AS (
               SELECT id, LEAST(videos - used, ?) AS take FROM video_top_ups
                WHERE used < videos AND expires_at > now()
                ORDER BY expires_at, purchased_at
                LIMIT 1 FOR UPDATE SKIP LOCKED)
             UPDATE video_top_ups t SET used = t.used + pack.take
               FROM pack WHERE t.id = pack.id
             RETURNING t.id AS id, pack.take AS taken`,
            [left],
          );
          const taken = Number(rows[0]?.taken ?? 0);
          if (taken <= 0 || !rows[0]) break;
          await em.execute(
            `INSERT INTO video_top_up_spends (tenant_id, ref_id, top_up_id, videos)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?)`,
            [refId, rows[0].id, taken],
          );
          left -= taken;
        }
        return count - left;
      });
      return { spent };
    }),
);

/**
 * Internal (ai): give back the videos one job spent (it failed, was cancelled, or a race left it
 * unpaid), to the packs that paid them, once. A pack that expired meanwhile keeps them expired.
 * Idempotent: a second call gives back nothing. With the carve on, a deprecated alias of
 * `video-allowance.refundVideoAllowance` (ACA-2796).
 */
export const refundVideoTopUp = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/video-top-up/refund" },
  async (req: { refId: string }): Promise<{ refunded: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const refId = refOf(req.refId);
      if (await videoAllowanceCarved()) {
        logDeprecatedAlias({
          alias: "tenancy.refundVideoTopUp",
          target: "video-allowance.refundVideoAllowance",
        });
        return video_allowance.refundVideoAllowance({ refId });
      }
      const refunded = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.execute<{ top_up_id: string; videos: number | string }[]>(
          `UPDATE video_top_up_spends SET refunded_at = now()
            WHERE ref_id = ? AND refunded_at IS NULL
            RETURNING top_up_id, videos`,
          [refId],
        );
        let n = 0;
        for (const r of rows) {
          const v = Number(r.videos);
          await em.execute(`UPDATE video_top_ups SET used = GREATEST(0, used - ?) WHERE id = ?`, [
            v,
            r.top_up_id,
          ]);
          n += v;
        }
        return n;
      });
      return { refunded };
    }),
);

/** One pack as tenancy holds it, for the carve's copy (ids, counts, money only). */
export interface VideoTopUpExportRow {
  id: string;
  pack: string;
  videos: number;
  used: number;
  /** Integer minor units of `currency`. */
  amountMinor: number;
  currency: string;
  sourceRef: string;
  purchasedBy: string | null;
  purchasedAt: string;
  expiresAt: string;
}

/** One job's spend from one pack, for the carve's copy. */
export interface VideoTopUpSpendExportRow {
  id: string;
  refId: string;
  topUpId: string;
  videos: number;
  createdAt: string;
  refundedAt: string | null;
}

export interface VideoTopUpExport {
  topUps: VideoTopUpExportRow[];
  spends: VideoTopUpSpendExportRow[];
}

const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());

/**
 * Internal (video-allowance, ACA-2796): the caller's academy's packs and spends, for the carve's
 * one-time copy. Read as the caller under tenancy's RLS (no other academy's row can come back);
 * stamps `carved_at` (migration 78) on what it hands over. Refused with the carve off, so nothing
 * is handed over (or stamped) before the switch.
 */
export const exportVideoTopUps = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/video-top-up/export" },
  async (): Promise<VideoTopUpExport> =>
    guard(async () => {
      const a = tenantCaller();
      if (!(await videoAllowanceCarved()))
        throw coded.failedPrecondition(
          "tenancy_video_allowance_not_carved",
          "the video allowance still runs in tenancy",
        );
      return withTenant(await getOrm(), a, async (em) => {
        const packs = await em.execute<
          {
            id: string;
            pack: string;
            videos: number | string;
            used: number | string;
            amount_minor: number | string;
            currency: string;
            source_ref: string;
            purchased_by: string | null;
            purchased_at: Date | string;
            expires_at: Date | string;
          }[]
        >(
          `UPDATE video_top_ups SET carved_at = COALESCE(carved_at, now())
           RETURNING id::text AS id, pack, videos, used, amount_minor, currency, source_ref,
                     purchased_by, purchased_at, expires_at`,
        );
        const spends = await em.execute<
          {
            id: string;
            ref_id: string;
            top_up_id: string;
            videos: number | string;
            created_at: Date | string;
            refunded_at: Date | string | null;
          }[]
        >(
          `UPDATE video_top_up_spends SET carved_at = COALESCE(carved_at, now())
           RETURNING id::text AS id, ref_id, top_up_id::text AS top_up_id, videos, created_at,
                     refunded_at`,
        );
        return {
          topUps: packs.map((p) => ({
            id: p.id,
            pack: p.pack,
            videos: Number(p.videos),
            used: Number(p.used),
            amountMinor: Number(p.amount_minor),
            currency: p.currency,
            sourceRef: p.source_ref,
            purchasedBy: p.purchased_by,
            purchasedAt: iso(p.purchased_at) ?? "",
            expiresAt: iso(p.expires_at) ?? "",
          })),
          spends: spends.map((r) => ({
            id: r.id,
            refId: r.ref_id,
            topUpId: r.top_up_id,
            videos: Number(r.videos),
            createdAt: iso(r.created_at) ?? "",
            refundedAt: iso(r.refunded_at),
          })),
        };
      });
    }),
);

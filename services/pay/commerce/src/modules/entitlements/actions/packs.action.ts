import { eligibilityOf, type Eligibility } from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { resolveIssuer } from "../../commerce/services/issuer.service";
import { tenantRoot, userActor, writeOp } from "../../commerce/services/op.service";
import { createOrder } from "../../commerce/functions/orders.function";
import { loadSettings } from "../../settings/functions/settings.function";
import { bookingPolicySettings } from "../../settings/listeners/settings-read.listener";
import { me, read, today } from "../../commerce/services/shared.service";
import { ownChildIds } from "./extras.action";
import { policyInEffect, priceInEffect } from "../services/units.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * Spec 058 E.25 — the family's catalogue of session packs and buying one.
 *
 *   GET  /commerce/packs                 packs on sale today: price, credits, validity, which
 *                                        sessions they pay for, and the cancellation rule
 *   POST /commerce/packs/:id/buy         one pack for one of the caller's children → an order
 *                                        with its invoice, paid in the app's split-payment sheet
 *
 * The price, credits and validity come from the pack's price version in effect today (the price
 * book, E.7), else the product's own price and sessions. The lot itself is granted when the
 * invoice is paid (`grantPacksForInvoice`, AC-08 / AC-12): buying never grants units on its own.
 * Ids and amounts only; the child is checked against people's guardian links.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface PackEligibilityWire {
  kinds: string[];
  scopePaths: string[];
  minAge: number | null;
  maxAge: number | null;
  weekdays: number[];
  /** Venue / coach limits exist (named on the session itself). */
  limitedVenues: boolean;
  limitedCoaches: boolean;
}

export interface PackOfferWire {
  /** prd_… */
  id: string;
  name: string;
  description: string;
  priceMinor: number;
  currency: string;
  credits: number;
  /** Days the credits stay valid from the purchase day. */
  validityDays: number;
  eligibility: PackEligibilityWire;
  /** The price version it sells at (null = the product's own price). */
  priceVersionId: string | null;
}

export interface PackCatalogueWire {
  packs: PackOfferWire[];
  /** The rules a booking paid from a pack follows (the policy in effect today). */
  policy: {
    cancelWindowHours: number;
    lateCancel: "release" | "forfeit";
    noShow: "release" | "forfeit";
  };
}

interface ProductRaw {
  id: string;
  name: string;
  description: string;
  price_minor: string;
  currency: string;
  sessions: number | null;
}

const posInt = (v: unknown): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null;

function eligibilityWire(raw: Record<string, unknown>): PackEligibilityWire {
  let e: Eligibility;
  try {
    e = eligibilityOf(raw as Partial<Record<keyof Eligibility, unknown>>);
  } catch {
    e = eligibilityOf({});
  }
  return {
    kinds: [...e.kinds],
    scopePaths: [...e.scopePaths],
    minAge: e.minAge,
    maxAge: e.maxAge,
    weekdays: [...e.weekdays],
    limitedVenues: e.resourceIds.length > 0,
    limitedCoaches: e.coachIds.length > 0,
  };
}

/** `GET /commerce/packs` — every session pack on sale today, priced from the price book. */
export const packCatalogue = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/commerce/packs" },
  async (): Promise<PackCatalogueWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      const day = today();
      const base = await bookingPolicySettings(a.tenantID);
      return read(a, async (em) => {
        const products = await em.execute<ProductRaw[]>(
          `SELECT id::text AS id, name, description, price_minor::text AS price_minor, currency,
                  sessions
             FROM products
            WHERE tenant_id = ${T} AND kind = 'session_pack' AND active
            ORDER BY price_minor, name LIMIT 100`,
        );
        const policy = (await policyInEffect(em, day))?.policy ?? base;
        const packs: PackOfferWire[] = [];
        for (const p of products) {
          const v = await priceInEffect(em, "pack", p.id, day);
          const credits = posInt(v?.terms.credits) ?? posInt(p.sessions);
          if (!credits) continue; // a pack without credits isn't sellable as sessions
          packs.push({
            id: toPublicId("product", p.id),
            name: p.name,
            description: p.description,
            priceMinor: v ? v.priceMinor : Number(p.price_minor),
            currency: v ? v.currency : p.currency,
            credits,
            validityDays: posInt(v?.terms.validityDays) ?? policy.creditExpiryDays,
            eligibility: eligibilityWire(v?.eligibility ?? {}),
            priceVersionId: v ? toPublicId("priceVersion", v.id) : null,
          });
        }
        return {
          packs,
          policy: {
            cancelWindowHours: policy.cancelWindowHours,
            lateCancel: policy.lateCancel,
            noShow: policy.noShow,
          },
        };
      });
    }),
);

export interface BuyPackRequest extends Idem {
  /** prd_… */
  id: string;
  /** The child the credits are for (ath_…). */
  athleteId: string;
  /**
   * A promotion code (spec 058 E.35): applied when it targets session packs, else the purchase is
   * refused with the reason (unknown, expired, used up, other items). Redeemed once, on the order.
   */
  promoCode?: string | null;
}

export interface BuyPackResult {
  orderId: string;
  invoiceId: string | null;
  amountMinor: number;
  currency: string;
  /** What the promotion code took off (0 when none was given). */
  promotionMinor: number;
}

/**
 * `POST /commerce/packs/:id/buy` — a guardian orders one pack for their child. The order is
 * submitted at once (its invoice is what the family pays); the credits arrive when it is paid.
 * Idempotent on the key: a retried tap returns the same order.
 */
export const buyPack = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/packs/:id/buy",
    tags: ["financial"],
  },
  async (req: BuyPackRequest): Promise<BuyPackResult> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      const productUuid = fromPublicId("product", req.id);
      fromPublicId("athlete", req.athleteId);
      if (!(await ownChildIds()).includes(req.athleteId))
        throw coded.notFound("commerce_athlete_not_found", "athlete not found");
      return writeOp(
        userActor(a),
        { op: "buyPack", key: req.idempotencyKey, request: req },
        async (tx) => {
          const [p] = await tx.em.execute<ProductRaw[]>(
            `SELECT id::text AS id, name, description, price_minor::text AS price_minor, currency,
                    sessions
               FROM products
              WHERE tenant_id = ${T} AND id = ? AND kind = 'session_pack' AND active`,
            [productUuid],
          );
          if (!p)
            throw coded.notFound("commerce_this_pack_is_not_on_sale", "This pack isn't on sale");
          const v = await priceInEffect(tx.em, "pack", p.id, tx.today);
          if (!(posInt(v?.terms.credits) ?? posInt(p.sessions)))
            throw coded.failedPrecondition(
              "commerce_this_pack_has_no_sessions_to_sell",
              "This pack has no sessions to sell",
            );
          const currency = v ? v.currency : p.currency;
          const settings = await loadSettings(tx.em);
          const issuer = await resolveIssuer(tx.actor, { path: await tenantRoot(tx) }, currency);
          const o = await createOrder(
            tx,
            {
              payerUserId: a.userID,
              scopeId: issuer.scopeId,
              lines: [{ productId: req.id, quantity: 1, athleteId: req.athleteId }],
              submit: true,
              note: "Session pack from the app",
              promoCode: req.promoCode?.trim() || null,
            },
            issuer,
            settings,
            v && v.currency === p.currency ? new Map([[req.id, v.priceMinor]]) : undefined,
          );
          await tx.audit({
            action: "session_pack.ordered",
            scopePath: issuer.scopePath,
            target: { type: "session_units", id: o.id, athleteId: req.athleteId },
            changes: [
              { field: "productId", after: req.id, class: "public" },
              { field: "totalMinor", after: o.totalMinor, class: "public" },
              ...(o.promoCode
                ? [{ field: "promoCode", after: o.promoCode, class: "public" as const }]
                : []),
            ],
          });
          return {
            orderId: o.id,
            invoiceId: o.invoiceId ?? null,
            amountMinor: o.totalMinor,
            currency: o.currency,
            promotionMinor: o.promoCode ? o.discountMinor : 0,
          };
        },
      );
    }),
);

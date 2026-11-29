import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { getOrm } from "../../../database/orm";
import { loadSettings } from "../../settings/functions/settings";
import { maySiteFees } from "../functions/site-fees-rule";

/*
 * Offers on an academy website (sites revamp wave 3g, canvases EditorSectionFees and SiteOffers):
 * the academy's sibling rule, its promotions and its early-bird offers as PUBLIC TERMS. A label,
 * a share or a fixed amount in minor units, what it applies to and the days it runs; never a code,
 * a redemption count or a family's price. The site never works a discount out.
 *
 *   siteOffers        internal, no caller: marketing passes the tenant it resolved from the website
 *                     host and the refs the academy chose. Offers on the site today or starting
 *                     later, and ones that ended within `endedWithinDays` (the site's "Recently
 *                     ended" card); past that, or switched off, or used up, an offer drops out by
 *                     itself. Camps (`prd_…`, kind camp, active) come with their price.
 *   siteOfferChoices  internal, as the signed-in editor: everything the Choose offers drawer lists
 *                     (ended ones too, marked). Staff who may change fees get it with the names they
 *                     gave the discounts; every other caller gets `allowed: false` and the same
 *                     offers as PUBLIC TERMS only (no staff name), so the fees panel can show what is
 *                     offered, read-only ("Only finance staff can change offers"). The caller (marketing)
 *                     has already checked that they may edit the website.
 *
 * An offer's ref is `sibling` (the one rule in Settings, pricing.sibling.rule) or `dsc_…` (a
 * discount record). `early_bird` is a discount that applies to camps only; every other discount is
 * a `promotion`. Choosing offers is `discounts.manage` or `finance.manage` (`maySiteFees`),
 * checked in `siteChoicesAllowed` (site-data.ts), like fees.
 */

export type SiteOfferType = "sibling" | "promotion" | "early_bird";
/** Not on the site: `ended` (past its last day), `off` (switched off, used up, or a rule at zero). */
export type SiteOfferStatus = "live" | "upcoming" | "ended" | "off";

export interface SiteOfferFacts {
  ref: string;
  type: SiteOfferType;
  /** `ended`: past its last day, but within `endedWithinDays` (the site's "Recently ended"). */
  state: "live" | "upcoming" | "ended";
  /** `sibling`: basis points off the second child and off every child after. */
  siblings?: { secondChildBps: number; thirdPlusBps: number };
  /** Discounts: a share in basis points, or a fixed amount in minor units. */
  discount?: { kind: "percent" | "fixed"; value: number; currency: string | null };
  /** `YYYY-MM-DD`, the academy's days. */
  startsOn: string | null;
  endsOn: string | null;
  /** What it applies to: order kinds and `registration` / `payment_plan` / `payg`. */
  targets: string[];
  /** Programme scope paths the offer is limited to; empty = every group. */
  scopePaths: string[];
  /**
   * Check-out may not give the discount at the listed price, so the site shows its terms but no
   * "price after the offer" (SI28). Every stored discount is restricted: check-out applies one only
   * through a typed promo code (a code-less one is never applied), and then still enforces its per-payer
   * limit and minimum order.
   */
  restricted?: boolean;
}

export interface SiteCampFacts {
  /** prd_… */
  ref: string;
  amountMinor: number;
  currency: string;
}

/** One line of the Choose offers drawer (staff only: carries the discount's name). */
export interface SiteOfferChoiceFacts extends Omit<SiteOfferFacts, "state"> {
  /** The name staff gave it (sibling rule: empty, the site's words call it the sibling offer). */
  name: string;
  status: SiteOfferStatus;
}

export interface SiteCampChoiceFacts extends SiteCampFacts {
  name: string;
}

interface DiscountSqlRow {
  id: string;
  name: string;
  kind: string;
  value: number;
  currency: string | null;
  applies_to: string[];
  valid_from: string | null;
  valid_until: string | null;
  max_redemptions: number | null;
  active: boolean;
  scope_paths: unknown;
  redeemed: string | number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const pgArray = (uuids: readonly string[]): string => `{${uuids.join(",")}}`;

const uuidOf = (kind: "discount" | "product", ref: string): string | null => {
  try {
    return fromPublicId(kind, ref);
  } catch {
    return null;
  }
};

const day = (v: unknown): string | null => (typeof v === "string" && DAY.test(v) ? v : null);

const paths = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((p): p is string => typeof p === "string" && /^[A-Za-z0-9_.]{1,500}$/.test(p))
    : [];

/** A discount that applies to camps and nothing else is an early-bird offer (pure; exported for tests). */
export const offerTypeOf = (targets: readonly string[]): SiteOfferType =>
  targets.length > 0 && targets.every((t) => t === "camp") ? "early_bird" : "promotion";

/**
 * Where an offer stands on a day (pure; exported for tests). `today` and the offer's days are
 * `YYYY-MM-DD` in the academy's zone; `endsOn` is the last day it is on.
 */
export function offerStatus(
  o: { active: boolean; startsOn: string | null; endsOn: string | null; usedUp?: boolean },
  today: string,
): SiteOfferStatus {
  // Switched off or used up comes first: Finance's own record is never shown as a "recently ended" offer.
  if (!o.active || o.usedUp) return "off";
  if (o.endsOn && today > o.endsOn) return "ended";
  if (o.startsOn && today < o.startsOn) return "upcoming";
  return "live";
}

const dayNumber = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** Whether an offer whose last day was `endsOn` ended within `days` days before `today` (pure). */
export const endedRecently = (endsOn: string | null, today: string, days = 0): boolean =>
  !!endsOn && Number.isInteger(days) && days > 0 && dayNumber(today) - dayNumber(endsOn) <= days;

/**
 * The academy's today, `YYYY-MM-DD`, as the caller computed it in the academy's own time zone. There is
 * no default: the UTC date is the wrong day for hours around midnight in Dubai (follow-up 47), so a
 * caller that omits it is refused instead of being given a wrong answer.
 */
const todayOf = (v: string | undefined): string => {
  if (v && DAY.test(v)) return v;
  throw coded.invalidArgument("commerce_today_required", "today is required, as YYYY-MM-DD");
};

const DISCOUNT_SELECT = `
  SELECT d.id::text AS id, d.name, d.kind, d.value, d.currency, d.applies_to,
         to_char(d.valid_from, 'YYYY-MM-DD') AS valid_from,
         to_char(d.valid_until, 'YYYY-MM-DD') AS valid_until,
         d.max_redemptions, d.active, d.session_eligibility->'scopePaths' AS scope_paths,
         (SELECT COUNT(*) FROM discount_redemptions r
           WHERE r.tenant_id = d.tenant_id AND r.discount_id = d.id)::text AS redeemed
    FROM discounts d
   WHERE d.tenant_id = ?::uuid`;

const sqlWire = (r: DiscountSqlRow, today: string): SiteOfferChoiceFacts | null => {
  const value = Number(r.value);
  if (!Number.isSafeInteger(value) || value < 0) return null;
  if (r.kind !== "percent" && r.kind !== "fixed") return null;
  if (r.kind === "percent" && value > 10_000) return null;
  if (r.kind === "fixed" && !(typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency)))
    return null;
  const targets = [...(r.applies_to ?? [])];
  const startsOn = day(r.valid_from);
  const endsOn = day(r.valid_until);
  return {
    ref: toPublicId("discount", r.id),
    type: offerTypeOf(targets),
    name: r.name,
    status: offerStatus(
      {
        active: r.active,
        startsOn,
        endsOn,
        usedUp: r.max_redemptions !== null && Number(r.redeemed) >= r.max_redemptions,
      },
      today,
    ),
    discount: {
      kind: r.kind,
      value,
      currency: r.kind === "fixed" ? r.currency : null,
    },
    startsOn,
    endsOn,
    targets,
    scopePaths: paths(r.scope_paths),
    // No discount is unrestricted: a code-less one is never applied at check-out (orders.ts looks a discount
    // up by its typed code only), so a public "after" price for it would be a price nobody is charged (SI28).
    restricted: true,
  };
};

/** The sibling rule as an offer line, or null when both shares are zero (no rule in force). */
const siblingChoice = (rule: {
  secondChildBps: number;
  thirdPlusBps: number;
}): SiteOfferChoiceFacts => ({
  ref: "sibling",
  type: "sibling",
  name: "",
  status: rule.secondChildBps > 0 || rule.thirdPlusBps > 0 ? "live" : "off",
  siblings: { secondChildBps: rule.secondChildBps, thirdPlusBps: rule.thirdPlusBps },
  startsOn: null,
  endsOn: null,
  targets: [],
  scopePaths: [],
});

interface ProductSqlRow {
  id: string;
  name: string;
  price_minor: string | number;
  currency: string;
}

const campOf = (r: ProductSqlRow): SiteCampChoiceFacts | null => {
  const amount = Number(r.price_minor);
  if (!Number.isSafeInteger(amount) || amount < 0 || !/^[A-Z]{3}$/.test(r.currency)) return null;
  return {
    ref: toPublicId("product", r.id),
    name: r.name,
    amountMinor: amount,
    currency: r.currency,
  };
};

const CAMP_SELECT = `
  SELECT id::text AS id, name, price_minor, currency FROM products
   WHERE tenant_id = ?::uuid AND kind = 'camp' AND active`;

export const siteOffers = api(
  { expose: false, method: "POST", path: "/internal/commerce/site-offers" },
  async (req: {
    tenantId: string;
    /** `sibling` and `dsc_…` refs the academy chose. */
    refs: string[];
    /** `prd_…` camps the academy chose. */
    campRefs?: string[];
    /** The academy's today, `YYYY-MM-DD` (marketing reads its zone); default: UTC today. */
    today?: string;
    /** Keep an offer this many days after its last day, as `ended`; default 0 (drops out at once). */
    endedWithinDays?: number;
  }): Promise<{ offers: SiteOfferFacts[]; camps: SiteCampFacts[] }> =>
    guard(async () => {
      const today = todayOf(req.today);
      const discountIds = [
        ...new Set(req.refs.slice(0, 50).flatMap((r) => uuidOf("discount", r) ?? [])),
      ];
      const campIds = [
        ...new Set((req.campRefs ?? []).slice(0, 50).flatMap((r) => uuidOf("product", r) ?? [])),
      ];
      const wantsSibling = req.refs.includes("sibling");
      if (!discountIds.length && !campIds.length && !wantsSibling) return { offers: [], camps: [] };
      const tenant = fromPublicId("tenant", req.tenantId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = discountIds.length
          ? await em.execute<DiscountSqlRow[]>(`${DISCOUNT_SELECT} AND d.id = ANY(?::uuid[])`, [
              tenant,
              pgArray(discountIds),
            ])
          : [];
        const camps = campIds.length
          ? await em.execute<ProductSqlRow[]>(`${CAMP_SELECT} AND id = ANY(?::uuid[])`, [
              tenant,
              pgArray(campIds),
            ])
          : [];
        const sibling = wantsSibling ? siblingChoice((await loadSettings(em)).sibling) : null;
        const shown = [
          ...(sibling ? [sibling] : []),
          ...rows.flatMap((r) => sqlWire(r, today) ?? []),
        ]
          // What is on the site today or starts later, and what ended only a short while ago.
          .flatMap((o): SiteOfferFacts[] => {
            const state =
              o.status === "live" || o.status === "upcoming"
                ? o.status
                : o.status === "ended" && endedRecently(o.endsOn, today, req.endedWithinDays)
                  ? ("ended" as const)
                  : null;
            return state
              ? [
                  {
                    ref: o.ref,
                    type: o.type,
                    state,
                    ...(o.siblings ? { siblings: o.siblings } : {}),
                    ...(o.discount ? { discount: o.discount } : {}),
                    startsOn: o.startsOn,
                    endsOn: o.endsOn,
                    targets: o.targets,
                    scopePaths: o.scopePaths,
                    ...(o.restricted ? { restricted: true } : {}),
                  },
                ]
              : [];
          });
        return {
          offers: shown,
          camps: camps.flatMap((c) => {
            const k = campOf(c);
            return k ? [{ ref: k.ref, amountMinor: k.amountMinor, currency: k.currency }] : [];
          }),
        };
      });
    }),
);

/**
 * What the Choose offers drawer lists, as the signed-in editor. Staff who may not change fees get
 * `allowed: false` and the public terms, with no staff-given name, of the offers and camps the site
 * already names (`refs`, `campRefs`: the drawer is closed to them but the panel still shows what the
 * site offers, board EditorSectionFees); never the terms of a discount the site does not offer.
 */
export const siteOfferChoices = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/site-offer-choices" },
  async (req: {
    /** The academy's today, `YYYY-MM-DD`, in its own time zone (required). */
    today?: string;
    /**
     * The offer and camp refs the site already shows (its fees sections). Staff who may not change
     * offers get the terms of these only, never of every live discount (F70); finance staff ignore it.
     */
    refs?: string[];
    campRefs?: string[];
  }): Promise<{
    allowed: boolean;
    offers: SiteOfferChoiceFacts[];
    camps: SiteCampChoiceFacts[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const allowed = maySiteFees(a);
      const today = todayOf(req.today);
      return withTenant(await getOrm(), a, async (em) => {
        const tenant = fromPublicId("tenant", a.tenantID);
        const rows = await em.execute<DiscountSqlRow[]>(
          `${DISCOUNT_SELECT} ORDER BY d.created_at DESC LIMIT 200`,
          [tenant],
        );
        const camps = await em.execute<ProductSqlRow[]>(`${CAMP_SELECT} ORDER BY name LIMIT 100`, [
          tenant,
        ]);
        // Public terms only for staff who may not change offers: the name staff gave a discount
        // ("Early bird, staff kids") is Finance's, never shown to them.
        const blank = <T extends { name: string }>(x: T): T => (allowed ? x : { ...x, name: "" });
        // And only the offers the site can show (on today or starting later): a discount that
        // ended, was switched off or used up is Finance's record, not a public term (F37).
        const onTheSite = (o: { status: SiteOfferStatus }) =>
          allowed || o.status === "live" || o.status === "upcoming";
        // And for them only what the site already offers: the discounts it names, not every live one.
        const named = new Set((req.refs ?? []).slice(0, 100));
        const namedCamps = new Set((req.campRefs ?? []).slice(0, 100));
        const onThisSite = (o: { ref: string }) => allowed || named.has(o.ref);
        return {
          allowed,
          offers: [
            siblingChoice((await loadSettings(em)).sibling),
            ...rows.flatMap((r) => sqlWire(r, today) ?? []),
          ]
            .filter(onTheSite)
            .filter(onThisSite)
            .map(blank),
          camps: camps
            .flatMap((c) => campOf(c) ?? [])
            .filter((c) => allowed || namedCamps.has(c.ref))
            .map(blank),
        };
      });
    }),
);

/**
 * Of the offer and camp refs a caller may choose (`discounts.manage` or `finance.manage`, checked by
 * the caller), which exist in their academy and cannot be shown now: `ended` or `off`. Called by
 * `siteChoicesAllowed` (site-data.ts).
 */
export async function offerRefsState(
  em: EntityManager,
  tenantId: string,
  refs: readonly string[],
  today: string,
): Promise<{ exist: Set<string>; unavailable: { ref: string; why: "ended" | "off" }[] }> {
  const exist = new Set<string>();
  const unavailable: { ref: string; why: "ended" | "off" }[] = [];
  const discountIds = refs.flatMap((r) =>
    r.startsWith("dsc_") ? (uuidOf("discount", r) ?? []) : [],
  );
  const campIds = refs.flatMap((r) => (r.startsWith("prd_") ? (uuidOf("product", r) ?? []) : []));
  const tenant = fromPublicId("tenant", tenantId);
  if (refs.includes("sibling")) {
    exist.add("sibling");
    const s = siblingChoice((await loadSettings(em)).sibling);
    if (s.status === "off") unavailable.push({ ref: "sibling", why: "off" });
  }
  if (discountIds.length) {
    const rows = await em.execute<DiscountSqlRow[]>(
      `${DISCOUNT_SELECT} AND d.id = ANY(?::uuid[])`,
      [tenant, pgArray([...new Set(discountIds)])],
    );
    for (const r of rows) {
      const o = sqlWire(r, today);
      if (!o) continue;
      exist.add(o.ref);
      if (o.status === "ended" || o.status === "off")
        unavailable.push({ ref: o.ref, why: o.status });
    }
  }
  if (campIds.length) {
    const rows = await em.execute<(ProductSqlRow & { active: boolean; kind: string })[]>(
      `SELECT id::text AS id, name, price_minor, currency, active, kind FROM products
        WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[])`,
      [tenant, pgArray([...new Set(campIds)])],
    );
    for (const r of rows) {
      if (r.kind !== "camp") continue;
      const ref = toPublicId("product", r.id);
      exist.add(ref);
      if (!r.active) unavailable.push({ ref, why: "off" });
    }
  }
  return { exist, unavailable };
}

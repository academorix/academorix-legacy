/*
 * What commerce's demo seed (./dev-seed.ts) makes, and when it leaves an academy alone. Kept free
 * of Encore imports so a plain unit test reads it (./dev-seed-plan.test.ts).
 *
 * The demo world's money area (platform/tenancy/demo-world-money.ts) builds on these rows: the
 * WELCOME10 kit order (discount_redemptions) and Sara's 5-pack (entitlement lots, reservations,
 * the price book) need the discount and the session pack made here.
 *
 * "Already seeded" means the seed's own kit is there (it is the first thing made, and the kit
 * order hangs off it). Products made elsewhere don't count: the tenancy step's website makes the
 * academy's camp product before this seed runs (tenancy/dev-seed-website-offers.ts), and counting
 * every product skipped the whole seed, leaving the money area without its discount and pack.
 */

export interface SeedProductSpec {
  /** Stable part of the product's idempotency key. */
  what: string;
  kind: string;
  name: string;
  priceMinor: number;
  returnWindowDays: number | null;
  variants: string[];
  sessions: number | null;
}

/** The kit the order, return and refund use; its presence marks the academy as seeded. */
export const SEED_KIT: SeedProductSpec = {
  what: "kit",
  kind: "kit",
  name: "Home kit (shirt + shorts)",
  priceMinor: 18_000,
  returnWindowDays: 30,
  variants: ["S", "M", "L"],
  sessions: null,
};

/** The small shop, in the order it is made (amounts in the academy's minor units). */
export const SEED_PRODUCTS: readonly SeedProductSpec[] = [
  SEED_KIT,
  {
    what: "pack",
    kind: "session_pack",
    name: "Private sessions · 5-pack",
    priceMinor: 75_000,
    returnWindowDays: null,
    variants: [],
    sessions: 5,
  },
  {
    what: "event",
    kind: "event",
    name: "Autumn tournament entry",
    priceMinor: 15_000,
    returnWindowDays: null,
    variants: [],
    sessions: null,
  },
];

export interface SeedDiscountSpec {
  name: string;
  code: string;
  kind: "percent";
  /** Basis points: 1000 = 10%. */
  value: number;
  appliesTo: string[];
  maxRedemptions: number;
  perPayerLimit: number;
}

/** The promo code the money area's kit order redeems. */
export const SEED_DISCOUNT: SeedDiscountSpec = {
  name: "Welcome 10%",
  code: "WELCOME10",
  kind: "percent",
  value: 1000,
  appliesTo: ["kit", "session_pack", "camp", "event"],
  maxRedemptions: 100,
  perPayerLimit: 1,
};

/** True for a product this seed made as its marker (the kit), by kind and name. */
export const isSeedMarker = (p: { kind: string; name: string }): boolean =>
  p.kind === SEED_KIT.kind && p.name === SEED_KIT.name;

export interface CommerceSeedState {
  /** The academy's root scope path (known_tenants); null until tenancy's event arrived. */
  root: string | null;
  /** Membership invoices on record: the seed's payers come from them. */
  membershipInvoices: number;
  /** Products that are the seed's marker (see `isSeedMarker`). */
  markerProducts: number;
}

export type CommerceSeedSkip = "no_root" | "no_membership_invoices" | "already_seeded";

/** Why the seed leaves this academy alone, or null when it seeds it. */
export function commerceSeedSkip(s: CommerceSeedState): CommerceSeedSkip | null {
  if (!s.root) return "no_root";
  if (s.membershipInvoices === 0) return "no_membership_invoices";
  if (s.markerProducts > 0) return "already_seeded";
  return null;
}

/*
 * Resident pricing (owner decision 2026-10-18, academy → family): an academy may give VERIFIED
 * residents a discount on a membership plan. The price comes from the branch / region, never the
 * buyer's location; the discount applies only when a staff-verified identity document of an
 * accepted type, still in date, backs the athlete. A self-declared country never qualifies, and
 * the check runs for every invoice, so an expired or revoked proof stops the discount at the next
 * one (no clawback). Only a document id and its status are kept — never the number.
 */

export type ResidentDiscount = { percent: number } | { fixedMinor: number };

/** Document types an academy may accept as proof of residency (a subset of `DocumentType`). */
export const RESIDENT_PROOF_TYPES: readonly string[] = [
  "emirates_id",
  "gcc_id",
  "national_id",
  "passport",
];

/** Owner decision 2026-10-18: Emirates ID and GCC ID join national ID and passport by default. */
export const DEFAULT_RESIDENT_PROOF: readonly string[] = RESIDENT_PROOF_TYPES;

export interface ResidentPricing {
  enabled: boolean;
  /** Discount per membership plan (public plan id → discount). */
  discounts: Readonly<Record<string, ResidentDiscount>>;
  proof: readonly string[];
}

export const DEFAULT_RESIDENT_PRICING: ResidentPricing = {
  enabled: false,
  discounts: {},
  proof: DEFAULT_RESIDENT_PROOF,
};

/** Null when `v` is a valid `{ planId: { percent } | { fixedMinor } }` map (settings validator). */
export function residentDiscountsError(v: unknown): string | null {
  if (typeof v !== "object" || v === null || Array.isArray(v))
    return "Give a discount per membership plan";
  for (const [plan, d] of Object.entries(v)) {
    const x = d as { percent?: unknown; fixedMinor?: unknown } | null;
    const hasPercent = x?.percent !== undefined;
    const hasFixed = x?.fixedMinor !== undefined;
    if (!plan.startsWith("pln_") || hasPercent === hasFixed)
      return `Plan ${plan}: give either a percent or a fixed amount`;
    if (hasPercent && !(typeof x!.percent === "number" && x!.percent > 0 && x!.percent <= 100))
      return `Plan ${plan}: percent is above 0 and at most 100`;
    if (hasFixed && !(Number.isSafeInteger(x!.fixedMinor) && (x!.fixedMinor as number) > 0))
      return `Plan ${plan}: the fixed amount is whole minor units above 0`;
  }
  return null;
}

/** Null when `v` is a non-empty list of accepted proof document types. */
export function residentProofError(v: unknown): string | null {
  if (!Array.isArray(v) || v.length === 0) return "Accept at least one proof document type";
  return v.every((t) => RESIDENT_PROOF_TYPES.includes(t as string))
    ? null
    : `Proof types are ${RESIDENT_PROOF_TYPES.join(", ")}`;
}

export interface ResidentPriceInput {
  /** The standard price of the plan for this branch / region, minor units. */
  priceMinor: number;
  planId: string | null;
  settings: ResidentPricing;
  /** A verified, in-date proof of an accepted type exists (the caller checked it; never self-declared). */
  residencyVerified: boolean;
}

export interface ResidentPrice {
  /** What is charged, minor units. */
  priceMinor: number;
  /** The standard price, for "Resident price — verified" next to it. */
  standardMinor: number;
  discountMinor: number;
  resident: boolean;
}

export function residentPrice(i: ResidentPriceInput): ResidentPrice {
  const standard = { priceMinor: i.priceMinor, standardMinor: i.priceMinor, discountMinor: 0 };
  const d = i.planId ? i.settings.discounts[i.planId] : undefined;
  if (!i.settings.enabled || !i.residencyVerified || !d) return { ...standard, resident: false };
  const raw = "percent" in d ? Math.round((i.priceMinor * d.percent) / 100) : d.fixedMinor;
  const discountMinor = Math.min(Math.max(raw, 0), i.priceMinor);
  if (discountMinor === 0) return { ...standard, resident: false };
  return {
    priceMinor: i.priceMinor - discountMinor,
    standardMinor: i.priceMinor,
    discountMinor,
    resident: true,
  };
}

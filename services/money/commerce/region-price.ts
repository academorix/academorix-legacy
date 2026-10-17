import { parseId } from "@academorix/domain";
import { APIError } from "encore.dev/api";

/*
 * Academy regional pricing (row 20.17/20.18, owner asks 2026-10-17 §3): a membership plan may
 * carry a price per commercial region (the `Region` each branch belongs to, tenancy) in that
 * region's currency. A branch whose region has no entry pays the plan's base price, so an
 * academy with one region sees no change.
 */

export interface RegionPriceJson {
  regionId: string;
  priceMinor: number;
  currency: string;
}

const MAX_REGION_PRICES = 50;

/** Validate a client-sent list (trust boundary): reg_ ids, whole minor units, ISO currency, no repeats. */
export function checkRegionPrices(
  input: readonly RegionPriceJson[] | undefined,
): RegionPriceJson[] {
  const list = input ?? [];
  if (list.length > MAX_REGION_PRICES) throw APIError.invalidArgument("Too many regional prices");
  const seen = new Set<string>();
  return list.map((r) => {
    try {
      parseId("region", r.regionId);
    } catch {
      throw APIError.invalidArgument("regionId must be a region id (reg_…)");
    }
    if (seen.has(r.regionId)) throw APIError.invalidArgument("One price per region");
    seen.add(r.regionId);
    if (!Number.isSafeInteger(r.priceMinor) || r.priceMinor < 0)
      throw APIError.invalidArgument("Price must be whole minor units");
    if (!/^[A-Z]{3}$/.test(r.currency))
      throw APIError.invalidArgument("Currency is an ISO 4217 code");
    return { regionId: r.regionId, priceMinor: r.priceMinor, currency: r.currency };
  });
}

/**
 * The price a plan sells at in `regionId`. A regional entry applies only in the currency the
 * invoice will be issued in (`invoiceCurrency`) — never a number in one currency billed as another.
 */
export function regionalPlanPrice(
  plan: { priceMinor: number; currency: string; regionPrices?: readonly RegionPriceJson[] | null },
  regionId: string | null,
  invoiceCurrency: string,
): { priceMinor: number; currency: string } {
  const hit = regionId ? plan.regionPrices?.find((r) => r.regionId === regionId) : undefined;
  if (hit && hit.currency === invoiceCurrency)
    return { priceMinor: hit.priceMinor, currency: hit.currency };
  return { priceMinor: plan.priceMinor, currency: plan.currency };
}

import { parseId } from "@academorix/domain";
import { coded } from "../../../../../../lib/errors";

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
  if (list.length > MAX_REGION_PRICES)
    throw coded.invalidArgument("commerce_too_many_regional_prices", "Too many regional prices");
  const seen = new Set<string>();
  return list.map((r) => {
    try {
      parseId("region", r.regionId);
    } catch {
      throw coded.invalidArgument(
        "commerce_regionid_must_be_region_id_reg",
        "regionId must be a region id (reg_…)",
      );
    }
    if (seen.has(r.regionId))
      throw coded.invalidArgument("commerce_one_price_per_region", "One price per region");
    seen.add(r.regionId);
    if (!Number.isSafeInteger(r.priceMinor) || r.priceMinor < 0)
      throw coded.invalidArgument(
        "commerce_price_must_be_whole_minor_units",
        "Price must be whole minor units",
      );
    if (!/^[A-Z]{3}$/.test(r.currency))
      throw coded.invalidArgument(
        "commerce_currency_is_iso_4217_code",
        "Currency is an ISO 4217 code",
      );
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

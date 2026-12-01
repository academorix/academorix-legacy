/**
 * The academy's written instruction for a desk that can't verify a pickup offline (spec 054 OD-5,
 * setting `frontDesk.pickup.offlineFallback`). Mirrors the server's default
 * (services/academorix/academy/reception/src/modules/reception/functions/settings-definitions.function.ts), so a desk that never loaded settings
 * still shows a safe instruction. Pure, so it is unit-testable.
 */
export const PICKUP_FALLBACK_KEY = "frontDesk.pickup.offlineFallback";

export const PICKUP_FALLBACK_DEFAULT =
  "Pickup can't be checked without a connection. Do not release the child. Ask the collector to wait, confirm them with the coach and the child's guardian by phone, and follow the academy's pickup policy.";

export function pickupFallbackText(
  entries: readonly { key: string; value: unknown }[] | undefined,
): string {
  const v = entries?.find((e) => e.key === PICKUP_FALLBACK_KEY)?.value;
  return typeof v === "string" && v.trim() ? v.trim() : PICKUP_FALLBACK_DEFAULT;
}

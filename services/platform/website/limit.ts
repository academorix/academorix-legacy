import { coded } from "../../lib/errors";
import { edgeClient, skipIp, type RateLimitRule } from "../../lib/rate-limit";
import { publicLimits } from "./cache";
import { beaconRefusal, limitedAt } from "./limit-rule";

/*
 * Binds the public limits (`limit-rule.ts`) to this service's counter and the caller's address (a
 * salted hash of it is what is stored: `lib/rate-limit.ts`). One helper for every public endpoint.
 */

/** The caller's address and whether it carries our edge proof; "unknown" outside a request. */
function caller(): { ip: string; trusted: boolean } {
  try {
    return edgeClient();
  } catch {
    return { ip: "unknown", trusted: false };
  }
}

/** Counts the caller under `rule` (skipped where no address exists: `encore test`). */
export async function limited(rule: RateLimitRule): Promise<void> {
  const { ip } = caller();
  if (skipIp(ip)) return;
  await limitedAt(publicLimits, rule, ip);
}

/** `limited`, for a beacon that writes: also refuses a caller without the edge proof once required. */
export async function limitedBeacon(rule: RateLimitRule): Promise<void> {
  const refusal = beaconRefusal(caller().trusted);
  if (refusal) throw coded.notFound("website_not_found", refusal);
  await limited(rule);
}

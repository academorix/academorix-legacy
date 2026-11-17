// Academorix file contract:
// Purpose: Counts a public visitor or beacon call against this service's cache and refuses with 429 over the limit.
// Boundary: what limit.service declares and nothing the rest of the public_site module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { coded } from "../../../../../../lib/errors";
import { edgeClient, skipIp, type RateLimitRule } from "../../../../../../lib/rate-limit";
import { publicLimits } from "../../../../cache";
import { beaconRefusal, limitedAt } from "../functions/limit-rule.function";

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

/**
 * `limited`, for a beacon that writes: refuses a caller without the edge proof (`website_not_found`).
 * Under `encore test` a call carries no headers at all (`skipIp`), so the proof is not asked there:
 * the refusal itself is covered by `limit-rule.test.ts`.
 */
export async function limitedBeacon(rule: RateLimitRule): Promise<void> {
  const { ip, trusted } = caller();
  const refusal = beaconRefusal(trusted || skipIp(ip));
  if (refusal) throw coded.notFound("website_not_found", refusal);
  await limited(rule);
}

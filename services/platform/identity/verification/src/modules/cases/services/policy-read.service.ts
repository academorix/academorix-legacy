// Academorix file contract:
// Purpose: policy read service, part of the cases module.
// Boundary: what policy-read.service declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { warn } from "encore.dev/log";
import { settings } from "~encore/clients";

import {
  DEFAULT_VERIFICATION_POLICY,
  policyFromValues,
  type VerificationPolicy,
} from "../functions/policy.function";

/*
 * An academy's verification policy (ACA-704) from the `verification.*` settings: the academy's own
 * value for the per-academy key, Ops' platform values for the rest, else the decided defaults
 * (policy.ts). The tenant id is always the caller's session academy or the webhook's verified
 * correlation, never request input. Cached 30 s per academy; when the Settings Service can't
 * answer, the last values read (up to an hour old) apply, else the defaults, which are the decided
 * policy (UAE only, staff checks off), so an outage never widens who is checked or where.
 */

const TTL_MS = 30_000;
const STALE_MS = 3_600_000;

const cache = new Map<string, { at: number; policy: VerificationPolicy }>();

export async function verificationPolicy(tenantId: string): Promise<VerificationPolicy> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.policy;
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "verification." });
    const policy = policyFromValues(Object.fromEntries(entries.map((e) => [e.key, e.value])));
    cache.set(tenantId, { at: Date.now(), policy });
    return policy;
  } catch (e) {
    warn("verification policy unavailable; last known or the defaults apply", {
      error: e instanceof Error ? e.name : "error",
    });
    if (hit && Date.now() - hit.at < STALE_MS) return hit.policy;
    return DEFAULT_VERIFICATION_POLICY;
  }
}

// Academorix file contract:
// Purpose: Pure per-visitor limit rules of the public endpoints, the beacon edge-proof check and the counting function.
// Boundary: what limit-rule.function declares and nothing the rest of the public_site module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { hit, type RateLimitKey, type RateLimitRule } from "../../../../../../lib/rate-limit";
import type { IntKeyspace } from "encore.dev/storage/cache";

/*
 * The per-visitor limits of the public endpoints, pure (no Encore runtime): the rules, and the one
 * function that counts a visitor against a counter. `limit.ts` binds it to this service's cache and
 * the caller's address; the tests bind it to an in-memory counter and an explicit address.
 */

/** The four read documents (promotions, catalogue, status, providers) the edge caches 60 s. */
export const PUBLIC_RULE: RateLimitRule = { bucket: "website-public", max: 120, windowMs: 60_000 };
/** The redirect document the landing edge reads. */
export const CONTENT_PUBLIC_RULE: RateLimitRule = {
  bucket: "website-content-public",
  max: 120,
  windowMs: 60_000,
};
/**
 * The two POST beacons (a redirect was used, something was served from a fallback). They write one
 * counter row each, so they are the tightest: no more than a few per visitor per minute is real.
 */
export const BEACON_RULE: RateLimitRule = {
  bucket: "website-content-beacon",
  max: 120,
  windowMs: 60_000,
};
export const FALLBACK_RULE: RateLimitRule = {
  bucket: "website-fallback-report",
  max: 60,
  windowMs: 60_000,
};

/**
 * What the beacons accept (documented here, enforced in the endpoints): `path` and `from` at most 200
 * characters after trimming and only `[a-z0-9/_-.~%]`; `kind` one of a closed list; `locale` one of
 * en, ar, ru (anything else is counted as "-"); at most `MAX_PATHS_PER_DAY` distinct paths per kind and
 * day (the rest count under `/other`), and rows older than `COUNTS_RETENTION_DAYS` are purged daily.
 */
export const COUNTS_RETENTION_DAYS = 90;

/**
 * The landing's edge proof (`x-academorix-edge-proof` = the value of `EdgeWorkerSharedSecret`, the
 * same check marketing's website-leads makes) is what lets the beacons be accepted only from our own
 * landing (apps/web sends it on `fallback-report` from the Worker's `EDGE_WORKER_SHARED_SECRET`
 * binding). `beaconRefusal` answers `not_found` (website_not_found) for a beacon without it, and an
 * unset or placeholder secret never proves anything, so the counters stay empty where it is unset.
 */
export const BEACON_NEEDS_EDGE_PROOF = true;

/** The refusal sentence for a beacon, or null when it is accepted. */
export function beaconRefusal(
  trusted: boolean,
  required: boolean = BEACON_NEEDS_EDGE_PROOF,
): string | null {
  return required && !trusted ? "this counter only accepts the Academorix website" : null;
}

/** Counts one hit of `ip` under `rule`; `resource_exhausted` (429 over HTTP) over the limit. */
export function limitedAt(
  counter: IntKeyspace<RateLimitKey>,
  rule: RateLimitRule,
  ip: string,
  now = Date.now(),
): Promise<void> {
  return hit(counter, rule, ip, now);
}

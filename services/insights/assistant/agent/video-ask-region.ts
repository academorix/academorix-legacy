/*
 * "Ask about this match": the region rule (ACA-1399), pure. The academies whose data region is
 * named in the operator-only, audited setting `ai.video.ask.allowedRegions` (seeded "us") may
 * ask; every other academy is refused. Widening the list to "uae" is a cross-border transfer
 * decision for the owner (video-AI switch-on and DPIA sign-off), never a code change.
 */

/** A region id as the setting and tenancy write it: lower-case letters only ("us", "uae"). */
const REGION_ID = /^[a-z]{2,8}$/;

/** Words that never name a real region, whatever the setting holds. */
const NEVER = new Set(["unknown", "none", "any", "all"]);

/**
 * The setting's comma list as region ids: trimmed, lower-cased, de-duplicated, anything that is
 * not a plain region id dropped. Empty or garbled = no region allowed (fails closed).
 */
export function allowedVideoAskRegions(value: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of (value ?? "").split(",")) {
    const r = raw.trim().toLowerCase();
    if (REGION_ID.test(r) && !NEVER.has(r) && !out.includes(r)) out.push(r);
  }
  return out;
}

/** Whether an academy in `region` may ask: a known region that the list names. */
export function videoAskRegionAllowed(
  region: string | null | undefined,
  allowed: readonly string[],
): boolean {
  if (!region || NEVER.has(region) || !REGION_ID.test(region)) return false;
  return allowed.includes(region);
}

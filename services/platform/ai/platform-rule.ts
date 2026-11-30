/*
 * Platform AI calls (phase 4), the pure rules: model calls made for no academy — the operator's
 * assist (platform operators only, behind `ai.operator.assist`) and the public website's help
 * chat (behind `ai.publicHelp`). Each is a bucket with its own capabilities, output cap and
 * hourly limit, metered in `ai_platform_usage` (counts only). No tools, ever: a platform call
 * never reads or changes records. No Encore.
 */

export const PLATFORM_BUCKETS = ["operator", "public"] as const;
export type PlatformBucket = (typeof PLATFORM_BUCKETS)[number];

/** The capabilities each bucket may meter (a closed list). */
export const PLATFORM_CAPABILITIES: Record<PlatformBucket, readonly string[]> = {
  operator: ["operator.ticket-triage", "operator.academy-health", "operator.assistant"],
  public: ["public.help"],
};

/**
 * Capabilities whose call carries one academy's data (its members' ticket text, its roll-up
 * counts): they name that academy (`tenantId`), so the engine checks the academy's data region
 * before anything is sent (ACA-2747 D3, residency-gate.ts `assertTenantResidency`). The operator's
 * assistant names the academy when one is chosen on the page; the public help chat never does.
 */
export const ACADEMY_DATA_CAPABILITIES: readonly string[] = [
  "operator.ticket-triage",
  "operator.academy-health",
];

/** Calls per hour for the whole bucket in this region (the public one is also per visitor). */
export const PLATFORM_HOURLY: Record<PlatformBucket, number> = { operator: 300, public: 600 };

export const PLATFORM_MAX_OUTPUT: Record<PlatformBucket, number> = { operator: 900, public: 500 };
export const PLATFORM_MAX_SYSTEM = 130_000;
export const PLATFORM_MAX_PROMPT = 8_000;

export const isPlatformBucket = (v: unknown): v is PlatformBucket =>
  typeof v === "string" && (PLATFORM_BUCKETS as readonly string[]).includes(v);

/** Why a platform request is refused, or null. */
export function platformRefusal(req: {
  bucket: unknown;
  capability: unknown;
  system: unknown;
  prompt: unknown;
  tenantId?: unknown;
}): string | null {
  if (!isPlatformBucket(req.bucket)) return "unknown bucket";
  if (
    typeof req.capability !== "string" ||
    !PLATFORM_CAPABILITIES[req.bucket].includes(req.capability)
  )
    return "unknown capability for this bucket";
  if (
    typeof req.system !== "string" ||
    !req.system.trim() ||
    req.system.length > PLATFORM_MAX_SYSTEM
  )
    return "system text is required and bounded";
  if (
    typeof req.prompt !== "string" ||
    !req.prompt.trim() ||
    req.prompt.length > PLATFORM_MAX_PROMPT
  )
    return `prompt must be 1–${PLATFORM_MAX_PROMPT} characters`;
  const named = req.tenantId !== undefined && req.tenantId !== null;
  if (named && (typeof req.tenantId !== "string" || !req.tenantId || req.tenantId.length > 64))
    return "tenantId must be an academy id";
  if (ACADEMY_DATA_CAPABILITIES.includes(req.capability) && !named)
    return "this capability carries an academy's data, so it names the academy (tenantId)";
  if (req.bucket === "public" && named) return "the public help chat is about no academy";
  return null;
}

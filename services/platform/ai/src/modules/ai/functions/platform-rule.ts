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
  return null;
}

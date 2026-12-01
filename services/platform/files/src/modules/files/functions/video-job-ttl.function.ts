// Academorix file contract:
// Purpose: how long a video job's input URLs live: the hour by default, or a shorter lifetime a job asks for (the EU GPU job asks 15 minutes, ADR 0073 addendum), never longer.
// Boundary: pure numbers; no Encore, no storage.
// Runtime: encore service (files), also plain node for tests
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: EU GPU processing)

/** The default lifetime of a job's input URLs (one hour). */
export const INPUT_URL_TTL_S = 60 * 60;
/** The shortest input URL a job may ask for. */
export const MIN_INPUT_URL_TTL_S = 60;

/** A job's input URL lifetime: the hour, or a shorter whole number of seconds (never longer). */
export function inputUrlTtl(ttlSeconds: number | undefined): number {
  if (ttlSeconds === undefined || !Number.isFinite(ttlSeconds)) return INPUT_URL_TTL_S;
  return Math.min(INPUT_URL_TTL_S, Math.max(MIN_INPUT_URL_TTL_S, Math.floor(ttlSeconds)));
}

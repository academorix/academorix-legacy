/*
 * The Video Analytics pool, the pure part (no Encore, no I/O; video-pool.test.ts). Owner decision
 * 2026-11-12 (AI-OWNER-DECISIONS item 7): a second allowance next to the Sidekick credits, metered
 * in videos. One video = up to 120 minutes of footage (`videoUnitsFor` in @academorix/domain).
 *
 * The order of checks matches the credits (ADR 0038 §6, without the member cap — a video is
 * started by staff for the academy): the academy's own cap (top-ups never lift it) → the plan's
 * videos this month → purchased packs, oldest-expiring first. A job is all or nothing: it is
 * accepted only when every one of its videos has room; the plan pays what it can and the packs
 * pay the rest.
 */

export type VideoStop = "academy_cap" | "allowance" | null;

export interface VideoGateNumbers {
  /** The videos this job counts as (at least 1). */
  videos: number;
  /** Videos counted this month (reserved or settled; released ones never count). */
  used: number;
  /** The part of `used` the plan paid. */
  planUsed: number;
  /** The academy's own cap (`billing.credits.video.academyCap`); null / 0 = none. */
  academyCap: number | null;
  /** The plan's videos a month (after any contract figure); null = no plan limit. */
  allowance: number | null;
  /** Purchased videos left (unexpired packs). */
  packsLeft: number;
}

export interface VideoGateResult {
  stop: VideoStop;
  /** Videos paid from the plan allowance. */
  planVideos: number;
  /** Videos paid from purchased packs. */
  topUpVideos: number;
}

/** Whether a job may be accepted, and which pool pays each of its videos. */
export function videoGate(n: VideoGateNumbers): VideoGateResult {
  const videos = Math.max(1, Math.trunc(n.videos));
  const none = { planVideos: 0, topUpVideos: 0 };
  if (n.academyCap !== null && n.academyCap > 0 && n.used + videos > n.academyCap)
    return { stop: "academy_cap", ...none };
  if (n.allowance === null) return { stop: null, planVideos: videos, topUpVideos: 0 };
  const planLeft = Math.max(0, n.allowance - n.planUsed);
  const planVideos = Math.min(videos, planLeft);
  const topUpVideos = videos - planVideos;
  if (topUpVideos > Math.max(0, n.packsLeft)) return { stop: "allowance", ...none };
  return { stop: null, planVideos, topUpVideos };
}

/** The limit the alerts measure against: the smaller of the academy's cap and the allowance. */
export function videoAlertLimit(academyCap: number | null, allowance: number | null) {
  const cap = academyCap !== null && academyCap > 0 ? academyCap : null;
  if (cap === null) return allowance;
  return allowance === null ? cap : Math.min(cap, allowance);
}

/** The refusal line (`resource_exhausted`): who can add videos and when they reset. */
export function videoPauseMessage(stop: Exclude<VideoStop, null>, day: string): string {
  if (stop === "academy_cap")
    return `This academy reached its own Video Analytics limit for this month. It resets on ${day}; an owner can raise the limit in Settings → Billing.`;
  return `This academy's Video Analytics videos for this month are used up. They reset on ${day}; an owner can add videos in Settings → AI.`;
}

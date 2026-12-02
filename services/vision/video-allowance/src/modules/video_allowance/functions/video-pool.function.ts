/*
 * The Video Analytics pool, the pure part (no Encore, no I/O; video-pool.test.ts), moved here from
 * platform/ai with the usage ledger (ACA-2797; ai re-exports it for one release). Owner decision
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

// --- footage hours per academy (V21 / VD-3, ACA-857) -----------------------------------------

/**
 * The share of an academy's footage hours at which the Ops view calls it close (the same 80% the
 * academy's own alert uses). Measured in videos (the decided unit): one video = up to 120 minutes.
 */
export const FOOTAGE_CLOSE_PERCENT = 80;

/** Where an academy's footage hours stand this month (words, never colour alone, in the view). */
export type FootageStanding = "ok" | "close" | "used_up";

export interface FootageNumbers {
  /** Videos counted this month (reserved or settled; released ones never count). */
  used: number;
  /** The part of `used` the plan paid. */
  planUsed: number;
  /** The plan's videos a month after any contract figure; null = no plan limit. */
  allowance: number | null;
  /** Purchased videos left (unexpired packs). */
  packsLeft: number;
}

export interface FootageReading {
  /** Videos the academy can still start this month (plan room + packs); null = no plan limit. */
  left: number | null;
  /** Videos it had this month: used + left; null = no plan limit. */
  total: number | null;
  /** Whole percent of `total` used (0–100); null = no plan limit. */
  percent: number | null;
  standing: FootageStanding;
}

/**
 * An academy's footage hours this month, in videos: what it used against the plan's videos
 * (raised by any contract figure) plus the pack videos it still holds. Close from
 * `FOOTAGE_CLOSE_PERCENT`; used up when nothing is left to start a video with.
 */
export function footageReading(n: FootageNumbers): FootageReading {
  const used = Math.max(0, Math.trunc(n.used));
  if (n.allowance === null) return { left: null, total: null, percent: null, standing: "ok" };
  const planLeft = Math.max(0, Math.trunc(n.allowance) - Math.max(0, Math.trunc(n.planUsed)));
  const left = planLeft + Math.max(0, Math.trunc(n.packsLeft));
  const total = used + left;
  const percent = total > 0 ? Math.min(100, Math.round((used * 100) / total)) : 100;
  const standing: FootageStanding =
    left === 0 ? "used_up" : percent >= FOOTAGE_CLOSE_PERCENT ? "close" : "ok";
  return { left, total, percent, standing };
}

const STANDING_RANK: Record<FootageStanding, number> = { used_up: 0, close: 1, ok: 2 };

/** The Ops order: used up first, then close, then the rest; the fullest first inside each. */
export function compareFootage(
  x: { standing: FootageStanding; percent: number | null; used: number },
  y: { standing: FootageStanding; percent: number | null; used: number },
): number {
  return (
    STANDING_RANK[x.standing] - STANDING_RANK[y.standing] ||
    (y.percent ?? -1) - (x.percent ?? -1) ||
    y.used - x.used
  );
}

/** One academy's footage hours this month (the Ops "close to footage hours" view). */
export interface VideoFootageAcademyWire {
  tenantId: string;
  /** The academy's name (tenancy, read per request). */
  name: string;
  /** Videos counted this month (reserved or settled). */
  used: number;
  /** The part of `used` held by runs still open. */
  reserved: number;
  /** The plan's videos a month after any contract figure; null = no plan limit. */
  allowance: number | null;
  /** True when an operator's contract figure raised the plan's videos. */
  contract: boolean;
  /** Purchased videos left (unexpired packs). */
  packsLeft: number;
  /** Videos it can still start this month; null = no plan limit. */
  left: number | null;
  /** used + left; null = no plan limit. */
  total: number | null;
  /** Whole percent of `total` used; null = no plan limit. */
  percent: number | null;
  standing: FootageStanding;
}

/** Footage hours per academy this month, in videos (operators only; counts only). */
export interface VideoFootageWire {
  /** YYYY-MM (UTC). */
  month: string;
  /** When the month's videos reset (ISO). */
  resetsAt: string;
  /** Footage minutes one video covers (longer footage counts as more videos). */
  minutesPerVideo: number;
  /** The percent from which an academy is close. */
  closePercent: number;
  /** Academies that used videos this month, used up first, then close, then the rest. */
  academies: VideoFootageAcademyWire[];
}

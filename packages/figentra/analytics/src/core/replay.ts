/*
 * Session replay: masked everywhere, off entirely on special-category screens (medical,
 * safeguarding, incidents). A route matching the blocklist stops recording before it renders
 * anything; leaving it resumes only if consent still allows replay.
 */

export const REPLAY_BLOCKED_ROUTES: readonly RegExp[] = [
  /(^|\/)medical([-/]|$)/i, // medical card, medical-edit, the medical service
  /(^|\/)safeguarding(\/|$)/i,
  /(^|\/)cases(\/|$)/i, // safeguarding cases
  /(^|\/)concern(\/|$)/i, // raise a concern
  /(^|\/)incidents?(\/|$)/i,
  /(^|\/)report-incident(\/|$)/i,
  /(^|\/)(rtp|return-to-play)(\/|$)/i,
  // The academy community (spec 055): its moderation queue carries report notes (special
  // category), and the console's moderation and oversight are tabs of the one community route,
  // so the whole community is off (children's photos and names are there too).
  /(^|\/)community(\/|$)/i,
  // Messages: threads with minors and with guardians (replay masks text; this is defence in depth).
  /(^|\/)messages(\/|$)/i,
];

export function replayAllowedOn(
  path: string,
  blocked: readonly RegExp[] = REPLAY_BLOCKED_ROUTES,
): boolean {
  const clean = path.split(/[?#]/)[0] ?? "";
  return !blocked.some((r) => r.test(clean));
}

/**
 * posthog-js `session_recording` options: every input masked, all text masked, media and
 * anything marked `data-analytics-block` blocked.
 */
export const MASKED_REPLAY_CONFIG = {
  maskAllInputs: true,
  maskTextSelector: "*",
  blockSelector: "img, video, canvas, [data-analytics-block]",
  recordCrossOriginIframes: false,
} as const;

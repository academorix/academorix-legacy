/*
 * Session replay: masked everywhere, off entirely on special-category screens (medical,
 * safeguarding, incidents) and on the front-desk check-in station. A route matching the
 * blocklist stops recording before it renders anything; leaving it resumes only if consent
 * still allows replay.
 */

export const REPLAY_BLOCKED_ROUTES: readonly RegExp[] = [
  /(^|\/)medical([-/]|$)/i, // medical card, medical-edit, the medical service
  /(^|\/)safeguarding(\/|$)/i,
  /(^|\/)cases(\/|$)/i, // safeguarding cases
  /(^|\/)concern(\/|$)/i, // raise a concern
  /(^|\/)incidents?(\/|$)/i,
  /(^|\/)report-incident(\/|$)/i,
  /(^|\/)(rtp|return-to-play)(\/|$)/i,
  /(^|\/)front-desk\/kiosk(\/|$)/i, // the check-in station: a screen families stand in front of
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

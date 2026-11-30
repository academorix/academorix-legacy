/*
 * The console routes where the support chat never loads (spec 046, criteria 6.7-6.11): pure and
 * import-free, so the console's node test (`scripts/__tests__/chat-routes.test.mjs`) runs it directly.
 *
 * SENSITIVE_ROUTES is the ONE list of console routes that show special-category data (medical,
 * safeguarding cases, injuries, the audit log where personal data is revealed). The chat widget
 * never loads on them (and shuts down when you navigate onto one), and a screenshot attached to a
 * support ticket from one asks first.
 */

/** Path prefixes (segment-aware: "/health/medical" covers "/health/medical/…"). */
export const SENSITIVE_ROUTES = [
  // Medical & clearances (special category).
  "/health/medical",
  // Safeguarding cases (special category; DSL rota only).
  "/health/safeguarding",
  // Incidents, injuries and return-to-play clearances (health data).
  "/health/incidents",
  // The audit log, where personal and special-category values can be revealed.
  "/settings/audit",
] as const;

/** Whether a console pathname is (inside) a sensitive route. */
export function isSensitiveRoute(pathname: string): boolean {
  const clean = (pathname.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  return SENSITIVE_ROUTES.some((p) => clean === p || clean.startsWith(`${p}/`));
}

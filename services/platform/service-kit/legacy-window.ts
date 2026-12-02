/**
 * @file legacy-window.ts
 * @description Purpose: the dated windows of the old path forms whose token moved out of the URL
 * path (ACA-2952 trace leak lane 2, f2). Boundary: pure date arithmetic, no I/O. Runtime: node
 * (services). Governing contract: packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json `tokenPaths.legacy` and
 * apps/academorix/docs/src/internal/standards/security.md ("A token never rides a URL path").
 */

/*
 * Encore records the URL path of every request, sensitive or not (trace/protocol.rs:228), so a token
 * in a path segment lands in a trace. Each F3 endpoint now takes its token in the body, a header or
 * the query of a sensitive endpoint (never recorded: api/endpoint.rs:724 `uri.path()`,
 * protocol.rs:262 '<redacted>'). An old path form that old app builds, sent emails, a provider's
 * registered URL or a calendar subscription still hit keeps a SHORT dated window: inside it the
 * row answers a redirect hint, a 410 or its one write (never the data); after it, a hint or 410
 * only, and the CI check (`tokenPaths.legacy` removeAfter) fails until the route is deleted.
 *
 * While a legacy row is still called, the path it is called on IS recorded in a sampled trace.
 * Encore samples per endpoint at the root of a trace (docs: platform/observability/tracing), so
 * each legacy row is set to a 0% sampling rate in the Encore Platform dashboard for its window
 * (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md lists them): that is what keeps its token out of the
 * trace store until the route is deleted.
 */

/** The legacy windows, by row (the same dates as `tokenPaths.legacy` removeAfter). */
export const LEGACY_WINDOWS = {
  /** DELETE /notifications/push-devices/:token (app builds before the body form, u5 G5). */
  pushDeviceRevoke: "2026-12-15",
  /** GET /people/invites/preview/:token (app builds before the body form, u5 R1). */
  invitePreview: "2026-12-15",
  /** GET /commerce/pay-links/:token, POST …/:token/intent (website builds before the body form). */
  payLink: "2026-12-15",
  /** GET /public/authority/invitations/:token (Oversight builds before the body form). */
  authorityInvitation: "2026-12-15",
  /** PUT /development/shares/:token/revoke (console builds before the body form). */
  shareRevoke: "2026-12-15",
  /** GET /public/shares/:token (landing Worker builds before the body form). */
  publicShare: "2026-12-15",
  /** PUT /notifications/short-links/:code/revoke (console builds before the body form). */
  shortLinkRevoke: "2026-12-15",
  /**
   * GET /go/:code for a SECURE code (its target holds a pay / invite / recovery token): links
   * already sent in a message live MESSAGE_LINK_DAYS (30) at most, so the window is 30 days.
   */
  secureShortLink: "2026-12-31",
  /** POST /integrations/footbar/webhook/:token, until the URL registered with Footbar is the new one. */
  footbarWebhook: "2026-12-15",
  /**
   * The unsubscribe and opt-in confirm links in emails already sent (a recipient must be able to
   * opt out for at least 30 days after a send; the last path-form mail goes out at the deploy).
   */
  emailLinks: "2027-01-31",
  /** GET /feeds/:feedId/:token, the calendar compatibility window (CTO 1 Dec 2026). */
  calendarFeed: "2027-01-31",
} as const satisfies Record<string, string>;

export type LegacyWindow = keyof typeof LEGACY_WINDOWS;

/**
 * Whether a legacy row is still inside its window at `now`: through the END of its `removeAfter`
 * day in UTC (2026-12-15 is open all of that day and closed from 2026-12-16T00:00Z).
 */
export function legacyOpen(window: LegacyWindow, now: Date = new Date()): boolean {
  return now.getTime() < Date.parse(`${LEGACY_WINDOWS[window]}T00:00:00Z`) + 86_400_000;
}

/** The words a legacy row answers instead of the data: where the token goes now. */
export const movedHint = (newForm: string): string =>
  `This address moved: ${newForm} (the token is never in the URL path). Update the app or use the latest link.`;

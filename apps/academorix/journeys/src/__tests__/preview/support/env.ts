/*
 * Environment for the preview project (apps/academorix/journeys/src/__tests__/preview, row 14.25): a pull request's Encore
 * preview environment, where every provider is fake (services/platform/service-kit/provider-mode.ts), sends land in
 * the recorded inbox and the demo world seeds itself at start (tenancy/preview-seed.ts).
 *
 *   E2E_PREVIEW_API_URL       the preview's API origin, e.g. https://pr123-academorix-xt52.encr.app
 *   E2E_PREVIEW_PR            …or just the pull request number (the URL is derived from it)
 *   ACADEMORIX_DEMO_PASSWORD  the `DemoAccountPassword` secret of the preview (development type
 *                             in Encore): the demo accounts and the preview operator sign in with
 *                             it. Never committed; the run skips without it.
 *
 * Nothing here points at staging or production: those environments answer `not_found` on the
 * test-only endpoints and verify webhooks against real secrets only.
 */

const APP_ID = "academorix-xt52";

const trimSlash = (s: string): string => s.replace(/\/+$/, "");

function previewApiUrl(): string | undefined {
  const url = process.env.E2E_PREVIEW_API_URL;
  if (url) return trimSlash(url);
  const pr = process.env.E2E_PREVIEW_PR;
  return pr && /^\d+$/.test(pr) ? `https://pr${pr}-${APP_ID}.encr.app` : undefined;
}

/** The preview's API origin, or undefined when the shell names none (the project then skips). */
export const PREVIEW_API_URL = previewApiUrl();

/** The demo password, or undefined. */
export function previewPassword(): string | undefined {
  const v = process.env.ACADEMORIX_DEMO_PASSWORD;
  return v && v.length > 0 ? v : undefined;
}

/** The preview operator (services/platform/service-kit/seed/preview-operator.ts). */
export const PREVIEW_OPERATOR_EMAIL = "operator@preview.academorix.test";

/** The demo academy owner the webhook replays act as (services/platform/service-kit/seed/demo-accounts.ts). */
export const DEMO_OWNER_EMAIL = "reem@elite.academy";

/** Why the project skips, or null when it can run. */
export function previewSkipReason(): string | null {
  if (!PREVIEW_API_URL) return "set E2E_PREVIEW_API_URL or E2E_PREVIEW_PR (a preview environment)";
  if (!previewPassword()) return "export ACADEMORIX_DEMO_PASSWORD (never committed)";
  return null;
}

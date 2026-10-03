/*
 * Environment for the live journeys (tests/e2e/journeys). They run against a REAL backend, so
 * nothing here is baked in: URLs and the demo password come from the shell. See docs/TESTING.md.
 *
 *   E2E_CONSOLE_URL          the console under test        default http://localhost:3200
 *   E2E_API_URL              the Encore API origin         default http://localhost:4000
 *   ACADEMORIX_DEMO_PASSWORD the password the dev seed gave the demo accounts (never in the repo;
 *                            the same variable `pnpm --filter @academorix/backend seed:dev` reads).
 *                            Absent: UI sign-in journeys skip, API journeys still run through the
 *                            local-only POST /dev/sign-in.
 *   E2E_TRIAL_EXPIRY_HOOK=1  the backend has a dev-only "expire this academy's trial" endpoint
 *                            (see journeys/05-trial-expiry.spec.ts); off = those steps stay fixme.
 */

const trimSlash = (s: string): string => s.replace(/\/+$/, "");

export const CONSOLE_URL = trimSlash(process.env.E2E_CONSOLE_URL ?? "http://localhost:3200");
export const API_URL = trimSlash(process.env.E2E_API_URL ?? "http://localhost:4000");

/** The demo accounts' password, or undefined when the shell does not provide one. */
export function demoPassword(): string | undefined {
  const v = process.env.ACADEMORIX_DEMO_PASSWORD;
  return v && v.length > 0 ? v : undefined;
}

export const trialExpiryHookAvailable = process.env.E2E_TRIAL_EXPIRY_HOOK === "1";

/** A local backend is the only one that may be seeded or minted dev sessions. */
export const isLocalApi = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(API_URL);

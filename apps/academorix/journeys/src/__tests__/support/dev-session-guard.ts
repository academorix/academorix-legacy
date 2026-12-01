/*
 * When the e2e suites may sign a persona in WITHOUT a password (apps/academorix/journeys/src/__tests__/support/dev-session.ts).
 *
 * The fallback mints a session through the local-only `POST /dev/sign-in` (the server answers
 * `not_found` outside Encore's local cloud: services/platform/identity/accounts/src/modules/identity/actions/dev-sign-in.action.ts and its
 * test). The client refuses on its own as well, so a run pointed at staging or production never
 * even asks:
 *   - only an API origin on this machine (localhost, 127.0.0.1, [::1]; any port, nothing else);
 *   - only when no ACADEMORIX_DEMO_PASSWORD is set (a set password always means the real form).
 * Pure, no Playwright import: unit-tested by dev-session-guard.unit.mjs.
 */

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?\/?$/;

/** Whether `url` is an API origin on this machine. Paths, credentials and look-alikes are refused. */
export function isLocalApiUrl(url: string | undefined | null): boolean {
  return typeof url === "string" && LOCAL_ORIGIN.test(url.trim());
}

/** Whether the password-less dev sign-in may be used for `apiUrl` given the shell's password. */
export function devSessionAllowed(
  apiUrl: string | undefined | null,
  password: string | undefined | null,
): boolean {
  return !password && isLocalApiUrl(apiUrl);
}

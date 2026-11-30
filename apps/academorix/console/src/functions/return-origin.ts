/*
 * Where a flow that leaves the console comes back to (a payment page, a provider's consent
 * screen, an identity check). In a browser that is this page's own origin. In the desktop app
 * the flow opens in the system browser and the app's own address (`tauri://…`) means nothing
 * out there, so the flow returns to the WEB console, marked `from=desktop`: that page then
 * offers "Back to the Academorix app" (`components/dashboard/apps/open-in-app`).
 *
 * No imports on purpose: the rules are tested as they are (`scripts/__tests__/return-origin.test.mjs`).
 */

const WEB_CONSOLE: Readonly<Record<string, string>> = {
  production: "https://console.academorix.com",
  staging: "https://staging.console.academorix.com",
};

/** The web console's address for this build (`VITE_CONSOLE_URL` overrides it). */
export function webConsoleOrigin(
  env: string = (import.meta.env?.VITE_APP_ENV as string | undefined) ?? "development",
  override: string | undefined = import.meta.env?.VITE_CONSOLE_URL as string | undefined,
): string | null {
  const url = (override ?? "").trim().replace(/\/+$/, "") || WEB_CONSOLE[env];
  return url ?? null;
}

/**
 * The absolute address a flow should return to for console `path` (which may carry a query).
 * `desktop` and `origin` are parameters for the tests.
 */
export function flowReturnUrl(
  path: string,
  desktop: boolean = (globalThis as { __TAURI__?: unknown }).__TAURI__ !== undefined,
  origin: string = typeof window === "undefined" ? "" : window.location.origin,
  web: string | null = webConsoleOrigin(),
): string {
  if (!desktop || !web) return `${origin}${path}`;
  return `${web}${path}${path.includes("?") ? "&" : "?"}from=desktop`;
}

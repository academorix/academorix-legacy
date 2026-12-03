// Academorix file contract:
// Purpose: the venue wall window's fixed names (ACA-1236, V16): its own session partition, the page it shows, the console
//          pages it may rest on while the wall's account signs in, and the console hosts per channel.
// Boundary: data only; functions/venue-wall.function.ts and boot/guard-wall.function.ts decide with it.
// Runtime: Electron main process.
// Governing contract: README "The venue wall"; apps/academorix/docs/src/internal/runbooks/venue-wall.md.

/**
 * The wall's own persistent session: its cookies and storage are the wall account's (runbook: a limited account that
 * can only view facilities), never the desk's console session, and never the keychain token.
 */
export const WALL_PARTITION = "persist:venue-wall";

/** Venue's wall page on the console's web host (ADR 0079: the console Worker forwards `/venue/*` to Venue). */
export const WALL_PATH = "/venue/wall";

/** The query key that pins one venue (`/venue/wall?venue=<id>`, runbook). */
export const WALL_VENUE_KEY = "venue";

/** A venue id as the wall's address carries it: a short slug, the same rule as the console's product stubs. */
export const WALL_VENUE_ID = /^[\w-]{1,64}$/;

/**
 * The console pages the wall may rest on besides the wall itself: the sign-in and its steps, so the wall's account can
 * sign in once on the device. Any other page sends the wall back to its own page.
 */
export const WALL_SIGN_IN_PATHS: readonly string[] = [
  "/sign-in",
  "/signed-out",
  "/forgot-password",
  "/reset-password",
  "/auth/",
  "/sso",
];

/** The console's web host per channel when the build names none (`VITE_CONSOLE_APEX` wins when set). */
export const WALL_CONSOLE_HOSTS = {
  production: "console.academorix.com",
  other: "staging.console.academorix.com",
} as const;

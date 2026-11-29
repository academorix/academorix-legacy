// Academorix file contract:
// Purpose: where the console is served from inside the app (app://console) and which hosts and schemes are ours.
// Boundary: data only; functions/classify-link.function.ts and functions/check-sender.function.ts decide with it.
// Runtime: Electron main process.
// Governing contract: ADR 0251 (renderer on a privileged app:// scheme, file:// never loaded), ADR 0014 (host map).

/** The privileged scheme the console's files are served on (registered before the app is ready). */
export const APP_PROTOCOL = "app";
/** The only host of that scheme. */
export const APP_HOST = "console";
/** The renderer's origin: the only origin a bridge call is accepted from. */
export const APP_ORIGIN = `${APP_PROTOCOL}://${APP_HOST}`;

/** The production app's URL scheme (also the phone app's). */
export const PRODUCTION_SCHEME = "academorix";
/** The staging and verification apps' scheme, so two channels never take each other's links. */
export const STAGING_SCHEME = "academorix-staging";

/** The console hosts every build recognises; a build may add one (`VITE_CONSOLE_APEX`). */
export const CONSOLE_APEXES: readonly string[] = [
  "console.academorix.com",
  "staging.console.academorix.com",
];

/**
 * Single labels under `academorix.com` that are not the console and never a workspace (the same
 * list as links.rs `NOT_THE_CONSOLE`, kept in step with `RESERVED_WORKSPACE_SLUGS`).
 */
export const NOT_THE_CONSOLE: readonly string[] = [
  "www",
  "downloads",
  "download",
  "media",
  "docs",
  "help",
  "status",
  "api",
  "staging",
  "cdn",
  "mail",
  "blog",
  "legal",
  "support",
  "go",
  "ops",
  "files",
  "assets",
  "static",
  "email",
  "webhooks",
  "ws",
  "id",
  "sso",
  "oauth",
  "tenants",
  "sites",
  "sites-staging",
  "crm",
  "errors",
  "oversight",
  "oversight-demo",
];

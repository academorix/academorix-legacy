/**
 * Where the help centre lives. NEXT_PUBLIC_* values are inlined at build time
 * (tools/scripts/deploy-frontends.sh sets them per environment).
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://help.academorix.com").replace(
  /\/$/,
  "",
);

/** Only the production build may be indexed (= `isProduction` in lib/edge.mjs). */
export const INDEXABLE = ["production", "prod"].includes(
  (process.env.NEXT_PUBLIC_APP_ENV ?? "").trim().toLowerCase(),
);

export const LANDING_URL = "https://academorix.com";

/**
 * The console, where the Assistant lives ("Explain this page" opens it with `?assistant=open`, the
 * shell's own deep link). tools/scripts/deploy-frontends.sh sets it per environment.
 */
export const CONSOLE_URL = (
  process.env.NEXT_PUBLIC_CONSOLE_URL ?? "https://console.academorix.com"
).replace(/\/$/, "");

/**
 * The day of this build, `YYYY-MM-DD`. Every page is checked against the code as it is built
 * (frontmatter v2: its sources, module, permission and shots must exist; lib/frontmatter.ts), so a
 * page's "Checked against the product on" is the day the build that serves it ran.
 */
export const BUILD_DAY = new Date().toISOString().slice(0, 10);
export const STATUS_URL = "https://status.academorix.com";

export const absoluteUrl = (path: string) => `${SITE_URL}${path === "/" ? "" : path}`;

/**
 * Where the help centre lives. NEXT_PUBLIC_* values are inlined at build time
 * (packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh sets them per environment).
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://help.academorix.com").replace(
  /\/$/,
  "",
);

/** Only the production build may be indexed (= `isProduction` in src/functions/edge.function.mjs). */
export const INDEXABLE = ["production", "prod"].includes(
  (process.env.NEXT_PUBLIC_APP_ENV ?? "").trim().toLowerCase(),
);

export const LANDING_URL = "https://academorix.com";

/**
 * The console, where the Assistant lives (the header's "Ask the Assistant" opens it with
 * `?assistant=open`, the shell's own deep link). packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh sets it per
 * environment.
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

/**
 * Contact support (Help Centre style v2; lead's change 29 Nov): the support request page on Zoho
 * Desk. There is no live chat; the header link and the home's "Still need help?" key both go here.
 */
export const SUPPORT_URL = "https://support.figentra.com";

/**
 * "Ask the Assistant" in the header: the console Assistant's deep link, the help centre's only AI
 * entry point (CTO ruling 29 Nov, ACA-2680: no page asks the Assistant).
 */
export const ASSISTANT_URL = `${CONSOLE_URL}/?assistant=open`;

/** The footer's legal links: the landing's own pages (apps/academorix/landing `legal/[slug]`). */
export const PRIVACY_URL = `${LANDING_URL}/legal/privacy`;
export const TERMS_URL = `${LANDING_URL}/legal/terms`;

export const absoluteUrl = (path: string) => `${SITE_URL}${path === "/" ? "" : path}`;

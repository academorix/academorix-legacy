// Academorix file contract:
// Purpose: Site-wide constants of the help centre (name, base URL, product links).
// Boundary: the help centre's address and product links only; apps/web's resources test reads this file by path, so it stays at lib/site.ts.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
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
export const STATUS_URL = "https://status.academorix.com";

export const absoluteUrl = (path: string) => `${SITE_URL}${path === "/" ? "" : path}`;

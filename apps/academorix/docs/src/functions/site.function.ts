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
export const STATUS_URL = "https://status.academorix.com";

export const absoluteUrl = (path: string) => `${SITE_URL}${path === "/" ? "" : path}`;

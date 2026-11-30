import { APP_ENV } from "./config.function";

/*
 * The public site's origin (apps/academorix/landing), for links the app hands to other people — the same host
 * the invite emails use (`envConfig().siteUrl`), so `/join/*` opens the app through universal
 * links. Build-time `EXPO_PUBLIC_SITE_URL` wins; otherwise production is academorix.com, staging
 * staging.academorix.com, development the local Next server.
 */
const ORIGIN =
  process.env.EXPO_PUBLIC_SITE_URL ??
  (APP_ENV === "production"
    ? "https://academorix.com"
    : APP_ENV === "staging"
      ? "https://staging.academorix.com"
      : "http://localhost:3000");

export function siteUrl(path: string): string | null {
  try {
    return new URL(path, ORIGIN).toString();
  } catch {
    return null;
  }
}

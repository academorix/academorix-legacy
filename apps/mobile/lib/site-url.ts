import { APP_ENV } from "./config";

/*
 * The public site's origin (apps/web), for links the app hands to other people — the same host
 * the invite emails use (`envConfig().siteUrl`), so `/join/*` opens the app through universal
 * links. Build-time `EXPO_PUBLIC_SITE_URL` wins; otherwise production is academorix.com, staging
 * academorix.online, development the local Next server.
 */
const ORIGIN =
  process.env.EXPO_PUBLIC_SITE_URL ??
  (APP_ENV === "production"
    ? "https://academorix.com"
    : APP_ENV === "staging"
      ? "https://academorix.online"
      : "http://localhost:3000");

export function siteUrl(path: string): string | null {
  try {
    return new URL(path, ORIGIN).toString();
  } catch {
    return null;
  }
}

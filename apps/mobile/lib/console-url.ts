import { APP_ENV } from "./config";

/*
 * The web console's origin, for "Continue in the console" (spec 045 criterion 4.7). Build-time
 * `EXPO_PUBLIC_CONSOLE_URL` wins; otherwise production is app.academorix.com (ADR 0014), staging
 * staging.console.academorix.com (docs/staging.md), development the local Vite server.
 */
const ORIGIN =
  process.env.EXPO_PUBLIC_CONSOLE_URL ??
  (APP_ENV === "production"
    ? "https://app.academorix.com"
    : APP_ENV === "staging"
      ? "https://staging.console.academorix.com"
      : "http://localhost:3200");

export function consoleUrl(path: string): string | null {
  try {
    return new URL(path, ORIGIN).toString();
  } catch {
    return null;
  }
}

/*
 * Environment for the staging/prod smoke suite (apps/academorix/journeys/src/__tests__/smoke). Everything comes from the
 * shell; nothing is baked in. See apps/academorix/help/src/internal/standards/release-smoke-checklist.md.
 */

export const SMOKE_VARS = [
  "SMOKE_WEB_URL",
  "SMOKE_CONSOLE_URL",
  "SMOKE_API_URL",
  "SMOKE_USER_EMAIL",
  "SMOKE_USER_PASSWORD",
  "SMOKE_COACH_EMAIL",
  "SMOKE_COACH_PASSWORD",
] as const;

type SmokeVar = (typeof SMOKE_VARS)[number];

const trimSlash = (s: string): string => s.replace(/\/+$/, "");

/** Throws one clear message naming every missing variable (names only, never values). */
export function smokeEnv(): Record<SmokeVar, string> {
  const missing = SMOKE_VARS.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    throw new Error(
      `Smoke suite is not configured. Set these environment variables: ${missing.join(", ")}`,
    );
  }
  const env = Object.fromEntries(SMOKE_VARS.map((k) => [k, process.env[k] as string])) as Record<
    SmokeVar,
    string
  >;
  for (const k of ["SMOKE_WEB_URL", "SMOKE_CONSOLE_URL", "SMOKE_API_URL"] as const)
    env[k] = trimSlash(env[k]);
  return env;
}

/** Data-mutating flows run only when explicitly allowed (staging smoke tenant only). */
export const writesAllowed = (): boolean => process.env.SMOKE_ALLOW_WRITES === "1";

/** Optional: the academy name in the picker when the smoke account belongs to several. */
export const smokeAcademy = (): string => process.env.SMOKE_ACADEMY ?? "Smoke";

export const statePath = (who: "user" | "coach"): string =>
  new URL(`../../.cache/smoke/${who}.json`, import.meta.url).pathname;

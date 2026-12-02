/**
 * Which legal version the website serves: a server-side setting, never a CMS edit and never a
 * client choice (Legal Framework v2.2, 27 Nov 2026).
 *
 *   legal.version        `LEGAL_VERSION`         "1.0" (the default, on every environment: the
 *                                                v1.x line, served as v1.0.2) or "2.2"
 *   legal.effectiveDate  `LEGAL_EFFECTIVE_DATE`  ISO date (YYYY-MM-DD) v2.2 takes effect; unset
 *
 * The setting "1.0" serves legal text v1.0.2 (`apps/academorix/docs/src/internal/policies/legal/v1.0.2`): v1.0.1 with the Terms' trial clause
 * and "pilot agreement" naming (29 Nov 2026, ACA-2753); v1.0.1 is v1.0 with only the company's
 * registered name corrected (28 Nov 2026, ACA-2547). v1.0 (`apps/academorix/docs/src/internal/policies/legal/v1.0`) and v1.0.1 stay in the
 * repository as the archived texts production published, hash-proved (`packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs
 * --check`), and are not served. v1.0.2 stays served until the owner flips `legal.version` to "2.2";
 * nothing changes on any environment until then. v2.2's effective date is not set (the owner names
 * it later): while it is unset, every v2.2 document says "Not yet in effect" and shows no date.
 *
 * Both are read once, on the server, from the process environment: the pages are prerendered by
 * `next build`, so flipping the version means setting the variables for the build (and the
 * Worker's runtime) of that environment and deploying it (Turbo hashes both for the web build,
 * `apps/academorix/landing/turbo.jsonc`). An unknown value is ignored: the site then serves the default, so a typo
 * can never publish v2.2.
 */

/** The legal versions the site can serve. */
export const LEGAL_VERSIONS = ["1.0", "2.2"] as const;
export type LegalVersion = (typeof LEGAL_VERSIONS)[number];

/** The setting when it is unset or unknown, on every environment: "1.0", served as v1.0.2. */
export const DEFAULT_LEGAL_VERSION: LegalVersion = "1.0";

/** The environment variables that hold `legal.version` and `legal.effectiveDate`. */
export const LEGAL_VERSION_ENV = "LEGAL_VERSION";
export const LEGAL_EFFECTIVE_DATE_ENV = "LEGAL_EFFECTIVE_DATE";

export interface LegalSettings {
  /** `legal.version`: which legal text the site serves. */
  version: LegalVersion;
  /** `legal.effectiveDate`: the day v2.2 takes effect (ISO date), or `null` while it is unset. */
  effectiveDate: string | null;
}

/** The settings as they stand on a fresh environment: "1.0" (v1.0.2 served), no v2.2 effective date. */
export const DEFAULT_LEGAL_SETTINGS: LegalSettings = {
  version: DEFAULT_LEGAL_VERSION,
  effectiveDate: null,
};

/** Whether a value is a legal version the site can serve (a type guard: no cast). */
export const isLegalVersion = (v: string): v is LegalVersion =>
  LEGAL_VERSIONS.some((known) => known === v);

/** An ISO calendar date that exists (2027-02-30 does not), or `null`. */
export function isoDate(value: string | undefined): string | null {
  const v = value?.trim() ?? "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === v ? v : null;
}

/** The settings from an environment (`process.env`); anything unknown falls back to the default. */
export function readLegalSettings(
  env: Readonly<Record<string, string | undefined>>,
): LegalSettings {
  const version = env[LEGAL_VERSION_ENV]?.trim() ?? "";
  return {
    version: isLegalVersion(version) ? version : DEFAULT_LEGAL_VERSION,
    effectiveDate: isoDate(env[LEGAL_EFFECTIVE_DATE_ENV]),
  };
}

/** The settings this server runs with. */
export const LEGAL_SETTINGS: LegalSettings = readLegalSettings(
  typeof process === "undefined" ? {} : process.env,
);

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2027-01-15" → "15 January 2027", as the v1.0 version line writes its date. */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

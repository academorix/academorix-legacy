import { SITE_LOCALES, type SiteLocale } from "./site";
import { SITE_LOCALE_INFO } from "./site-locales";
import type { SiteDocumentV2 } from "./site-v2";

/*
 * The native reader's record per site language, and the Beta rule at publish (owner, 16 Nov 2026,
 * LANGUAGES-15-SITES.md: "Beta at launch with the academy's one confirmation").
 *
 * The twelve languages that join English, Arabic and Russian are Beta (`SITE_LOCALE_INFO[l].beta`)
 * until a native reader has read the platform's words in them. Ops records that read per language
 * (`site_language_reads` in marketing): the reader's name, the day they finished, and which operator
 * recorded it. A language with a record is no longer Beta anywhere (the editor stops asking the
 * academy to confirm it); a language without one is, and an academy that turns it on confirms once
 * (`SiteDocumentV2.betaConfirmed`, sent by the editor). Pure: the service and the screens share it.
 */

/** A native reader's read of one language, as the server holds it. */
export interface SiteLanguageRead {
  readerName: string;
  /** The day the reader finished (`YYYY-MM-DD`). */
  readOn: string;
  /** The operator who recorded it (their name). */
  recordedBy: string;
  /** When it was recorded (ISO 8601). */
  recordedAt: string;
}

/** One of the fifteen languages with its record, or `null` while no native reader has read it. */
export interface SiteLanguageReadRow {
  locale: SiteLocale;
  /** Beta by the domain's flag, before any record (a language that ships is never Beta). */
  beta: boolean;
  read: SiteLanguageRead | null;
}

export const SITE_READER_NAME_MIN = 2;
export const SITE_READER_NAME_MAX = 80;
/** The earliest day a read may carry (before the fifteen languages were planned). */
export const SITE_READ_ON_MIN = "2026-01-01";

/** Why a record is refused (a stable code each; the service turns each into its error code). */
export type SiteLanguageReadProblem =
  | "language_unknown"
  | "language_not_beta"
  | "reader_invalid"
  | "date_invalid"
  | "date_future";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written `YYYY-MM-DD` (no 31 February). */
export function isSiteReadDay(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = DAY.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/**
 * Whether a native reader's read may be recorded: a language of the fifteen that is Beta (a language
 * that ships has no record to keep), a reader's name of 2 to 80 characters without line breaks,
 * and a real day that is not in the future (`today` is the server's UTC day, `YYYY-MM-DD`).
 * Returns the first problem, or `null`.
 */
export function checkLanguageRead(
  input: { locale: unknown; readerName: unknown; readOn: unknown },
  today: string,
): SiteLanguageReadProblem | null {
  const { locale, readerName, readOn } = input;
  if (typeof locale !== "string" || !(SITE_LOCALES as readonly string[]).includes(locale))
    return "language_unknown";
  if (!SITE_LOCALE_INFO[locale as SiteLocale].beta) return "language_not_beta";
  if (
    typeof readerName !== "string" ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001F\u007F]/.test(readerName) ||
    readerName.trim().length < SITE_READER_NAME_MIN ||
    readerName.trim().length > SITE_READER_NAME_MAX
  )
    return "reader_invalid";
  if (!isSiteReadDay(readOn) || readOn < SITE_READ_ON_MIN) return "date_invalid";
  if (readOn > today) return "date_future";
  return null;
}

/**
 * The Beta languages a document turns on (its default and `locales`) that neither a native reader
 * has read (`read`) nor the academy has confirmed (`betaConfirmed`), in the owner's order. Publishing
 * such a document is refused: the editor sends the confirmation with the draft.
 */
export function siteBetaUnconfirmed(
  doc: Pick<SiteDocumentV2, "defaultLocale" | "locales" | "betaConfirmed">,
  read: Iterable<SiteLocale> = [],
): SiteLocale[] {
  const on = new Set<SiteLocale>([doc.defaultLocale, ...(doc.locales ?? [])]);
  const confirmed = new Set<SiteLocale>(doc.betaConfirmed ?? []);
  const readSet = new Set<SiteLocale>(read);
  return SITE_LOCALES.filter(
    (l) => on.has(l) && SITE_LOCALE_INFO[l].beta && !confirmed.has(l) && !readSet.has(l),
  );
}

/** The refusal's wording (plain words, the language's English name; one sentence). */
export function siteBetaProblem(locales: readonly SiteLocale[]): string {
  const names = locales.map((l) => SITE_LOCALE_INFO[l].name);
  const list =
    names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `betaConfirmed: ${list} ${names.length === 1 ? "is a Beta language" : "are Beta languages"} not yet read by a native reader; confirm ${names.length === 1 ? "it" : "them"} before publishing`;
}

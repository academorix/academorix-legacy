/**
 * When each data region that is not live yet opens (ACA-2318). One constant decides every date the
 * site shows: the UAE opens 15 days after the public launch, then each further region 15 days after
 * the one before it, in `ROLLOUT_ORDER`.
 *
 * The launch date is the owner's to confirm. Until then `PUBLIC_LAUNCH_DATE` stays null and every
 * date reads "date to be announced", never "Coming" and never a date nobody has confirmed. The
 * recommended launch is 1 Dec 2026 (the day legal v1.0 takes effect), which would give the UAE
 * 16 Dec 2026, Saudi Arabia 31 Dec 2026 and the EU 15 Jan 2027. Before a date is set, check it
 * against the DPA: a move needs at least 14 days' written notice to every academy (DPA §8), and a new
 * sub-processor 30 days (DPA §7).
 *
 * Content never types a date. It carries a token, filled by the content loader after translation
 * (like the price tokens, `lib/marketing/prices/tokens.ts`), so a dictionary entry keeps the same
 * token as its English key:
 *   `{{opens:uae}}`    a chip or a line of its own: "Opens 16 Dec 2026" / "Date to be announced"
 *                      (lower-cased when it is not the first word of its string);
 *   `{{opensOn:uae}}`  inside a sentence: "on 16 Dec 2026" / "on a date to be announced".
 *   `{{storedIn}}`     where a note's data is stored: the live region's provider and place from the
 *                      one region setting (`./storage.ts`, ACA-2327), "Google Cloud in Doha, Qatar".
 * Dates are day, short month and year in the UAE's time zone, with Latin digits. Tested directly
 * (`scripts/region-rollout.test.mjs`, `scripts/region-setting.test.mjs`).
 */
import { STORED_IN_TOKEN, storagePlace } from "./storage";

/** The public launch, `YYYY-MM-DD`; null until the owner confirms it (ACA-2318). */
export const PUBLIC_LAUNCH_DATE: string | null = null;

/** Days between the launch and the first region, and between one region and the next. */
export const ROLLOUT_GAP_DAYS = 15;

/** The regions that open after launch, in order (Bahrain is planned only and shown nowhere). */
export const ROLLOUT_ORDER = ["uae", "ksa", "eu"] as const;

export type RolloutRegion = (typeof ROLLOUT_ORDER)[number];

/** A region token: `{{opens:<region>}}`, `{{opensOn:<region>}}` or `{{storedIn}}`. */
export const ROLLOUT_TOKEN = /\{\{(?:(opens|opensOn):(uae|ksa|eu)|storedIn)\}\}/g;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day `region` opens (`YYYY-MM-DD`), or null while the launch date is not set. */
export function opensOn(
  region: RolloutRegion,
  launch: string | null = PUBLIC_LAUNCH_DATE,
): string | null {
  if (!launch) return null;
  const m = ISO_DATE.exec(launch);
  if (!m) throw new Error(`PUBLIC_LAUNCH_DATE must be YYYY-MM-DD, not "${launch}"`);
  const step = ROLLOUT_ORDER.indexOf(region) + 1;
  const day = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + step * ROLLOUT_GAP_DAYS),
  );
  return day.toISOString().slice(0, 10);
}

interface RolloutWords {
  /** Intl locale of the date (Latin digits). */
  intl: string;
  opens: string;
  opensTba: string;
  on: string;
  onTba: string;
}

/** The words around a date, per catalogue locale; every other language reads the English. */
const WORDS: Readonly<Record<string, RolloutWords>> = {
  en: {
    intl: "en-GB",
    opens: "Opens {date}",
    opensTba: "Date to be announced",
    on: "on {date}",
    onTba: "on a date to be announced",
  },
  ar: {
    intl: "ar-u-nu-latn",
    opens: "الافتتاح في {date}",
    opensTba: "يُعلَن الموعد لاحقًا",
    on: "في {date}",
    onTba: "في موعد يُعلَن لاحقًا",
  },
  ru: {
    intl: "ru-u-nu-latn",
    opens: "Открытие {date}",
    opensTba: "Дата будет объявлена",
    on: "{date}",
    onTba: "в день, который объявим позже",
  },
};

const wordsFor = (locale: string): RolloutWords => WORDS[locale] ?? WORDS.en!;

/** `iso` (`YYYY-MM-DD`) as "16 Dec 2026" in `locale`, in the UAE's time zone, with Latin digits. */
export function formatOpensDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(wordsFor(locale).intl, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Dubai",
  }).format(new Date(`${iso}T12:00:00Z`));
}

/** One token's words: the chip phrase (`opens`) or the in-sentence phrase (`opensOn`). */
export function rolloutWords(
  kind: "opens" | "opensOn",
  region: RolloutRegion,
  locale: string,
  launch: string | null = PUBLIC_LAUNCH_DATE,
): string {
  const w = wordsFor(locale);
  const day = opensOn(region, launch);
  if (!day) return kind === "opens" ? w.opensTba : w.onTba;
  return (kind === "opens" ? w.opens : w.on).replace("{date}", formatOpensDate(day, locale));
}

/** `text` with its rollout tokens filled. */
export function resolveRolloutText(
  text: string,
  locale: string,
  launch: string | null = PUBLIC_LAUNCH_DATE,
): string {
  if (!text.includes("{{")) return text;
  return text.replace(
    ROLLOUT_TOKEN,
    (raw: string, kind: "opens" | "opensOn" | undefined, region: RolloutRegion, at: number) => {
      if (raw === STORED_IN_TOKEN || !kind) return storagePlace(locale).place;
      const words = rolloutWords(kind, region, locale, launch);
      // a chip phrase inside a sentence starts lower case ("Saudi Arabia data region, opens …")
      return kind === "opens" && text.slice(0, at).trim() !== ""
        ? words.charAt(0).toLocaleLowerCase(locale) + words.slice(1)
        : words;
    },
  );
}

/** `value` with every string's rollout tokens filled; the same object back when nothing changed. */
export function resolveRollout<T>(
  value: T,
  locale: string,
  launch: string | null = PUBLIC_LAUNCH_DATE,
): T {
  if (typeof value === "string") return resolveRolloutText(value, locale, launch) as T;
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    value.forEach((v, i) => {
      const n = resolveRollout(v, locale, launch);
      if (n !== v) (out ??= [...value])[i] = n;
    });
    return (out ?? value) as T;
  }
  if (value && typeof value === "object") {
    let out: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const n = resolveRollout(v, locale, launch);
      if (n !== v) (out ??= { ...(value as Record<string, unknown>) })[k] = n;
    }
    return (out ?? value) as T;
  }
  return value;
}

/** The rollout tokens in `text` (the content tests count them beside the price tokens). */
export const rolloutTokensIn = (text: string): string[] => text.match(ROLLOUT_TOKEN) ?? [];

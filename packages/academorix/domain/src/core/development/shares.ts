/**
 * Share links — the rules both the `development` service and the fixture adapter apply when
 * they build a public snapshot of one achievement (player card, award, goal, match result).
 *
 * The snapshot is what a stranger sees on the landing's `/s/<token>` page, so it names a minor
 * by first name + last initial only (a shared player card by the first name alone,
 * `cardShareName`), never carries a location (branch, venue, group, school),
 * and carries the academy's name only on an adult's own share (an academy name can carry a
 * place). The consent rule itself is the player card's (`cardShareDecision`); this module
 * only covers naming, words, accent, lifetime and the URL.
 */
import { sport, type SportConfig, type SportKey } from "../sports/sports";
import type { SiteLocale } from "../site/site";
import { sportNameIn, type SportNameLocale } from "./sport-names";

/** The locales a share snapshot is written in (the sharer's app language). */
export type ShareLocaleKey = "en" | "ar" | "ru";

/** The public card's accent: volt, or the sport's programme tint. */
export type ShareAccentKey =
  | "volt"
  | "team"
  | "aquatic"
  | "individual"
  | "combat"
  | "community"
  | "youth"
  | "academic"
  | "elite";

export const DEFAULT_SHARE_TTL_DAYS = 30;
export const MAX_SHARE_TTL_DAYS = 90;

/** Where the landing lives when no origin is configured. */
export const DEFAULT_SHARE_ORIGIN = "https://academorix.com";

/**
 * The public name on a share: "Omar K." for a minor (first given name + last initial);
 * an adult's own share may carry the full name.
 */
export function publicShareName(firstName: string, lastName: string, minor: boolean): string {
  const first = firstName.trim().split(/\s+/)[0] ?? "";
  if (!minor) return `${firstName.trim()} ${lastName.trim()}`.trim();
  const initial = lastName.trim().charAt(0);
  return initial ? `${first} ${initial.toLocaleUpperCase()}.` : first;
}

/**
 * The public name on a shared player card (ACA-3607): the first given name alone ("Omar"), with no
 * last name or initial, whenever the name is shortened (`short`: a minor, or someone else's card).
 * An adult's own card may carry the full name. The phone's card share sheet promises "First name
 * only", so the link's snapshot (the `development` service), the caption and the picture all use
 * this one rule.
 *
 * @param firstName - the athlete's first name(s); only the first given name is kept.
 * @param lastName - the athlete's last name; used only for an adult's own share.
 * @param short - true unless an adult shares their own card.
 * @returns the name the shared card shows.
 */
export function cardShareName(firstName: string, lastName: string, short: boolean): string {
  if (!short) return publicShareName(firstName, lastName, false);
  return firstName.trim().split(/\s+/)[0] ?? "";
}

/**
 * The link's lifetime in days: 30 by default, 1–90. Returns an error message for anything
 * else (a caller maps it onto `invalid_argument`).
 */
export function shareTtlDays(ttlDays: number | null | undefined): number | string {
  if (ttlDays === undefined || ttlDays === null) return DEFAULT_SHARE_TTL_DAYS;
  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > MAX_SHARE_TTL_DAYS)
    return `A link lasts 1 to ${MAX_SHARE_TTL_DAYS} days`;
  return ttlDays;
}

/** The accent of a sport's public card, read from the registry (never from its name). */
export function shareAccentOf(sportKey: SportKey | null): ShareAccentKey {
  if (!sportKey) return "volt";
  const s: SportConfig = sport(sportKey);
  if (s.scoring === "BELT") return "combat";
  // The lane card is the pool's; athletics is timed too but is not aquatic.
  if (s.card.layout === "lane") return "aquatic";
  if (s.requiresOpponent && (s.teamSize ?? 0) > 1) return "team";
  if (s.requiresOpponent) return "individual";
  return "volt";
}

/** Sport display names in Arabic (English comes from the registry). */
const SPORT_NAME_AR: Readonly<Record<SportKey, string>> = {
  football: "كرة القدم",
  swimming: "السباحة",
  tennis: "التنس",
  basketball: "كرة السلة",
  karate: "الكاراتيه",
  volleyball: "الكرة الطائرة",
  handball: "كرة اليد",
  padel: "البادل",
  athletics: "ألعاب القوى",
  gymnastics: "الجمباز",
  generic: "الرياضة",
};

/** Sport display names in Russian. */
const SPORT_NAME_RU: Readonly<Record<SportKey, string>> = {
  football: "Футбол",
  swimming: "Плавание",
  tennis: "Теннис",
  basketball: "Баскетбол",
  karate: "Карате",
  volleyball: "Волейбол",
  handball: "Гандбол",
  padel: "Падел",
  athletics: "Лёгкая атлетика",
  gymnastics: "Гимнастика",
  generic: "Спорт",
};

/**
 * A sport's name in any of the fifteen site languages (an academy site) or in a share snapshot's
 * three: English comes from the registry, Arabic and Russian from the tables above, the other
 * twelve from `sport-names.ts`.
 */
export function shareSportName(sportKey: SportKey, locale: SiteLocale | ShareLocaleKey): string {
  const key = sport(sportKey).key;
  return locale === "en"
    ? sport(sportKey).name
    : locale === "ar"
      ? SPORT_NAME_AR[key]
      : locale === "ru"
        ? SPORT_NAME_RU[key]
        : sportNameIn(key, locale as SportNameLocale);
}

/** The fixed words of a snapshot, per locale. */
export interface ShareWords {
  playerCard: string;
  overall: (n: number) => string;
  goalAchieved: string;
  madeWith: string;
}

const WORDS: Readonly<Record<ShareLocaleKey, ShareWords>> = {
  en: {
    playerCard: "Player card",
    overall: (n) => `Overall ${n}`,
    goalAchieved: "Goal achieved",
    madeWith: "Made with Academorix",
  },
  ar: {
    playerCard: "بطاقة اللاعب",
    overall: (n) => `التقييم العام ${n}`,
    goalAchieved: "تم تحقيق الهدف",
    madeWith: "صُنع مع أكاديموريكس",
  },
  ru: {
    playerCard: "Карточка игрока",
    overall: (n) => `Общий рейтинг ${n}`,
    goalAchieved: "Цель достигнута",
    madeWith: "Создано с Academorix",
  },
};

export const shareWords = (locale: ShareLocaleKey): ShareWords => WORDS[locale];

/** `<origin>/s/<token>`, or `<origin>/ar/s/<token>` for an Arabic snapshot. */
export function shareUrl(origin: string, token: string, locale: ShareLocaleKey): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}${locale === "ar" ? "/ar" : locale === "ru" ? "/ru" : ""}/s/${encodeURIComponent(token)}`;
}

/** The text the share sheet pre-fills: headline, detail, "Made with Academorix", the link. */
export function shareText(
  s: { headline: string; detail: string | null; displayName: string | null },
  locale: ShareLocaleKey,
): string {
  const who = s.displayName ? `${s.displayName} · ${s.headline}` : s.headline;
  return [who, s.detail, shareWords(locale).madeWith].filter(Boolean).join("\n");
}

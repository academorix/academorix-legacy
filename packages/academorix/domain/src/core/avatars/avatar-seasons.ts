/**
 * When a character avatar wears a seasonal theme or an earned badge (`apps/academorix/help/src/internal/standards/ui.md`,
 * "Avatars"). Data and pure rules: the date is injected, nothing here reads a clock. The art
 * lives in `@academorix/brand/avatars` under the same ids (tested).
 *
 * Seasonal themes
 *  - Each theme has a date window. Fixed ones are month-and-day ranges; Ramadan and Eid come
 *    from `HIJRI_DATES`, a table of expected Gregorian dates (they follow the moon: review the
 *    table once a year, a day either way is normal); the anniversary and the season kick-off
 *    come from the academy's own dates.
 *  - The academy decides (Settings Service, `avatars.seasonal.*`): themes on or off, and which.
 *    Default: New Year, the national day of its country and the season kick-off. Religious
 *    themes, Halloween and the winter holidays are off until the academy turns them on.
 *  - A person can switch themes off for themself (the `season-off` extra of their avatar).
 *
 * Badges
 *  - `birthday` and `new-joiner` are worked out here from dates the caller may already see.
 *  - `captain`, `player-of-the-week`, `perfect-attendance` and `champion` are drawn but not
 *    awarded yet: they need the awards system (`services/academorix/coaching/player-development`, awards and
 *    recognitions), which would hand a badge id to the read models. Until then nothing sets them.
 */

/** A calendar day, `YYYY-MM-DD`, in the academy's own time zone. */
type Day = string;

export const AVATAR_SEASONS = [
  "new-year",
  "anniversary",
  "uae-national-day",
  "saudi-national-day",
  "ramadan",
  "eid",
  "season-kickoff",
  "halloween",
  "winter-holidays",
] as const;
export type AvatarSeason = (typeof AVATAR_SEASONS)[number];

/**
 * What an academy switches on or off. `national-day` is one choice: it shows the national day
 * of the academy's country (UAE or Saudi Arabia today) and nothing elsewhere.
 */
export const AVATAR_SEASON_OPTIONS = [
  "new-year",
  "national-day",
  "season-kickoff",
  "anniversary",
  "ramadan",
  "eid",
  "halloween",
  "winter-holidays",
] as const;
export type AvatarSeasonOption = (typeof AVATAR_SEASON_OPTIONS)[number];

/** On for a new academy. Everything else is opt-in. */
export const AVATAR_SEASON_DEFAULTS: readonly AvatarSeasonOption[] = [
  "new-year",
  "national-day",
  "season-kickoff",
];

/** Settings Service keys (`services/academorix/academy/people/src/modules/athletes/functions/settings-definitions.function.ts`). */
export const AVATAR_SEASON_SETTINGS = {
  enabled: "avatars.seasonal.enabled",
  themes: "avatars.seasonal.themes",
  anniversary: "avatars.seasonal.anniversary",
} as const;

/**
 * Expected Gregorian dates of the Hijri calendar's fixed points, by Gregorian year: the first
 * day of Ramadan, Eid al-Fitr and Eid al-Adha. Astronomical estimates: the day is confirmed by
 * moon sighting and can move by one. Add a year before it starts; a missing year shows nothing.
 */
export const HIJRI_DATES: Readonly<
  Record<number, { ramadan: Day; eidAlFitr: Day; eidAlAdha: Day }>
> = {
  2026: { ramadan: "2026-02-18", eidAlFitr: "2026-03-20", eidAlAdha: "2026-05-27" },
  2027: { ramadan: "2027-02-08", eidAlFitr: "2027-03-10", eidAlAdha: "2027-05-17" },
  2028: { ramadan: "2028-01-28", eidAlFitr: "2028-02-27", eidAlAdha: "2028-05-05" },
  2029: { ramadan: "2029-01-16", eidAlFitr: "2029-02-14", eidAlAdha: "2029-04-24" },
  2030: { ramadan: "2030-01-06", eidAlFitr: "2030-02-05", eidAlAdha: "2030-04-13" },
};

/** Days an Eid theme shows, starting on the day itself. */
const EID_DAYS = 4;
/** Days the kick-off theme shows from the season's first day. */
const KICKOFF_DAYS = 14;
/** Days the anniversary theme shows from the founding day. */
const ANNIVERSARY_DAYS = 3;

/** Month-and-day windows, inclusive. A window may wrap the year end. */
const FIXED: Readonly<Record<string, readonly [from: string, to: string]>> = {
  "new-year": ["12-29", "01-02"],
  "uae-national-day": ["12-01", "12-03"],
  "saudi-national-day": ["09-22", "09-24"],
  halloween: ["10-29", "10-31"],
  "winter-holidays": ["12-20", "12-26"],
};

/** Which national day a country has a theme for (ISO 3166-1 alpha-2). */
const NATIONAL_DAY: Readonly<Record<string, AvatarSeason>> = {
  AE: "uae-national-day",
  SA: "saudi-national-day",
};

const isDay = (v: unknown): v is Day => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isMonthDay = (v: unknown): v is string =>
  typeof v === "string" && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);

function addDays(day: Day, n: number): Day {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function inFixed(today: Day, [from, to]: readonly [string, string]): boolean {
  const md = today.slice(5);
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/** True from `start` for `days` days. Plain string compare: both are `YYYY-MM-DD`. */
const within = (today: Day, start: Day, days: number): boolean =>
  today >= start && today < addDays(start, days);

/** The academy's seasonal settings, as the Settings Service resolves them. */
export interface AvatarSeasonSetting {
  enabled: boolean;
  themes: readonly string[];
  /** The founding day as `MM-DD`; empty or absent = no anniversary theme. */
  anniversary?: string | null;
}

export const AVATAR_SEASON_SETTING_DEFAULT: AvatarSeasonSetting = {
  enabled: true,
  themes: AVATAR_SEASON_DEFAULTS,
  anniversary: "",
};

/** Reads the three setting values without trusting their shape. */
export function avatarSeasonSetting(values: {
  enabled?: unknown;
  themes?: unknown;
  anniversary?: unknown;
}): AvatarSeasonSetting {
  return {
    enabled: typeof values.enabled === "boolean" ? values.enabled : true,
    themes: Array.isArray(values.themes)
      ? values.themes.filter((t): t is string => typeof t === "string")
      : AVATAR_SEASON_DEFAULTS,
    anniversary: isMonthDay(values.anniversary) ? values.anniversary : "",
  };
}

/** A setting rule: the founding day is empty or `MM-DD`. Returns an error message or null. */
export function checkAvatarAnniversary(value: unknown): string | null {
  return value === "" || isMonthDay(value) ? null : "Use month and day, like 09-15";
}

/** A setting rule: every theme is one of the options. Returns an error message or null. */
export function checkAvatarSeasonThemes(value: unknown): string | null {
  return Array.isArray(value) &&
    value.every((t) => (AVATAR_SEASON_OPTIONS as readonly string[]).includes(t as string))
    ? null
    : "Choose from the listed themes";
}

/**
 * The academy's country for the national-day theme: the first country of its regions, else
 * the one its reporting currency belongs to (AED, SAR). Anything else has no national-day theme.
 */
export function avatarSeasonCountry(input: {
  countries?: readonly string[] | null;
  currency?: string | null;
}): string | null {
  const first = input.countries?.find((c) => typeof c === "string" && c.length === 2);
  if (first) return first.toUpperCase();
  if (input.currency === "AED") return "AE";
  if (input.currency === "SAR") return "SA";
  return null;
}

export interface AvatarSeasonInput {
  /** Today in the academy's time zone. */
  today: Day;
  setting: AvatarSeasonSetting;
  /** ISO 3166-1 alpha-2 (`avatarSeasonCountry`). */
  country?: string | null;
  /** The first day of the academy's active season. */
  seasonStartsOn?: Day | null;
}

/**
 * The theme an academy's avatars wear today, or null. When two windows overlap the first of
 * this order wins: Eid, Ramadan, national day, anniversary, New Year, season kick-off,
 * Halloween, winter holidays. A person's own switch (`DefaultAvatar.seasonOff`) is applied by
 * the avatar component, not here.
 */
export function activeAvatarSeason(input: AvatarSeasonInput): AvatarSeason | null {
  const { today, setting } = input;
  if (!setting.enabled || !isDay(today)) return null;
  const on = (option: AvatarSeasonOption) => setting.themes.includes(option);
  const year = Number(today.slice(0, 4));

  if (on("eid") || on("ramadan")) {
    // An Eid that starts late in December runs into January: look at last year's row too.
    for (const y of [year, year - 1]) {
      const h = HIJRI_DATES[y];
      if (!h) continue;
      if (
        on("eid") &&
        (within(today, h.eidAlFitr, EID_DAYS) || within(today, h.eidAlAdha, EID_DAYS))
      )
        return "eid";
      if (on("ramadan") && today >= h.ramadan && today < h.eidAlFitr) return "ramadan";
    }
  }
  const national = input.country ? NATIONAL_DAY[input.country.toUpperCase()] : undefined;
  if (on("national-day") && national && inFixed(today, FIXED[national]!)) return national;
  if (on("anniversary") && isMonthDay(setting.anniversary)) {
    for (const y of [year, year - 1])
      if (within(today, `${y}-${setting.anniversary}`, ANNIVERSARY_DAYS)) return "anniversary";
  }
  if (on("new-year") && inFixed(today, FIXED["new-year"]!)) return "new-year";
  if (on("season-kickoff") && isDay(input.seasonStartsOn)) {
    if (within(today, input.seasonStartsOn, KICKOFF_DAYS)) return "season-kickoff";
  }
  if (on("halloween") && inFixed(today, FIXED.halloween!)) return "halloween";
  if (on("winter-holidays") && inFixed(today, FIXED["winter-holidays"]!)) return "winter-holidays";
  return null;
}

// ── Badges ───────────────────────────────────────────────────────────────────────────────────

export const AVATAR_BADGES = [
  "captain",
  "player-of-the-week",
  "perfect-attendance",
  "new-joiner",
  "birthday",
  "champion",
] as const;
export type AvatarBadge = (typeof AVATAR_BADGES)[number];

/** The badges something awards today. The rest wait for the awards system (see the header). */
export const AVATAR_BADGES_WIRED: readonly AvatarBadge[] = ["birthday", "new-joiner"];

/** Days a new athlete wears the "new joiner" badge, counting the day they joined. */
export const NEW_JOINER_DAYS = 14;

export interface AvatarBadgeInput {
  today: Day;
  /**
   * The person's date of birth, only where the viewer may already see it: the caller passes
   * what its read model gave it and nothing more. A 29 February birthday shows on 28 February
   * in other years.
   */
  dateOfBirth?: Day | null;
  /** The day the athlete joined the academy. */
  joinedOn?: Day | null;
}

/** The badge a person has earned today, or null. A birthday wins over "new joiner". */
export function earnedAvatarBadge(input: AvatarBadgeInput): AvatarBadge | null {
  const { today } = input;
  if (!isDay(today)) return null;
  if (isDay(input.dateOfBirth) && input.dateOfBirth < today) {
    const born = input.dateOfBirth.slice(5);
    const md = today.slice(5);
    const year = Number(today.slice(0, 4));
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    if (md === born || (born === "02-29" && !leap && md === "02-28")) return "birthday";
  }
  if (isDay(input.joinedOn) && within(today, input.joinedOn, NEW_JOINER_DAYS)) return "new-joiner";
  return null;
}

/** Today as `YYYY-MM-DD` in a time zone, from an injected instant. */
export function avatarToday(now: Date, timeZone?: string | null): Day {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone ?? "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

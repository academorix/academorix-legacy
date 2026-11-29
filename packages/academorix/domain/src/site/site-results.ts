// ─────────────────────── academy website: fixtures and results (decision 06-E) ───────────────────────
//
// The `results` section and the results widget (canvas SiteResults, EditorResults, EmbedCatalogue):
// fixtures and results for the teams the academy chose, one by one. The team's public label (the
// academy's words, per language), the opponent exactly as the academy typed it, the date, the
// score and nothing else: never a player, a scorer, a lineup, a note or an injury flag.
//
// Scores can be hidden per team (the team's own website switch, stored by competition), and are
// always hidden for teams under 9 (`SITE_RESULTS_SCORE_AGE`): the score, the outcome and the
// season's won / drew / lost never leave the API for them, only "Played".
//
// The section stores its choices like every live section (`SiteChoice`, `tea_…`); the live
// payload is `SiteLiveData.results` (one entry per results section a visitor can see).

import { SITE_LOCALES, type SiteLocale, type SiteText } from "./site";
import type { SiteChoice, SiteSpacing } from "./site-v2";

/** What a results section lists: played matches, both, or only the next fixtures. */
export type SiteResultsShow = "played" | "both" | "next";
export const SITE_RESULTS_SHOWS = [
  "played",
  "both",
  "next",
] as const satisfies readonly SiteResultsShow[];

/** "Matches from the last …" (weeks): the choices the editor offers. */
export const SITE_RESULTS_WEEKS = [1, 2, 4, 8, 12] as const;

export const SITE_RESULTS_DEFAULTS = { show: "both", weeks: 4 } as const satisfies {
  show: SiteResultsShow;
  weeks: number;
};

/** Scores never show for a team under this age (an under-9 team or younger). */
export const SITE_RESULTS_SCORE_AGE = 9;

export const SITE_RESULTS_LIMITS = {
  /** Teams one section may choose. */
  teams: 12,
  /** Played matches the page lists without a team chosen ("The last five matches"). */
  recent: 5,
  /** Rows a section that is not the page's first shows, and the widget. */
  compact: 5,
  /** Played matches per team in the payload (the season so far), newest first. */
  perTeam: 40,
  /** How far ahead the next fixtures are read (days). */
  aheadDays: 56,
} as const;

/**
 * What the age rule makes of a team's age group: `under9` (scores never show), `ok` (a readable
 * group of 10 or more, or a plain adult word) or `unknown` (nothing readable: null, empty, free
 * text with no number). Unknown fails closed: scores stay hidden unless the academy switched
 * them on by hand (`scoresHiddenByAge`).
 */
export type ScoreAgeRule = "under9" | "ok" | "unknown";

const DIGIT_OFFSETS: readonly [number, number][] = [
  [0x0660, 0x30], // Arabic-Indic
  [0x06f0, 0x30], // Persian
];

/** Latin digits, lower case, one space for every dash / slash / dot (so `U-8`, `Under-8s`, `U.8`). */
function normaliseAgeGroup(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[٠-٩۰-۹]/g, (ch) => {
      const c = ch.charCodeAt(0);
      const [from, to] = DIGIT_OFFSETS.find(([f]) => c >= f && c < f + 10)!;
      return String.fromCharCode(c - from + to);
    })
    .toLowerCase()
    .replace(/[‐-―−\-_./]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Words that mean small children whatever the number (a "Minis" group has no `U8` in it). */
const YOUNG_WORDS = /(?<![a-z])(?:mini\w*|micro|tiny|little|tots?|kinder\w*)(?![a-z])/;
/** Plain adult groups: readable, so the age rule leaves them alone. */
const ADULT_WORDS =
  /(?<![a-z])(?:open|adults?|seniors?|men|mens|women|womens|ladies|veterans?|masters?)(?![a-z])/;
const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
/** A number next to an under / U marker: `u8`, `u 8`, `under 8s`, `8u`, `8 and under`, `تحت 8`. */
const MARKED_NUMBER: readonly RegExp[] = [
  /(?<![a-z])u\s*(\d{1,2})(?!\d)/g,
  /(?<![a-z])(?:under|تحت)\s*(\d{1,2})(?!\d)/g,
  /(?<!\d)(\d{1,2})\s*(?:(?:and|or|&)\s*)?(?:u|under)(?![a-z])/g,
];
const MARKED_WORD = new RegExp(
  `(?<![a-z])under\\s*(${Object.keys(NUMBER_WORDS).join("|")})(?:s|'s)?(?![a-z])`,
  "g",
);

/**
 * Reads a team's age group for the scores rule, one place for every spelling: `U8`, `U-8`, `U 8`,
 * `u8`, `Under 8`, `Under-8s`, `8U`, `8 & under`, `8 and under`, Arabic-Indic and Persian digits,
 * and words such as Mini, Micro, Tots, Kinder. Any marked number of 9 or less (several markers:
 * any one of them) is `under9`; `Open` / `Adults` and the like are `ok`; a bare number or free
 * text with no marker is `unknown`. Pure.
 */
export function underNineAgeGroup(ageGroup: string | null | undefined): ScoreAgeRule {
  if (typeof ageGroup !== "string") return "unknown";
  const s = normaliseAgeGroup(ageGroup);
  if (!s) return "unknown";
  if (YOUNG_WORDS.test(s)) return "under9";
  const ages: number[] = [];
  for (const re of MARKED_NUMBER) for (const m of s.matchAll(re)) ages.push(Number(m[1]));
  for (const m of s.matchAll(MARKED_WORD)) ages.push(NUMBER_WORDS[m[1]!]!);
  if (ages.some((n) => n <= SITE_RESULTS_SCORE_AGE)) return "under9";
  if (ages.length || ADULT_WORDS.test(s)) return "ok";
  return "unknown";
}

/** True when a team's age group (`U8`, `Under 8s`, `Minis`) is under 9: scores always hidden. */
export function underScoreAge(ageGroup: string | null | undefined): boolean {
  return underNineAgeGroup(ageGroup) === "under9";
}

/**
 * The age rule alone: an under-9 group always hides scores; an unreadable one hides them unless
 * the academy switched them on by hand (`shownByHand`: a stored "show scores" choice).
 */
export function scoresHiddenByAge(
  ageGroup: string | null | undefined,
  shownByHand: boolean,
): boolean {
  const rule = underNineAgeGroup(ageGroup);
  return rule === "under9" || (rule === "unknown" && !shownByHand);
}

/** Scores hidden: the team's own switch, or the age rule (see `scoresHiddenByAge`). */
export const siteScoresHidden = (t: {
  hideScores: boolean;
  ageGroup: string | null | undefined;
  /** The academy chose "show scores" for this team by hand (stored, not the default). */
  shownByHand?: boolean;
}) => t.hideScores || scoresHiddenByAge(t.ageGroup, t.shownByHand ?? false);

// --- the section ------------------------------------------------------------------------------

interface ResultsBase {
  /** Stable within the document: `[a-z0-9_-]`, 2–24 characters. */
  id: string;
  hidden?: boolean;
  spacing?: SiteSpacing;
  anchor?: string | null;
}

/** Fixtures and results as the public sees the section (the academy's choice of teams removed). */
export interface PublicResultsSection extends ResultsBase {
  kind: "results";
  title?: SiteText;
  intro?: SiteText;
  /** Absent: "both". */
  show?: SiteResultsShow;
  /** Played matches from the last N weeks (one of `SITE_RESULTS_WEEKS`; absent: 4). */
  weeks?: number;
}

/**
 * Results (new kind `results`, live): each choice is a team (`tea_…`) with the label the public
 * sees. A team appears only while its own "Show this team's results on the website" switch is on
 * (competition decides at `/sites/data`, never the document).
 */
export interface SiteResultsSection extends PublicResultsSection {
  items: SiteChoice[];
}

export const SITE_RESULTS_PUBLIC_KEYS = ["title", "intro", "show", "weeks"] as const;

const TEAM = /^tea_[A-Za-z0-9]{6,40}$/;
const LOCALES: readonly SiteLocale[] = SITE_LOCALES;
const TITLE_MAX = 120;

/**
 * Problems with a results section (the save check, and with `complete` the publish check: a
 * team chosen, each with its label in the default language). `where` prefixes every message.
 */
export function siteResultsProblems(
  s: SiteResultsSection,
  where: string,
  opts: { complete: boolean; defaultLocale: SiteLocale },
): string[] {
  const out: string[] = [];
  const text = (at: string, t: SiteText | undefined, max: number, required: boolean) => {
    if (t === undefined || t === null) {
      if (required && opts.complete) out.push(`${at}: write it`);
      return;
    }
    if (typeof t !== "object" || Array.isArray(t)) {
      out.push(`${at}: must be text per language`);
      return;
    }
    for (const [lang, v] of Object.entries(t)) {
      if (!(LOCALES as readonly string[]).includes(lang))
        out.push(`${at}: language ${lang} is not available`);
      else if (typeof v !== "string") out.push(`${at}: ${lang} must be text`);
      else if (v.length > max) out.push(`${at}: longer than ${max} characters`);
    }
    if (required && opts.complete && !t[opts.defaultLocale]?.trim())
      out.push(`${at}: write it in ${opts.defaultLocale}`);
  };
  text(`${where}.title`, s.title, TITLE_MAX, false);
  text(`${where}.intro`, s.intro, TITLE_MAX * 2, false);
  if (s.show !== undefined && s.show !== null && !SITE_RESULTS_SHOWS.includes(s.show))
    out.push(`${where}.show: choose one of ${SITE_RESULTS_SHOWS.join(", ")}`);
  if (
    s.weeks !== undefined &&
    s.weeks !== null &&
    !(SITE_RESULTS_WEEKS as readonly number[]).includes(s.weeks)
  )
    out.push(`${where}.weeks: choose one of ${SITE_RESULTS_WEEKS.join(", ")}`);
  const items = s.items;
  if (!Array.isArray(items)) {
    out.push(`${where}.items: must be a list`);
    return out;
  }
  if (items.length > SITE_RESULTS_LIMITS.teams)
    out.push(`${where}.items: at most ${SITE_RESULTS_LIMITS.teams}`);
  if (opts.complete && items.length === 0) out.push(`${where}.items: add an item`);
  const seen = new Set<string>();
  for (const [k, c] of items.slice(0, SITE_RESULTS_LIMITS.teams).entries()) {
    const at = `${where}.items[${k}]`;
    if (!c || typeof c !== "object") {
      out.push(`${at}: not a choice`);
      continue;
    }
    if (typeof c.ref !== "string" || !TEAM.test(c.ref)) out.push(`${at}: not a record`);
    else if (seen.has(c.ref)) out.push(`${at}: chosen twice`);
    else seen.add(c.ref);
    text(`${at}.label`, c.label, TITLE_MAX, true);
    for (const f of ["description", "place", "address"] as const)
      if (c[f] !== undefined) out.push(`${at}.${f}: not part of a results choice`);
  }
  return out;
}

// --- the live payload (GET /sites/data, `results`) -----------------------------------------------

/** Spelled out: Encore's schema parser reads wire types. */
export type SiteMatchState = "next" | "played" | "postponed";
export type SiteMatchOutcome = "won" | "drew" | "lost";
export type SiteResultsFormat = "league" | "cup" | "gala" | "tournament";
export const isSiteResultsFormat = (v: unknown): v is SiteResultsFormat =>
  v === "league" || v === "cup" || v === "gala" || v === "tournament";

/** A score from our side: `us` is the academy's team. Never present while scores are hidden. */
export interface SiteMatchScore {
  us: number;
  them: number;
}

/**
 * One fixture of a chosen team. `team` is that team's `key` in the same entry; `opponent` is the
 * other side exactly as the academy typed it (null at a gala or tournament with no one opponent);
 * `competition` is the competition's name as the academy typed it; `round` is a league round's
 * number. Times are the venue's wall clock (`YYYY-MM-DDTHH:mm`, `SiteLiveData.timeZone`).
 */
export interface SiteLiveMatch {
  key: string;
  team: string;
  startsAt: string;
  home: boolean;
  opponent: string | null;
  competition: string | null;
  round: number | null;
  /** The venue as the academy typed it (for "Home at …" and the directions link), or null. */
  venue: string | null;
  state: SiteMatchState;
  score: SiteMatchScore | null;
  outcome: SiteMatchOutcome | null;
}

/**
 * A team's latest played match, as a programme card carries it (`SiteLiveItem.latest`): the outcome
 * and the score from our side, the day (`YYYY-MM-DD`, the venue's wall clock) and the opponent as
 * the academy typed it. Present only while the team's scores show (never under 9).
 */
export interface SiteLiveLatest {
  outcome: SiteMatchOutcome;
  us: number;
  them: number;
  on: string;
  opponent: string | null;
}

/** A chosen team's season so far. Won / drew / lost are null while its scores are hidden. */
export interface SiteResultsRecord {
  played: number;
  won: number | null;
  drew: number | null;
  lost: number | null;
}

export interface SiteLiveResultsTeam {
  key: string;
  /** The academy's public label for the team (its words from the published document). */
  label: SiteText;
  /** The team's sport (registry key), or null. */
  sport: string | null;
  scoresHidden: boolean;
  /** An under-9 team (scores always hidden; the site says why). */
  underNine: boolean;
  /** The name of the competition the team plays in now, as the academy typed it, or null. */
  competition: string | null;
  /** That competition's format (league, cup, gala, tournament): "Played 4 festivals". */
  format: SiteResultsFormat | null;
  record: SiteResultsRecord;
}

export interface SiteLiveResults {
  /** The section's id in the published document. */
  sectionId: string;
  teams: SiteLiveResultsTeam[];
  /** The season so far (played, postponed) and the fixtures still to come, in date order. */
  matches: SiteLiveMatch[];
}

// --- shared rules (API, site, widget, editor preview) -------------------------------------------------

/** The outcome of a score from our side. */
export const siteOutcomeOf = (s: SiteMatchScore): SiteMatchOutcome =>
  s.us > s.them ? "won" : s.us < s.them ? "lost" : "drew";

/** A season's record from its played matches (won / drew / lost null while scores are hidden). */
export function siteRecordOf(
  matches: readonly Pick<SiteLiveMatch, "state" | "outcome">[],
  hidden: boolean,
): SiteResultsRecord {
  const played = matches.filter((m) => m.state === "played");
  const n = (o: SiteMatchOutcome) => (hidden ? null : played.filter((m) => m.outcome === o).length);
  return { played: played.length, won: n("won"), drew: n("drew"), lost: n("lost") };
}

/** The first day of the sports season a wall date falls in (seasons start on 1 August). */
export function siteSeasonStart(wallDate: string): string {
  const [y, m] = [Number(wallDate.slice(0, 4)), Number(wallDate.slice(5, 7))];
  return `${m >= 8 ? y : y - 1}-08-01`;
}

/** The season's name, `2026/27`, for a wall date. */
export function siteSeasonName(wallDate: string): string {
  const start = Number(siteSeasonStart(wallDate).slice(0, 4));
  return `${start}/${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * What a results list shows (pure). `played` newest first within the last `weeks` weeks (or the
 * season so far when one team is chosen), `next` one per team (its next fixture), soonest first.
 */
export function resultsLists(
  data: Pick<SiteLiveResults, "matches">,
  opts: { today: string; weeks: number; team: string | null; show: SiteResultsShow },
): { played: SiteLiveMatch[]; next: SiteLiveMatch[] } {
  const mine = data.matches.filter((m) => !opts.team || m.team === opts.team);
  const from = new Date(Date.parse(`${opts.today}T00:00:00Z`) - opts.weeks * 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const played =
    opts.show === "next"
      ? []
      : mine
          .filter((m) => m.state === "played" && (opts.team || m.startsAt.slice(0, 10) >= from))
          .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const seen = new Set<string>();
  // A postponed fixture stays with the coming ones (marked), outside the one-per-team rule.
  const next =
    opts.show === "played"
      ? []
      : mine
          .filter((m) => m.state !== "played")
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .filter(
            (m) =>
              opts.team || m.state === "postponed" || (!seen.has(m.team) && !!seen.add(m.team)),
          );
  return { played, next };
}

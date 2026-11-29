/**
 * The season plan (StudioSeason, StudioSeasonEdit; rows 32-34): a team's season as Monday-first
 * weeks, named phases over runs of weeks (a week sits in one phase), and a theme and a note per
 * week. Sessions and matches come from Schedule; session plans stay Studio's own rows. Pure: no
 * network, no clock.
 *
 * Weeks are keyed by their Monday (`YYYY-MM-DD`), never by an index, so a season whose dates
 * move keeps every theme on its own week.
 */
import { z } from "zod";

export const SEASON_PHASE_NAME_MAX = 40;
export const SEASON_WEEK_THEME_MAX = 60;
export const SEASON_WEEK_NOTE_MAX = 120;
export const SEASON_MAX_PHASES = 12;
/** Weeks one copy reaches at most (StudioSeason "Copy week to"). */
export const SEASON_MAX_COPY_TARGETS = 8;

const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const dayMs = (d: string): number => Date.parse(`${d}T00:00:00Z`);
const fmt = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** A real calendar day written `YYYY-MM-DD`. */
export const isSeasonDay = (v: unknown): v is string =>
  typeof v === "string" && DATE.test(v) && fmt(dayMs(v)) === v;

const Day = z.string().refine(isSeasonDay, "a day is written YYYY-MM-DD");

export const SeasonPlanPhaseSchema = z.object({
  id: z.string().regex(/^ph\d{1,3}$/),
  name: z.string().trim().min(1).max(SEASON_PHASE_NAME_MAX),
  /** Monday of the first week (YYYY-MM-DD). */
  firstWeek: Day,
  /** Monday of the last week. */
  lastWeek: Day,
});
export type SeasonPlanPhase = z.infer<typeof SeasonPlanPhaseSchema>;

export interface SeasonWeekEntry {
  theme: string;
  note: string;
}

export interface SeasonPlanContent {
  phases: SeasonPlanPhase[];
  /** Monday → theme and note; a week with neither is left out. */
  weeks: Record<string, SeasonWeekEntry>;
}

export const emptySeasonPlan = (): SeasonPlanContent => ({ phases: [], weeks: {} });

/** The Monday of the week holding `day` (YYYY-MM-DD). */
export function seasonMonday(day: string): string {
  const ms = dayMs(day);
  return fmt(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY);
}

/** Every week of a season, Monday first, from the week holding `startsOn` to the one holding `endsOn`. */
export function seasonPlanWeeks(startsOn: string, endsOn: string): string[] {
  if (!isSeasonDay(startsOn) || !isSeasonDay(endsOn) || endsOn < startsOn) return [];
  const out: string[] = [];
  for (let ms = dayMs(seasonMonday(startsOn)); ms <= dayMs(seasonMonday(endsOn)); ms += 7 * DAY)
    out.push(fmt(ms));
  return out;
}

/** The academy-local day of an instant (a session's start), `YYYY-MM-DD`. */
export function seasonLocalDay(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Monday of the academy-local week an instant falls in. */
export const seasonWeekOf = (iso: string, timeZone: string): string =>
  seasonMonday(seasonLocalDay(iso, timeZone));

/** 0 = Monday … 6 = Sunday, of the academy-local day. */
export const seasonWeekday = (iso: string, timeZone: string): number =>
  (new Date(dayMs(seasonLocalDay(iso, timeZone))).getUTCDay() + 6) % 7;

/** The phase a week sits in, or null. */
export function seasonPhaseOfWeek(c: SeasonPlanContent, week: string): SeasonPlanPhase | null {
  return c.phases.find((p) => p.firstWeek <= week && week <= p.lastWeek) ?? null;
}

export type SeasonPlanProblem =
  | { code: "outside"; message: string }
  | { code: "overlap"; message: string; phaseId: string }
  | { code: "invalid"; message: string };

/** Trimmed text within `max`, or null when it is too long. */
const text = (v: string, max: number): string | null => {
  const t = v.trim();
  return t.length > max ? null : t;
};

/**
 * Why `phase` can't be saved into this season (outside it, a run that ends before it starts, too
 * many phases, or a week already in another phase), or null when it fits.
 */
export function seasonPhaseProblem(
  c: SeasonPlanContent,
  weeks: readonly string[],
  phase: SeasonPlanPhase,
): SeasonPlanProblem | null {
  if (!text(phase.name, SEASON_PHASE_NAME_MAX))
    return {
      code: "invalid",
      message: `Name the phase in 1–${SEASON_PHASE_NAME_MAX} characters`,
    };
  if (!weeks.includes(phase.firstWeek) || !weeks.includes(phase.lastWeek))
    return { code: "outside", message: "That week isn't in this season" };
  if (phase.lastWeek < phase.firstWeek)
    return { code: "invalid", message: "A phase ends on or after its first week" };
  const others = c.phases.filter((p) => p.id !== phase.id);
  if (others.length >= SEASON_MAX_PHASES)
    return { code: "invalid", message: `A season has at most ${SEASON_MAX_PHASES} phases` };
  const clash = others.find((p) => p.firstWeek <= phase.lastWeek && phase.firstWeek <= p.lastWeek);
  if (clash)
    return {
      code: "overlap",
      message: `A week sits in one phase: "${clash.name}" already holds part of it`,
      phaseId: clash.id,
    };
  return null;
}

/** A fresh phase id not used in this plan ("ph1", "ph2", …). */
export function nextSeasonPhaseId(c: SeasonPlanContent): string {
  const used = new Set(c.phases.map((p) => p.id));
  let n = 1;
  while (used.has(`ph${n}`)) n++;
  return `ph${n}`;
}

/** The plan with `phase` added or replaced (phases kept in week order). */
export function seasonWithPhase(c: SeasonPlanContent, phase: SeasonPlanPhase): SeasonPlanContent {
  const phases = [
    ...c.phases.filter((p) => p.id !== phase.id),
    { ...phase, name: phase.name.trim() },
  ].sort((a, b) => a.firstWeek.localeCompare(b.firstWeek));
  return { ...c, phases };
}

/** The plan without the phase: its weeks go back to no phase, their themes stay. */
export function seasonWithoutPhase(c: SeasonPlanContent, id: string): SeasonPlanContent {
  return { ...c, phases: c.phases.filter((p) => p.id !== id) };
}

/** Why a week's theme and note can't be saved, or null. */
export function seasonWeekProblem(
  weeks: readonly string[],
  week: string,
  entry: SeasonWeekEntry,
): SeasonPlanProblem | null {
  if (!weeks.includes(week)) return { code: "outside", message: "That week isn't in this season" };
  if (text(entry.theme, SEASON_WEEK_THEME_MAX) === null)
    return {
      code: "invalid",
      message: `Keep a week's theme to ${SEASON_WEEK_THEME_MAX} characters`,
    };
  if (text(entry.note, SEASON_WEEK_NOTE_MAX) === null)
    return { code: "invalid", message: `Keep a week's note to ${SEASON_WEEK_NOTE_MAX} characters` };
  return null;
}

/** The plan with one week's theme and note set (both empty: the week is cleared). */
export function seasonWithWeek(
  c: SeasonPlanContent,
  week: string,
  entry: SeasonWeekEntry,
): SeasonPlanContent {
  const theme = entry.theme.trim();
  const note = entry.note.trim();
  const rest = Object.fromEntries(Object.entries(c.weeks).filter(([w]) => w !== week));
  return { ...c, weeks: theme || note ? { ...rest, [week]: { theme, note } } : rest };
}

/** "Copy week to": the source week's theme and note onto each target (an empty source clears them). */
export function seasonCopyWeek(
  c: SeasonPlanContent,
  from: string,
  to: readonly string[],
): SeasonPlanContent {
  const src = c.weeks[from] ?? { theme: "", note: "" };
  return to.reduce((acc, w) => (w === from ? acc : seasonWithWeek(acc, w, src)), c);
}

/** "From a curriculum": one unit's title a week, from the first week, as long as either lasts. */
export function seasonFromUnits(
  weeks: readonly string[],
  units: readonly { title: string }[],
): SeasonPlanContent {
  return weeks.slice(0, units.length).reduce(
    (acc, w, i) =>
      seasonWithWeek(acc, w, {
        theme: (units[i]?.title ?? "").trim().slice(0, SEASON_WEEK_THEME_MAX),
        note: "",
      }),
    emptySeasonPlan(),
  );
}

/**
 * "Last season": the same weeks again — every phase and week of the earlier plan moved by its
 * place in the season (week 3 to week 3). What falls past the new season's end is left out; a
 * phase that runs past it ends on the new season's last week.
 */
export function seasonFromLastSeason(
  prev: SeasonPlanContent,
  prevWeeks: readonly string[],
  weeks: readonly string[],
): SeasonPlanContent {
  const at = (w: string): string | null => {
    const i = prevWeeks.indexOf(w);
    return i >= 0 ? (weeks[i] ?? null) : null;
  };
  let out = emptySeasonPlan();
  for (const [w, e] of Object.entries(prev.weeks)) {
    const to = at(w);
    if (to) out = seasonWithWeek(out, to, e);
  }
  for (const p of prev.phases) {
    const first = at(p.firstWeek);
    const last = at(p.lastWeek) ?? weeks.at(-1) ?? null;
    if (!first || !last) continue;
    const moved = { ...p, firstWeek: first, lastWeek: last };
    if (!seasonPhaseProblem(out, weeks, moved)) out = seasonWithPhase(out, moved);
  }
  return out;
}

const Stored = z
  .object({
    phases: z.array(z.unknown()).catch([]),
    weeks: z.record(z.string(), z.unknown()).catch({}),
  })
  .catch({ phases: [], weeks: {} });
const StoredWeek = z.object({ theme: z.string().catch(""), note: z.string().catch("") });

/** A stored plan's content read without trusting its shape (anything odd is dropped). */
export function readSeasonPlanContent(raw: unknown): SeasonPlanContent {
  const o = Stored.parse(raw ?? {});
  const phases = o.phases.flatMap((p) => {
    const r = SeasonPlanPhaseSchema.safeParse(p);
    return r.success ? [r.data] : [];
  });
  const weeks: Record<string, SeasonWeekEntry> = {};
  for (const [w, e] of Object.entries(o.weeks)) {
    const r = StoredWeek.safeParse(e);
    if (isSeasonDay(w) && r.success) weeks[w] = r.data;
  }
  return { phases, weeks };
}

/**
 * The season plan's key for a season: Schedule's season id, or its start day when the academy
 * set dates without a season record (one plan per team per season either way).
 */
export const seasonPlanKey = (s: { seasonId: string | null; startsOn: string }): string =>
  s.seasonId || `dates:${s.startsOn}`;

/** One session or match in a season week (from Schedule). */
export interface SeasonSessionInput {
  id: string;
  title: string;
  kind: string;
  startsAt: string;
  endsAt: string;
}

/** One of the team's session plans with a session attached. */
export interface SeasonPlanInput {
  id: string;
  title: string;
  /** The attached session's start. */
  startsAt: string;
  minutes: number;
  /** Σ minutes × intensity. */
  load: number;
}

/** A term break or holiday from Schedule's calendar (inclusive days). */
export interface SeasonBreakInput {
  id: string;
  kind: string;
  name: string;
  startsOn: string;
  endsOn: string;
  /** The academy is closed (no sessions). */
  closed: boolean;
}

export interface SeasonGridWeek {
  /** Monday, YYYY-MM-DD. */
  week: string;
  index: number;
  phaseId: string | null;
  theme: string;
  note: string;
  sessions: (SeasonSessionInput & { weekday: number })[];
  plans: (SeasonPlanInput & { weekday: number })[];
  /** Breaks and holidays that touch the week. */
  breaks: SeasonBreakInput[];
  minutes: number;
  load: number;
}

/**
 * The season grid: every week with its phase, theme and note, the sessions Schedule holds in it
 * and the session plans attached to them (placed by the academy-local day), the breaks and
 * holidays that touch it, with planned minutes and load. Anything outside the season's weeks is
 * left out.
 */
export function seasonGrid(
  c: SeasonPlanContent,
  weeks: readonly string[],
  timeZone: string,
  sessions: readonly SeasonSessionInput[],
  plans: readonly SeasonPlanInput[],
  breaks: readonly SeasonBreakInput[] = [],
): SeasonGridWeek[] {
  const byWeek = new Map(
    weeks.map((w, index): [string, SeasonGridWeek] => [
      w,
      {
        week: w,
        index,
        phaseId: seasonPhaseOfWeek(c, w)?.id ?? null,
        theme: c.weeks[w]?.theme ?? "",
        note: c.weeks[w]?.note ?? "",
        sessions: [],
        plans: [],
        breaks: breaks
          .filter((b) => b.startsOn <= fmt(dayMs(w) + 6 * DAY) && w <= b.endsOn)
          .map((b) => ({ ...b })),
        minutes: 0,
        load: 0,
      },
    ]),
  );
  const order = (a: { startsAt: string }, b: { startsAt: string }) =>
    a.startsAt.localeCompare(b.startsAt);
  for (const s of [...sessions].sort(order))
    byWeek
      .get(seasonWeekOf(s.startsAt, timeZone))
      ?.sessions.push({ ...s, weekday: seasonWeekday(s.startsAt, timeZone) });
  for (const p of [...plans].sort(order)) {
    const w = byWeek.get(seasonWeekOf(p.startsAt, timeZone));
    if (!w) continue;
    w.plans.push({ ...p, weekday: seasonWeekday(p.startsAt, timeZone) });
    w.minutes += p.minutes;
    w.load += p.load;
  }
  return [...byWeek.values()];
}

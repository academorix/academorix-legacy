/**
 * Seasons & registration (blueprint §11.3): the season status machine,
 * registration windows, age cut-off rules and year-over-year rollover.
 *
 * Every rule is a pure function. `check*` / `validate*` return `null` when the
 * input is acceptable, or a human-readable reason the caller surfaces as a
 * `failed_precondition` / `invalid_argument`.
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import { ageOn, type Team, type TeamLevel } from "../people/people";
import type { SportKey } from "../sports/sports";
import type { AgeRule, RegistrationWindow, Season, SeasonStatus } from "../platform/tenancy";

// --- status machine ----------------------------------------------------------------

/** UPCOMING → ACTIVE → CLOSED → ARCHIVED; nothing goes backwards or skips a step. */
export const SEASON_TRANSITIONS: Readonly<Record<SeasonStatus, readonly SeasonStatus[]>> = {
  upcoming: ["active"],
  active: ["closed"],
  closed: ["archived"],
  archived: [],
};

export function canTransitionSeason(from: SeasonStatus, to: SeasonStatus): boolean {
  return SEASON_TRANSITIONS[from].includes(to);
}

export function nextSeasonStatuses(from: SeasonStatus): readonly SeasonStatus[] {
  return SEASON_TRANSITIONS[from];
}

/**
 * Why `season` may not move to `to`, or null. Enforces the machine and "only
 * one ACTIVE season per organization".
 */
export function checkSeasonTransition(
  season: Pick<Season, "id" | "name" | "status" | "organizationScopeId">,
  to: SeasonStatus,
  seasons: readonly Pick<Season, "id" | "name" | "status" | "organizationScopeId">[],
): string | null {
  if (!canTransitionSeason(season.status, to))
    return `A season can't move from ${season.status} to ${to}`;
  if (to === "active") {
    const other = seasons.find(
      (s) =>
        s.id !== season.id &&
        s.status === "active" &&
        s.organizationScopeId === season.organizationScopeId,
    );
    if (other) return `${other.name} is still active — close it before activating ${season.name}`;
  }
  return null;
}

export interface SeasonDraft {
  organizationScopeId: Id<"scope">;
  name: string;
  startsOn: IsoDate;
  endsOn: IsoDate;
  ageCutoff: IsoDate;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isIsoDate = (d: string) => ISO_DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

/** Why a new season is invalid, or null. Seasons of one organization may not overlap. */
export function validateSeason(
  draft: SeasonDraft,
  seasons: readonly Pick<
    Season,
    "name" | "startsOn" | "endsOn" | "status" | "organizationScopeId"
  >[],
): string | null {
  if (!draft.name.trim()) return "A season needs a name";
  if (draft.name.trim().length > 40) return "Season names are at most 40 characters";
  for (const d of [draft.startsOn, draft.endsOn, draft.ageCutoff])
    if (!isIsoDate(d)) return `"${d}" is not a date (YYYY-MM-DD)`;
  if (draft.endsOn <= draft.startsOn) return "A season must end after it starts";
  const clash = seasons.find(
    (s) =>
      s.organizationScopeId === draft.organizationScopeId &&
      s.status !== "archived" &&
      draft.startsOn <= s.endsOn &&
      s.startsOn <= draft.endsOn,
  );
  if (clash) return `Overlaps ${clash.name} (${clash.startsOn} – ${clash.endsOn})`;
  if (
    seasons.some(
      (s) =>
        s.organizationScopeId === draft.organizationScopeId &&
        s.name.trim().toLowerCase() === draft.name.trim().toLowerCase(),
    )
  )
    return `A season called ${draft.name.trim()} already exists`;
  return null;
}

// --- registration windows ----------------------------------------------------------

export type RegistrationState = "scheduled" | "open" | "full" | "closed";

export function registrationState(
  w: Pick<RegistrationWindow, "opensAt" | "closesAt" | "capacity" | "registered">,
  now: Date,
): RegistrationState {
  const t = now.getTime();
  if (t < Date.parse(w.opensAt)) return "scheduled";
  if (t >= Date.parse(w.closesAt)) return "closed";
  if (w.capacity !== null && w.registered >= w.capacity) return "full";
  return "open";
}

/** True when the window accepts a registration at `now` (inside the dates, with a place left). */
export function registrationOpen(
  w: Pick<RegistrationWindow, "opensAt" | "closesAt" | "capacity" | "registered">,
  now: Date,
): boolean {
  return registrationState(w, now) === "open";
}

export type RegistrationWindowDraft = Pick<
  RegistrationWindow,
  "name" | "opensAt" | "closesAt" | "capacity" | "scope"
>;

/** Why a window is invalid for `season`, or null. */
export function validateRegistrationWindow(
  w: RegistrationWindowDraft & { registered?: number },
  season: Pick<Season, "status" | "endsOn" | "name">,
): string | null {
  if (!w.name.trim()) return "A registration window needs a name";
  if (season.status === "closed" || season.status === "archived")
    return `${season.name} is ${season.status} — registration can't be changed`;
  const opens = Date.parse(w.opensAt);
  const closes = Date.parse(w.closesAt);
  if (Number.isNaN(opens) || Number.isNaN(closes)) return "Opening and closing times are required";
  if (closes <= opens) return "A window must close after it opens";
  if (closes > Date.parse(`${season.endsOn}T23:59:59Z`))
    return `A window must close by the end of ${season.name}`;
  if (w.capacity !== null) {
    if (!Number.isInteger(w.capacity) || w.capacity < 1)
      return "Capacity is a whole number of places (at least 1), or empty for uncapped";
    if (w.capacity < (w.registered ?? 0))
      return `Capacity can't drop below the ${w.registered} registrations already taken`;
  }
  return null;
}

/** The season summary (earliest open, latest close) over its windows. */
export function registrationSpan(
  windows: readonly Pick<RegistrationWindow, "opensAt" | "closesAt">[],
): { opensAt: Iso | null; closesAt: Iso | null } {
  if (windows.length === 0) return { opensAt: null, closesAt: null };
  const opens = windows.map((w) => w.opensAt).sort();
  const closes = windows.map((w) => w.closesAt).sort();
  return { opensAt: opens[0]!, closesAt: closes[closes.length - 1]! };
}

// --- age groups & eligibility ------------------------------------------------------

/** `"U10"` → 10; anything that isn't an under-N group ("Open", "Adults") → null. */
export function parseAgeGroup(ageGroup: string): number | null {
  const m = /^U(\d{1,2})$/i.exec(ageGroup.trim());
  return m ? Number(m[1]) : null;
}

/** The age group an athlete plays in: under N on the cut-off date (9 on the cut-off → U10). */
export function ageGroupFor(dateOfBirth: IsoDate, cutoff: IsoDate): string {
  return `U${ageOn(dateOfBirth, new Date(`${cutoff}T00:00:00Z`)) + 1}`;
}

/** True when the athlete's age on the rule's cut-off falls inside [minAge, maxAge]. */
export function isEligible(
  athleteDob: IsoDate,
  rule: Pick<AgeRule, "cutoff" | "minAge" | "maxAge">,
): boolean {
  const age = ageOn(athleteDob, new Date(`${rule.cutoff}T00:00:00Z`));
  return age <= rule.maxAge && (rule.minAge === null || age >= rule.minAge);
}

/**
 * The conventional rule for an under-N group: under N on the cut-off, and at
 * most `band` years younger (U10, band 2 → ages 8–9).
 */
export function defaultAgeRule(
  ageGroup: string,
  cutoff: IsoDate,
  band = 2,
): Pick<AgeRule, "ageGroup" | "cutoff" | "minAge" | "maxAge"> | null {
  const n = parseAgeGroup(ageGroup);
  if (n === null) return null;
  return { ageGroup: `U${n}`, cutoff, maxAge: n - 1, minAge: Math.max(0, n - band) };
}

export type AgeRuleDraft = Pick<AgeRule, "ageGroup" | "cutoff" | "minAge" | "maxAge">;

/** Why an age rule is invalid, or null. One rule per age group per season. */
export function validateAgeRule(
  rule: AgeRuleDraft & { id?: string },
  existing: readonly Pick<AgeRule, "id" | "ageGroup">[],
): string | null {
  if (!rule.ageGroup.trim()) return "An age rule needs an age group";
  if (!isIsoDate(rule.cutoff)) return "The cut-off must be a date (YYYY-MM-DD)";
  const whole = (n: number) => Number.isInteger(n) && n >= 3 && n <= 60;
  if (!whole(rule.maxAge)) return "Maximum age is a whole number between 3 and 60";
  if (rule.minAge !== null && !whole(rule.minAge))
    return "Minimum age is a whole number between 3 and 60";
  if (rule.minAge !== null && rule.minAge > rule.maxAge)
    return "Minimum age can't be above the maximum";
  const n = parseAgeGroup(rule.ageGroup);
  if (n !== null && rule.maxAge >= n)
    return `${rule.ageGroup.toUpperCase()} means under ${n} on the cut-off — the maximum age is ${n - 1}`;
  const dup = existing.find(
    (r) => r.id !== rule.id && r.ageGroup.toLowerCase() === rule.ageGroup.trim().toLowerCase(),
  );
  if (dup) return `${rule.ageGroup} already has a rule this season`;
  return null;
}

// --- rollover ----------------------------------------------------------------------

/** The oldest under-N group an academy runs; older squads age out on rollover. */
export const MAX_AGE_GROUP = 19;

type RolloverSource = Pick<
  Team,
  "id" | "name" | "sportKey" | "branchScopeId" | "ageGroup" | "level" | "capacity" | "seasonId"
>;

export interface RolloverItem {
  sourceTeamId: Id<"team">;
  sourceName: string;
  /** `create` makes the team in the target season; `skip` explains why not. */
  action: "create" | "skip";
  reason: string | null;
  name: string;
  ageGroup: string;
  sportKey: SportKey;
  branchScopeId: Id<"scope">;
  level: TeamLevel;
  capacity: number;
}

/** Whole years between two seasons' start dates (2025/26 → 2026/27 = 1). */
export function seasonGap(from: Pick<Season, "startsOn">, to: Pick<Season, "startsOn">): number {
  return Number(to.startsOn.slice(0, 4)) - Number(from.startsOn.slice(0, 4));
}

/** Why `from` can't roll into `to`, or null. */
export function checkRollover(
  from: Pick<Season, "id" | "name" | "startsOn" | "organizationScopeId" | "status">,
  to: Pick<Season, "id" | "name" | "startsOn" | "organizationScopeId" | "status">,
): string | null {
  if (from.id === to.id) return "Pick a different season to roll into";
  if (from.organizationScopeId !== to.organizationScopeId)
    return "Seasons belong to different organizations";
  if (seasonGap(from, to) < 1) return `${to.name} must start in a later year than ${from.name}`;
  if (to.status !== "upcoming") return `Teams can only be rolled into an upcoming season`;
  return null;
}

/** Shifts every "U<n>" in a team name by `years` ("U10 Boys" → "U11 Boys"). */
export function shiftAgeGroupLabel(label: string, years: number): string {
  return label.replace(/\bU(\d{1,2})\b/g, (_, n: string) => `U${Number(n) + years}`);
}

/**
 * Plans rolling `teams` of `fromSeason` into `toSeason`: each under-N group
 * moves up by the season gap (U10 → U11), keeping sport, level, branch and
 * capacity. Groups that would pass U{@link MAX_AGE_GROUP} age out; a team the
 * target season already has (same branch, sport, name) is skipped, so running
 * the same plan twice creates nothing the second time.
 */
export function planRollover(
  teams: readonly RolloverSource[],
  fromSeason: Pick<Season, "id" | "startsOn">,
  toSeason: Pick<Season, "id" | "startsOn" | "name">,
  existingInTarget: readonly Pick<Team, "name" | "sportKey" | "branchScopeId">[] = [],
): RolloverItem[] {
  const years = seasonGap(fromSeason, toSeason);
  if (years < 1) throw new RangeError("The target season must start in a later year");
  return teams
    .filter((t) => t.seasonId === fromSeason.id)
    .map((t): RolloverItem => {
      const n = parseAgeGroup(t.ageGroup);
      const ageGroup = n === null ? t.ageGroup : `U${n + years}`;
      const name = shiftAgeGroupLabel(t.name, n === null ? 0 : years);
      const base = {
        sourceTeamId: t.id,
        sourceName: t.name,
        name,
        ageGroup,
        sportKey: t.sportKey,
        branchScopeId: t.branchScopeId,
        level: t.level,
        capacity: t.capacity,
      };
      if (n !== null && n + years > MAX_AGE_GROUP)
        return { ...base, action: "skip", reason: `Ages out after U${MAX_AGE_GROUP}` };
      const exists = existingInTarget.some(
        (e) =>
          e.branchScopeId === t.branchScopeId &&
          e.sportKey === t.sportKey &&
          e.name.toLowerCase() === name.toLowerCase(),
      );
      if (exists) return { ...base, action: "skip", reason: `Already in ${toSeason.name}` };
      return { ...base, action: "create", reason: null };
    });
}

/** One source team and the team it rolled into (its athletes follow this pair). */
export interface RolloverTeamPair {
  fromTeamId: string;
  toTeamId: string;
}

/**
 * Pairs each planned source team with its team in the target season: the one just created or the
 * one already there (same branch, sport, name — as `planRollover` matches). Items with no target
 * (aged out, not chosen) are left out, so re-running a rollover maps the same pairs again.
 */
export function rolloverTeamMap(
  plan: readonly Pick<RolloverItem, "sourceTeamId" | "name" | "sportKey" | "branchScopeId">[],
  targetTeams: readonly { id: string; name: string; sportKey: string; branchScopeId: string }[],
): RolloverTeamPair[] {
  return plan.flatMap((item) => {
    const to = targetTeams.find(
      (t) =>
        t.branchScopeId === item.branchScopeId &&
        t.sportKey === item.sportKey &&
        t.name.toLowerCase() === item.name.toLowerCase(),
    );
    return to ? [{ fromTeamId: item.sourceTeamId, toTeamId: to.id }] : [];
  });
}

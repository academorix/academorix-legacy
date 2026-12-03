import { coded } from "#lib/errors";
import { ownLoginOf } from "#lib/own-login";
import {
  ageOn,
  buildPlayerCard,
  isWithin,
  formatTestValue,
  isPerformanceTestKey,
  normOverrides,
  overallRating,
  performanceTest,
  rateAgainstNorm,
  sport,
  type AttributeValues,
  type Gender,
  type NormOverrides,
  type PerformanceTestDef,
  type SportKey,
} from "@academorix/domain";
import { resolvePermissions, type AcademorixPermission } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuthData } from "#lib/auth-data";
import { toIamGrants } from "#lib/authz";
import { COACH_ROLES } from "#lib/coach-scope";
import { allowedOn, coversPath } from "#lib/relations";
import {
  CardRow,
  DevAthleteRow,
  DevEnrollmentRow,
  DevSettingsRow,
  DevGuardianRow,
  DevTeamRow,
  SuggestionRow,
  type Card,
  type DevAthlete,
  type DevEnrollment,
  type DevTeam,
  type Suggestion,
  type TestResult,
} from "../../../database/entities/entities";
import type {
  CardValuesWire,
  CardViewWire,
  PerformanceTestDefWire,
  TeamRefWire,
  TestResultViewWire,
  TestRosterRowWire,
} from "./wire.function";

/*
 * Shared model for development's handlers: who the caller is to an athlete / team, the read
 * model loaders, and the view builders every endpoint reuses.
 */

export type Caller = AuthData & { tenantID: string };
export type Em = EntityManager;

export const DAY = 86_400_000;
export const today = () => new Date().toISOString().slice(0, 10);

// --- who the caller is ---------------------------------------------------------------------------

/** Console / coaching staff see athletes under their grants; families only their own. */
export function isStaffView(a: AuthData): boolean {
  return resolvePermissions(toIamGrants(a), null).mayHave("teams.view");
}

/** Holds `permission` anywhere (unconditionally or on some team via own-teams). */
export function mayHave(a: AuthData, permission: AcademorixPermission): boolean {
  return resolvePermissions(toIamGrants(a), null).mayHave(permission);
}

/** Holds `permission` unconditionally somewhere (not only on own teams). */
export function holds(a: AuthData, permission: AcademorixPermission): boolean {
  return a.grants.some((g) =>
    resolvePermissions(
      toIamGrants({ userID: a.userID, grants: [g], actingFor: a.actingFor }),
      g.scopePath,
    ).has(permission),
  );
}

export interface Viewer {
  a: Caller;
  staff: boolean;
  childIds: Set<string>;
  selfAthleteId: string | null;
}

export async function loadViewer(em: Em, a: Caller): Promise<Viewer> {
  const links = await em.find(DevGuardianRow, { userId: a.userID as never });
  const row = await em.findOne(DevAthleteRow, { selfUserId: a.userID as never });
  // G-1: a login people linked while an academy allowed 8 stays stored but is no self under 13.
  const self = row && ownLoginOf(row.selfUserId, row.dateOfBirth) ? row : null;
  return {
    a,
    staff: isStaffView(a),
    childIds: new Set(links.map((l) => l.athleteId as string)),
    selfAthleteId: (self?.id as string | undefined) ?? null,
  };
}

const isRootGrant = (a: AuthData) => a.grantedPaths.some((p) => !p.includes("."));

/**
 * Staff under a grant covering one of the athlete's placements, a guardian, or the athlete.
 *
 * It decides visibility only: with no placements a root-granted staff viewer passes, so the
 * athlete must already be known to exist in the caller's tenant. A handler that takes an athlete
 * id from the request loads it first (`athleteOr404` / `visibleAthleteOr404`); otherwise an
 * unknown or other-tenant id would answer 200 with empty data instead of not_found.
 */
export function canSeeAthlete(
  v: Viewer,
  athleteId: string,
  enrollments: readonly Pick<DevEnrollment, "athleteId" | "scopePath">[],
): boolean {
  if (v.childIds.has(athleteId) || v.selfAthleteId === athleteId) return true;
  if (!v.staff) return false;
  const mine = enrollments.filter((e) => e.athleteId === athleteId);
  if (mine.length === 0) return isRootGrant(v.a);
  return mine.some((e) => coversPath(v.a, e.scopePath));
}

export const teamObject = (t: Pick<DevTeam, "id" | "scopePath">) => ({
  type: "team",
  id: t.id as string,
  scopePath: t.scopePath,
  ownerIds: [t.id as string],
});

/** Staff who may read a team's development data (its coaches, academy staff above it). */
export function canReadTeam(a: AuthData, t: Pick<DevTeam, "scopePath">): boolean {
  return isStaffView(a) && coversPath(a, t.scopePath);
}

export function canOnTeam(
  a: AuthData,
  permission: AcademorixPermission,
  t: Pick<DevTeam, "id" | "scopePath">,
): boolean {
  return allowedOn(a, permission, teamObject(t));
}

/** One grant on its own, as the caller would hold it if it were their only one. */
const onlyGrant = (a: AuthData, g: AuthData["grants"][number]): AuthData => ({
  ...a,
  grants: [g],
  grantedPaths: [g.scopePath],
});

/**
 * The caller coaches the team (ACA-3979, CTO 3 Dec): a team assignment only, that is a `coach`
 * or `head_coach` grant given on this team's own node (tenancy makes a team a node, and coach
 * grants are given there), still in date and still giving `playercard.assess` on the team. A
 * coach grant on a branch or the academy root covers teams but is not an assignment to one; an
 * owner / admin grant (`*`), an "admin, own teams" grant or a direct `playercard.assess` grant is
 * authority, not coaching. None of them counts. Fails closed: anything else is not a coach.
 */
export function coachesTeam(a: AuthData, t: Pick<DevTeam, "id" | "scopePath">): boolean {
  return a.grants.some(
    (g) =>
      g.role !== null &&
      COACH_ROLES.includes(g.role) &&
      g.scopePath === t.scopePath &&
      allowedOn(onlyGrant(a, g), "playercard.assess", teamObject(t)),
  );
}

/** Roles that may set a card photo and make the avatar without ever reading it (ACA-3979). */
const CARD_PHOTO_WRITE_ROLES: readonly string[] = ["owner", "admin"];

/**
 * The caller is the athlete's academy owner or admin for the card photo (ACA-3979): an `owner` or
 * `admin` grant with no condition (so never "admin, own teams"), still in date, over one of the
 * athlete's teams (or the academy root when the athlete is on none). It is a WRITE-only path: they
 * may set the photo and make the stylised avatar, but the realistic photo is never served to them.
 */
export function managesCardPhoto(
  a: AuthData,
  athleteId: string,
  teams: readonly Pick<DevTeam, "id" | "scopePath">[],
): boolean {
  return a.grants.some((g) => {
    if (g.role === null || !CARD_PHOTO_WRITE_ROLES.includes(g.role)) return false;
    if (g.conditions.length > 0) return false;
    const one = onlyGrant(a, g);
    if (teams.length === 0)
      return (
        !g.scopePath.includes(".") &&
        allowedOn(one, "playercard.assess", {
          type: "athlete",
          id: athleteId,
          scopePath: g.scopePath,
          ownerIds: [athleteId],
        })
      );
    return teams.some(
      (t) =>
        isWithin(t.scopePath, g.scopePath) && allowedOn(one, "playercard.assess", teamObject(t)),
    );
  });
}

// --- loaders -------------------------------------------------------------------------------------

export async function teamOr404(em: Em, id: string): Promise<DevTeam> {
  const t = await em.findOne(DevTeamRow, { id: id as never }, { filters: { scope: false } });
  if (!t) throw coded.notFound("development_team_not_found", "team not found");
  return t;
}

export async function teamsById(em: Em, ids: readonly string[]): Promise<Map<string, DevTeam>> {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map();
  const rows = await em.find(
    DevTeamRow,
    { id: { $in: uniq as never[] } },
    { filters: { scope: false } },
  );
  return new Map(rows.map((t) => [t.id as string, t]));
}

export async function athletesById(
  em: Em,
  ids: readonly string[],
): Promise<Map<string, DevAthlete>> {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return new Map();
  const rows = await em.find(DevAthleteRow, { id: { $in: uniq as never[] } });
  return new Map(rows.map((x) => [x.id as string, x]));
}

export async function athleteOr404(em: Em, id: string): Promise<DevAthlete> {
  const x = await em.findOne(DevAthleteRow, { id: id as never });
  if (!x) throw coded.notFound("development_athlete_not_found", "athlete not found");
  return x;
}

/**
 * The athlete in the caller's tenant whom the viewer may see, with their active placements.
 * An unknown, other-tenant or unseen athlete answers not_found for every role (no existence leak).
 */
export async function visibleAthleteOr404(
  em: Em,
  v: Viewer,
  athleteId: string,
): Promise<{ athlete: DevAthlete; ens: DevEnrollment[] }> {
  const athlete = await athleteOr404(em, athleteId);
  const ens = await activeEnrollments(em, [athlete.id as string]);
  if (!canSeeAthlete(v, athlete.id as string, ens))
    throw coded.notFound("development_athlete_not_found", "athlete not found");
  return { athlete, ens };
}

export async function activeEnrollments(
  em: Em,
  athleteIds: readonly string[],
): Promise<DevEnrollment[]> {
  if (!athleteIds.length) return [];
  return em.find(
    DevEnrollmentRow,
    { athleteId: { $in: [...new Set(athleteIds)] as never[] }, endedOn: null },
    { filters: { scope: false }, orderBy: { startedOn: "asc" } },
  );
}

/** The team's active roster (non-archived athletes), with their enrollment. */
export async function rosterOf(
  em: Em,
  teamId: string,
): Promise<{ athlete: DevAthlete; enrollment: DevEnrollment }[]> {
  const ens = await em.find(
    DevEnrollmentRow,
    { teamId: teamId as never, endedOn: null },
    { filters: { scope: false } },
  );
  const byId = await athletesById(
    em,
    ens.map((e) => e.athleteId),
  );
  return ens
    .flatMap((e) => {
      const athlete = byId.get(e.athleteId);
      return athlete && athlete.status !== "archived" ? [{ athlete, enrollment: e }] : [];
    })
    .sort((x, y) => nameOf(x.athlete).localeCompare(nameOf(y.athlete)));
}

// --- views ---------------------------------------------------------------------------------------

export const nameOf = (x: Pick<DevAthlete, "firstName" | "lastName">) =>
  `${x.firstName} ${x.lastName}`.trim();

export const genderOf = (x: Pick<DevAthlete, "gender">): Gender =>
  x.gender === "female" ? "female" : "male";

export const teamRef = (t: DevTeam): TeamRefWire => ({
  id: t.id,
  name: t.name,
  sportKey: t.sportKey,
  ageGroup: t.ageGroup,
  level: t.level,
});

export function testDefWire(t: PerformanceTestDef): PerformanceTestDefWire {
  const out: PerformanceTestDefWire = {
    key: t.key,
    label: t.label,
    short: t.short,
    unit: t.unit,
    lowerIsBetter: t.lowerIsBetter,
    decimals: t.decimals,
    min: t.min,
    max: t.max,
    format: t.format,
    description: t.description,
  };
  if (t.cardAttribute)
    out.cardAttribute = Object.fromEntries(
      Object.entries(t.cardAttribute).filter(
        (e): e is [string, string] => typeof e[1] === "string",
      ),
    );
  return out;
}

export const rosterRow = (x: DevAthlete): TestRosterRowWire => ({
  athleteId: x.id,
  name: nameOf(x),
  gender: genderOf(x),
  age: ageOn(x.dateOfBirth),
});

/** The academy's own norm rows (`saveNormTable`), indexed; empty = the coded norms. */
export async function loadNormOverrides(em: Em): Promise<NormOverrides> {
  return normOverrides((await em.findOne(DevSettingsRow, {}))?.normTables);
}

/** Percentile + band for a result against the athlete's age and gender on the day. */
export function normOf(
  athlete: DevAthlete | undefined,
  testKey: string,
  value: number,
  at: Date,
  overrides?: NormOverrides,
) {
  if (!athlete || !athlete.gender || !isPerformanceTestKey(testKey)) return null;
  return rateAgainstNorm(
    testKey,
    genderOf(athlete),
    ageOn(athlete.dateOfBirth, at),
    value,
    overrides,
  );
}

export function resultView(
  r: TestResult,
  athlete: DevAthlete | undefined,
  overrides?: NormOverrides,
): TestResultViewWire {
  const test = performanceTest(r.testKey);
  const norm = normOf(athlete, r.testKey, r.value, r.recordedAt, overrides);
  return {
    id: r.id,
    sessionId: r.sessionId,
    athleteId: r.athleteId,
    athleteName: athlete ? nameOf(athlete) : "Unknown",
    testKey: r.testKey,
    value: r.value,
    formatted: formatTestValue(test, r.value),
    recordedAt: r.recordedAt.toISOString(),
    percentile: norm?.percentile ?? null,
    band: norm?.band ?? null,
    pb: r.pb,
    baseline: r.baseline,
    improvement: r.improvement ?? null,
  };
}

// --- player card ---------------------------------------------------------------------------------

/** Every value typed and in range for the sport's attribute set (invalid_argument otherwise). */
export function validateAttributes(sportKey: string, values: CardValuesWire): void {
  const defs = sport(sportKey).attributeSet.attributes;
  if (Object.keys(values).length === 0)
    throw coded.invalidArgument(
      "development_assess_at_least_one_attribute",
      "Assess at least one attribute",
    );
  for (const [key, value] of Object.entries(values)) {
    const def = defs.find((d) => d.key === key);
    if (!def)
      throw coded.invalidArgument(
        "development_unknown_attribute",
        `Unknown attribute "${key}" for ${sportKey}`,
      );
    if (def.type === "rating" || def.type === "number" || def.type === "duration") {
      if (typeof value !== "number" || Number.isNaN(value))
        throw coded.invalidArgument(
          "development_model_invalid_input",
          `${def.label} must be a number`,
        );
      if (def.min !== undefined && value < def.min)
        throw coded.invalidArgument(
          "development_model_invalid_input",
          `${def.label} must be ≥ ${def.min}`,
        );
      if (def.max !== undefined && value > def.max)
        throw coded.invalidArgument(
          "development_model_invalid_input",
          `${def.label} must be ≤ ${def.max}`,
        );
    } else if (def.type === "select") {
      if (typeof value !== "string" || !def.options?.includes(value))
        throw coded.invalidArgument(
          "development_model_invalid_input",
          `${def.label} must be one of ${def.options?.join(", ")}`,
        );
    } else if (typeof value !== "boolean")
      throw coded.invalidArgument(
        "development_model_invalid_input",
        `${def.label} must be true/false`,
      );
  }
}

export const attributeLabel = (sportKey: string, key: string) =>
  sport(sportKey).attributeSet.attributes.find((d) => d.key === key)?.label ?? key;

/** The number a suggestion's `from` is compared with (non-numbers read as null). */
export const numericValue = (values: AttributeValues, key: string): number | null => {
  const v = values[key];
  return typeof v === "number" ? v : null;
};

/**
 * Approved suggestions not yet applied whose `from` still matches the card — the values that
 * pre-fill the coach's assessment form (approval never writes the rating).
 */
export function suggestedValues(
  suggestions: readonly Suggestion[],
  values: AttributeValues,
): CardValuesWire {
  const out: CardValuesWire = {};
  const latestFirst = [...suggestions].sort(
    (a, b) => (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0),
  );
  for (const s of latestFirst) {
    if (s.status !== "approved" || s.appliedAt || s.attribute in out) continue;
    if (numericValue(values, s.attribute) !== (s.fromValue ?? null)) continue;
    out[s.attribute] = s.toValue;
  }
  return out;
}

export async function cardOf(em: Em, enrollmentId: string): Promise<Card | null> {
  return em.findOne(CardRow, { enrollmentId: enrollmentId as never });
}

export async function cardView(
  em: Em,
  a: AuthData,
  e: DevEnrollment,
  team: DevTeam,
  athlete: DevAthlete,
  opts: { staff: boolean },
): Promise<CardViewWire> {
  const card = await cardOf(em, e.id);
  const values = (card?.values ?? {}) as CardValuesWire;
  const pending = opts.staff
    ? await em.find(SuggestionRow, { enrollmentId: e.id as never, status: "approved" })
    : [];
  return {
    enrollmentId: e.id,
    athleteId: athlete.id,
    athleteName: nameOf(athlete),
    team: teamRef(team),
    sportKey: e.sportKey,
    seasonId: team.seasonId ?? null,
    seasonName: team.seasonName ?? null,
    values,
    suggested: suggestedValues(pending, values),
    overall: overallRating(e.sportKey as SportKey, values),
    card: buildPlayerCard({
      sportKey: e.sportKey,
      values,
      athlete: { firstName: athlete.firstName, lastName: athlete.lastName },
      group: team.name,
      season: team.seasonName ?? null,
    }),
    version: card?.version ?? 0,
    canAssess: opts.staff && canOnTeam(a, "playercard.assess", team),
  };
}

/** Months between an ISO date and today (pathway tenure). */
export const monthsSince = (date: string) =>
  Math.max(0, Math.floor((Date.now() - Date.parse(`${date}T00:00:00Z`)) / (30.44 * DAY)));

export const formatValue = (testKey: string, v: number | null) =>
  formatTestValue(performanceTest(testKey), v);

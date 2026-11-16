import {
  GOAL_LIMIT_DEFAULT,
  NORM_SOURCE,
  ageFromAgeGroup,
  ageOn,
  batteryFor,
  formatTestValue,
  isPerformanceTestKey,
  normFor,
  normOverrides,
  normTable as domainNormTable,
  performanceTest,
  PERFORMANCE_TESTS,
  sport,
  trendOf,
  validateNormRows,
  type NormRow,
  type PerformanceTestKey,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { settleAfterWrite } from "./api-goals";
import { rootOf } from "./api-pathways";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  DevSettingsRow,
  DevTeamRow,
  SuggestionRow,
  TestResultRow,
  TestSessionRow,
  type DevTeam,
  type Suggestion,
  type TestSession,
} from "./entities";
import {
  activeEnrollments,
  athleteOr404,
  cardOf,
  athletesById,
  attributeLabel,
  canOnTeam,
  canReadTeam,
  canSeeAthlete,
  genderOf,
  isStaffView,
  loadNormOverrides,
  loadViewer,
  mayHave,
  nameOf,
  numericValue,
  resultView,
  rosterOf,
  rosterRow,
  teamOr404,
  teamRef,
  teamsById,
  testDefWire,
  today,
  type Caller,
  type Em,
  visibleAthleteOr404,
} from "./model";
import { getOrm } from "./orm";
import { tellReviewers } from "./suggestion-hand-off";
import { storeResults } from "./results";
import type {
  AthletePerformanceWire,
  NormRowWire,
  NormTableViewWire,
  PbSuggestionViewWire,
  RecordTestResultsOutcomeWire,
  TeamTestBoardWire,
  TeamTestCellWire,
  TestBatteryViewWire,
  TestSessionDetailWire,
  TestSessionRowWire,
} from "./wire";

// --- helpers ----------------------------------------------------------------------------------

const batteryOf = (team: DevTeam) =>
  batteryFor(sport(team.sportKey).performance, team.ageGroup).map((k) => PERFORMANCE_TESTS[k]);

async function readableTeam(em: Em, a: Caller, teamId: string): Promise<DevTeam> {
  const team = await teamOr404(em, teamId);
  if (!canReadTeam(a, team)) throw coded.notFound("development_team_not_found", "team not found");
  return team;
}

async function sessionRows(em: Em, sessions: TestSession[]): Promise<TestSessionRowWire[]> {
  if (!sessions.length) return [];
  const teams = await teamsById(
    em,
    sessions.map((s) => s.teamId),
  );
  const results = await em.find(TestResultRow, {
    sessionId: { $in: sessions.map((s) => s.id) as never[] },
  });
  return sessions.flatMap((s) => {
    const team = teams.get(s.teamId);
    if (!team) return [];
    const rs = results.filter((r) => r.sessionId === s.id);
    return [
      {
        id: s.id,
        team: teamRef(team),
        title: s.title,
        testedOn: s.testedOn,
        testKeys: [...s.testKeys],
        athletes: new Set(rs.map((r) => r.athleteId)).size,
        resultCount: rs.length,
        personalBests: rs.filter((r) => r.pb).length,
        recordedByName: s.recordedByName,
      },
    ];
  });
}

async function sessionDetail(em: Em, a: Caller, s: TestSession): Promise<TestSessionDetailWire> {
  const team = await teamOr404(em, s.teamId);
  const [row] = await sessionRows(em, [s]);
  const keys = new Set([...batteryOf(team).map((t) => t.key), ...s.testKeys]);
  const roster = await rosterOf(em, team.id);
  const results = await em.find(
    TestResultRow,
    { sessionId: s.id as never },
    { orderBy: { recordedAt: "asc" } },
  );
  const athletes = await athletesById(
    em,
    results.map((r) => r.athleteId),
  );
  const norms = await loadNormOverrides(em);
  return {
    ...row!,
    tests: [...keys].map((k) => testDefWire(performanceTest(k))),
    roster: roster.map((r) => rosterRow(r.athlete)),
    results: results.map((r) => resultView(r, athletes.get(r.athleteId), norms)),
    canRecord: canOnTeam(a, "development.tests.record", team),
  };
}

export async function suggestionViews(
  em: Em,
  a: Caller,
  rows: Suggestion[],
): Promise<PbSuggestionViewWire[]> {
  const teams = await teamsById(
    em,
    rows.map((s) => s.teamId),
  );
  const athletes = await athletesById(
    em,
    rows.map((s) => s.athleteId),
  );
  return rows.flatMap((s) => {
    const team = teams.get(s.teamId);
    if (!team) return [];
    const athlete = athletes.get(s.athleteId);
    const test = s.testKey && isPerformanceTestKey(s.testKey) ? performanceTest(s.testKey) : null;
    return [
      {
        id: s.id,
        athleteId: s.athleteId,
        athleteName: athlete ? nameOf(athlete) : "Unknown",
        team: teamRef(team),
        enrollmentId: s.enrollmentId,
        testKey: s.testKey ?? "",
        testLabel: test?.label ?? "Wearable data",
        value: s.value ?? s.toValue,
        formattedValue: test ? formatTestValue(test, s.value) : String(s.value ?? s.toValue),
        attribute: s.attribute,
        attributeLabel: attributeLabel(team.sportKey, s.attribute),
        from: s.fromValue ?? null,
        to: s.toValue,
        basis: s.basis,
        source: s.source,
        status: s.status,
        createdAt: s.createdAt.toISOString(),
        decidedByName: s.decidedByName ?? null,
        decidedAt: s.decidedAt?.toISOString() ?? null,
        note: s.note ?? null,
        canDecide: s.status === "pending" && canOnTeam(a, "development.pb.approve", team),
      },
    ];
  });
}

// --- endpoints ----------------------------------------------------------------------------------

/** The tests a team's sport runs at its age group. Staff over the team only. */
export const testBattery = api(
  { expose: true, auth: true, method: "GET", path: "/development/teams/:teamId/battery" },
  async ({ teamId }: { teamId: string }): Promise<TestBatteryViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const team = await readableTeam(em, a, teamId);
        return {
          team: teamRef(team),
          age: ageFromAgeGroup(team.ageGroup),
          tests: batteryOf(team).map(testDefWire),
        };
      });
    }),
);

/** Test sessions of the teams the caller may read, newest first. */
export const testSessions = api(
  { expose: true, auth: true, method: "GET", path: "/development/test-sessions" },
  async (req: { teamId?: Query<"teamId"> }): Promise<{ sessions: TestSessionRowWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const where: Record<string, unknown> = {};
        if (req.teamId) where.teamId = req.teamId;
        const rows = await em.find(TestSessionRow, where, {
          orderBy: { testedOn: "desc", createdAt: "desc" },
          limit: 300,
        });
        const teams = await teamsById(
          em,
          rows.map((s) => s.teamId),
        );
        const visible = rows.filter((s) => {
          const t = teams.get(s.teamId);
          return !!t && canReadTeam(a, t);
        });
        return { sessions: await sessionRows(em, visible) };
      });
    }),
);

export const testSession = api(
  { expose: true, auth: true, method: "GET", path: "/development/test-sessions/:id" },
  async ({ id }: { id: string }): Promise<TestSessionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const s = await em.findOne(TestSessionRow, { id: id as never });
        if (!s) throw coded.notFound("development_session_not_found", "session not found");
        await readableTeam(em, a, s.teamId).catch(() => {
          throw coded.notFound("development_session_not_found", "session not found");
        });
        return sessionDetail(em, a, s);
      });
    }),
);

interface RecordTestResultsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  sessionId?: string;
  teamId: string;
  testedOn: string;
  title?: string;
  results: { athleteId: string; testKey: string; value: number }[];
}

/**
 * Bulk entry: one call per session grid, atomic — a bad cell leaves nothing behind. The team's
 * coaches, or academy staff with `development.tests.record`.
 */
export const recordTestResults = api(
  { expose: true, auth: true, method: "POST", path: "/development/test-results" },
  async (req: RecordTestResultsRequest): Promise<RecordTestResultsOutcomeWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordTestResults",
          key: req.idempotencyKey,
        },
        async () => {
          if (req.results.length === 0)
            throw coded.invalidArgument(
              "development_enter_at_least_one_result",
              "Enter at least one result",
            );
          if (req.results.length > 500)
            throw coded.invalidArgument(
              "development_most_500_results_at_time",
              "At most 500 results at a time",
            );
          if (!/^\d{4}-\d{2}-\d{2}$/.test(req.testedOn) || req.testedOn > today())
            throw coded.invalidArgument(
              "development_test_date_cannot_be",
              "The test date can't be in the future",
            );
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const team = await readableTeam(em, a, req.teamId);
            if (!canOnTeam(a, "development.tests.record", team))
              throw coded.permissionDenied(
                "development_only_team_s_coaches_or_academy",
                "Only the team's coaches or academy admins can record results",
              );
            let session: TestSession;
            if (req.sessionId) {
              const s = await em.findOne(TestSessionRow, { id: req.sessionId as never });
              if (!s || s.teamId !== team.id)
                throw coded.notFound("development_session_not_found", "session not found");
              session = s;
            } else {
              session = em.create(TestSessionRow, {
                id: newPublicId("testSession"),
                tenantId: a.tenantID as never,
                teamId: team.id,
                title: req.title?.trim() || "Testing session",
                testedOn: req.testedOn,
                testKeys: [],
                source: "test",
                recordedBy: a.userID as never,
                recordedByName: a.displayName,
                createdAt: new Date(),
              });
            }
            const recordedAt = new Date(`${req.testedOn}T${new Date().toISOString().slice(11)}`);
            const outcome = await storeResults(em, a, {
              session,
              team,
              rows: req.results,
              recordedAt,
              source: "test",
            });
            return {
              session: await sessionDetail(em, a, session),
              ...outcome,
              scopePath: team.scopePath,
              label: `${team.name} · ${session.title}`,
            };
          });
          // NL10: the coaches who approve suggestions hear that new ones wait (after the commit).
          await tellReviewers(a.tenantID, out.created, a.userID);
          await recordAudit(a, a.tenantID, {
            action: "test_session.recorded",
            scopePath: out.scopePath,
            target: { type: "test_session", id: out.session.id, label: out.label },
            changes: [
              { field: "results", after: req.results.length, class: "internal" },
              { field: "personalBests", after: out.personalBests.length, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          // New results may meet a performance goal (auto-achieved, audited as system).
          await settleAfterWrite(
            a.tenantID,
            req.results.map((r) => r.athleteId),
          );
          return {
            session: out.session,
            personalBests: out.personalBests,
            suggestions: out.suggestions,
          };
        },
      );
    }),
);

/** Latest result per battery test per athlete, with band, percentile and trend. */
export const teamTestBoard = api(
  { expose: true, auth: true, method: "GET", path: "/development/teams/:teamId/test-board" },
  async ({ teamId }: { teamId: string }): Promise<TeamTestBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const team = await readableTeam(em, a, teamId);
        const tests = batteryOf(team);
        const roster = await rosterOf(em, team.id);
        const results = roster.length
          ? await em.find(
              TestResultRow,
              { athleteId: { $in: roster.map((r) => r.athlete.id) as never[] } },
              { orderBy: { recordedAt: "asc" } },
            )
          : [];
        const norms = await loadNormOverrides(em);
        return {
          team: teamRef(team),
          tests: tests.map(testDefWire),
          rows: roster.map(({ athlete }) => {
            const cells: Record<string, TeamTestCellWire> = {};
            for (const test of tests) {
              const mine = results.filter(
                (r) => r.athleteId === athlete.id && r.testKey === test.key,
              );
              const last = mine[mine.length - 1];
              const view = last ? resultView(last, athlete, norms) : null;
              cells[test.key] = {
                latest: last?.value ?? null,
                formatted: formatTestValue(test, last?.value),
                percentile: view?.percentile ?? null,
                band: view?.band ?? null,
                trend: trendOf(
                  test,
                  mine.map((r) => ({
                    testKey: r.testKey,
                    value: r.value,
                    recordedAt: r.recordedAt.toISOString(),
                  })),
                ).direction,
              };
            }
            return { ...rosterRow(athlete), cells };
          }),
        };
      });
    }),
);

/** One athlete's tests: coach / staff over a placement, a guardian, or the athlete. */
export const athletePerformance = api(
  { expose: true, auth: true, method: "GET", path: "/development/athletes/:athleteId/performance" },
  async ({ athleteId }: { athleteId: string }): Promise<AthletePerformanceWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const athlete = await athleteOr404(em, athleteId);
        const ens = await activeEnrollments(em, [athlete.id]);
        const v = await loadViewer(em, a);
        if (!canSeeAthlete(v, athlete.id, ens))
          throw coded.notFound("development_athlete_not_found", "athlete not found");
        const age = ageOn(athlete.dateOfBirth);
        const mine = await em.find(
          TestResultRow,
          { athleteId: athlete.id as never },
          { orderBy: { recordedAt: "asc" } },
        );
        const teams = await teamsById(
          em,
          ens.map((e) => e.teamId),
        );
        const keys = new Set<string>();
        for (const t of teams.values()) for (const d of batteryOf(t)) keys.add(d.key);
        for (const r of mine) keys.add(r.testKey);
        const norms = await loadNormOverrides(em);
        return {
          athleteId: athlete.id,
          athleteName: nameOf(athlete),
          age,
          gender: genderOf(athlete),
          sports: [...new Set(ens.map((e) => e.sportKey))],
          tests: [...keys].map((key) => {
            const test = performanceTest(key);
            const rs = mine.filter((r) => r.testKey === key);
            const last = rs[rs.length - 1] ?? null;
            const best = rs.reduce<number | null>(
              (b, r) =>
                b === null || (test.lowerIsBetter ? r.value < b : r.value > b) ? r.value : b,
              null,
            );
            return {
              test: testDefWire(test),
              latest: last ? resultView(last, athlete, norms) : null,
              best,
              bestFormatted: formatTestValue(test, best),
              history: rs.map((r) => ({
                value: r.value,
                recordedAt: r.recordedAt.toISOString(),
                pb: r.pb,
              })),
              trend: trendOf(
                test,
                rs.map((r) => ({
                  testKey: r.testKey,
                  value: r.value,
                  recordedAt: r.recordedAt.toISOString(),
                })),
              ),
              median:
                isPerformanceTestKey(key) && athlete.gender
                  ? formatTestValue(test, normFor(key, genderOf(athlete), age, norms).p50)
                  : null,
            };
          }),
          personalBests: mine
            .filter((r) => r.pb)
            .reverse()
            .slice(0, 10)
            .map((r) => resultView(r, athlete, norms)),
        };
      });
    }),
);

const ACADEMY_NORM_SOURCE = "Academy norms (edited by the academy)";

function normTableView(a: Caller, testKey: PerformanceTestKey, own: readonly NormRow[]) {
  return {
    test: testDefWire(PERFORMANCE_TESTS[testKey]),
    source: own.length ? ACADEMY_NORM_SOURCE : NORM_SOURCE,
    rows: domainNormTable(testKey, normOverrides({ [testKey]: own })).map((r) => ({ ...r })),
    custom: own.length > 0,
    canEdit: mayHave(a, "settings.tenant.edit"),
  };
}

/** The norms for one test — the academy's own rows where set, else the coded reference. */
export const normTable = api(
  { expose: true, auth: true, method: "GET", path: "/development/norms/:testKey" },
  async ({ testKey }: { testKey: string }): Promise<NormTableViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isPerformanceTestKey(testKey))
        throw coded.notFound("development_test_not_found", "test not found");
      const orm = await getOrm();
      const own = await withTenant(
        orm,
        a,
        async (em) => (await em.findOne(DevSettingsRow, {}))?.normTables?.[testKey] ?? [],
      );
      return normTableView(a, testKey, own);
    }),
);

interface SaveNormTableRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  testKey: string;
  /** The rows that differ from the coded norms; empty resets the test to the coded norms. */
  rows: NormRowWire[];
}

/**
 * Owners and admins (`settings.tenant.edit`) replace a test's norm rows with the academy's own.
 * Percentiles and bands everywhere (test boards, PB suggestions, pathways) follow at once;
 * stored results are never rewritten.
 */
export const saveNormTable = api(
  { expose: true, auth: true, method: "PUT", path: "/development/norms/:testKey" },
  async (req: SaveNormTableRequest): Promise<NormTableViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", null);
      const testKey = req.testKey;
      if (!isPerformanceTestKey(testKey))
        throw coded.notFound("development_test_not_found", "test not found");
      const rows: NormRow[] = req.rows.map((r) => ({
        testKey,
        gender: r.gender as NormRow["gender"],
        age: r.age,
        p10: r.p10,
        p25: r.p25,
        p50: r.p50,
        p75: r.p75,
        p90: r.p90,
      }));
      if (req.rows.some((r) => r.testKey !== testKey))
        throw coded.invalidArgument(
          "development_every_row_must_belong_to_this_test",
          "Every row must belong to this test",
        );
      const why = validateNormRows(testKey, rows);
      if (why) throw coded.invalidArgument("development_api_tests_invalid_input", why);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveNormTable",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const before = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(DevSettingsRow, {});
            const prev = row?.normTables?.[testKey]?.length ?? 0;
            const next = { ...row?.normTables };
            if (rows.length) next[testKey] = rows;
            else delete next[testKey];
            if (row) {
              row.normTables = next;
              row.updatedAt = new Date();
            } else
              em.create(DevSettingsRow, {
                tenantId: a.tenantID as never,
                goalLimit: GOAL_LIMIT_DEFAULT,
                normTables: next,
                updatedAt: new Date(),
              });
            await em.flush();
            return prev;
          });
          await recordAudit(a, a.tenantID, {
            action: "norm_table.updated",
            scopePath: rootOf(a),
            target: {
              type: "settings",
              id: `norms:${testKey}`,
              label: PERFORMANCE_TESTS[testKey].label,
            },
            changes: [{ field: "customRows", before, after: rows.length, class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          return normTableView(a, testKey, rows);
        },
      );
    }),
);

/**
 * The card-suggestion queue (PBs, gala times, wearable data). Staff only — families never
 * see drafts. Pending first, newest first.
 */
export const pbSuggestions = api(
  { expose: true, auth: true, method: "GET", path: "/development/suggestions" },
  async (req: {
    status?: Query<"status">;
    athleteId?: Query<"athleteId">;
  }): Promise<{ suggestions: PbSuggestionViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isStaffView(a)) return { suggestions: [] };
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        // An unknown or other-tenant athlete is not_found, never an empty queue.
        if (req.athleteId) await visibleAthleteOr404(em, await loadViewer(em, a), req.athleteId);
        const where: Record<string, unknown> = {};
        if (req.status) where.status = req.status;
        if (req.athleteId) where.athleteId = req.athleteId;
        const rows = await em.find(SuggestionRow, where, {
          orderBy: { createdAt: "desc" },
          limit: 500,
        });
        const teams = await teamsById(
          em,
          rows.map((s) => s.teamId),
        );
        const visible = rows
          .filter((s) => {
            const t = teams.get(s.teamId);
            return !!t && canReadTeam(a, t);
          })
          .sort(
            (x, y) =>
              Number(y.status === "pending") - Number(x.status === "pending") ||
              y.createdAt.getTime() - x.createdAt.getTime(),
          );
        return { suggestions: await suggestionViews(em, a, visible) };
      });
    }),
);

interface DecideSuggestionRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  suggestionId: string;
  decision: "approve" | "reject";
  note?: string;
}

/**
 * The coach's decision. Approval never writes the rating: it pre-fills the next assessment
 * (`suggested` on the card), and saving that assessment applies it. `aborted` when the card
 * moved since the suggestion was made; a rejection needs a note.
 */
export const decidePbSuggestion = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/development/suggestions/:suggestionId/decision",
  },
  async (req: DecideSuggestionRequest): Promise<PbSuggestionViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "decidePbSuggestion",
          key: req.idempotencyKey,
        },
        async () => {
          if (req.decision !== "approve" && req.decision !== "reject")
            throw coded.invalidArgument(
              "development_decision_is_approve_reject",
              "decision is approve | reject",
            );
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const s = await em.findOne(SuggestionRow, { id: req.suggestionId as never });
            const team = s
              ? await em.findOne(
                  DevTeamRow,
                  { id: s.teamId as never },
                  { filters: { scope: false } },
                )
              : null;
            if (!s || !team || !canReadTeam(a, team))
              throw coded.notFound("development_suggestion_not_found", "suggestion not found");
            if (s.status !== "pending")
              throw coded.failedPrecondition(
                "development_this_suggestion_was_already",
                `This suggestion was already ${s.status}`,
              );
            if (!canOnTeam(a, "development.pb.approve", team))
              throw coded.permissionDenied(
                "development_only_athlete_s_coach_can_approve",
                "Only the athlete's coach can approve suggestions into the card",
              );
            if (req.decision === "reject" && !req.note?.trim())
              throw coded.invalidArgument(
                "development_say_why_you_re_rejecting_it",
                "Say why you're rejecting it",
              );
            if (req.decision === "approve") {
              const ens = await activeEnrollments(em, [s.athleteId]);
              if (!ens.some((e) => e.id === s.enrollmentId))
                throw coded.failedPrecondition(
                  "development_athlete_is_no_longer_in_this",
                  "The athlete is no longer in this team",
                );
              const card = await cardOf(em, s.enrollmentId);
              if (numericValue(card?.values ?? {}, s.attribute) !== (s.fromValue ?? null))
                throw coded.aborted(
                  "development_card_changed_since_this_suggestion_was",
                  "The card changed since this suggestion was made — reload and review again",
                );
            }
            s.status = req.decision === "approve" ? "approved" : "rejected";
            s.decidedBy = a.userID as never;
            s.decidedByName = a.displayName;
            s.decidedAt = new Date();
            s.note = req.note?.trim() || null;
            await em.flush();
            return { view: (await suggestionViews(em, a, [s]))[0]!, scopePath: team.scopePath };
          });
          await recordAudit(a, a.tenantID, {
            action: "pb_suggestion.decided",
            scopePath: out.scopePath,
            target: {
              type: "pb_suggestion",
              id: out.view.id,
              label: out.view.athleteName,
              athleteId: out.view.athleteId,
            },
            changes: [
              { field: "status", before: "pending", after: out.view.status, class: "internal" },
            ],
            reason: out.view.note,
            idempotencyKey: req.idempotencyKey,
          });
          return out.view;
        },
      );
    }),
);

// --- wearable (Footbar) suggestions: the coach's review queue ------------------------------------

export interface WearableSuggestionViewWire {
  id: string;
  athleteId: string;
  enrollmentId: string;
  provider: "footbar";
  attribute: string;
  from: number;
  to: number;
  evidence: {
    sessions: number;
    basis: string;
    metric: "max_sprint_speed" | "acceleration" | "max_shot_speed" | "shot_volume";
    value: number;
  }[];
  status: string;
  createdAt: string;
  /** The deciding user (usr_…); null while pending. */
  decidedBy: string | null;
  decidedAt: string | null;
  note: string | null;
  athleteName: string;
  teamName: string;
  attributeLabel: string;
  canDecide: boolean;
}

/**
 * `GET /development/wearable-suggestions` — measured-data suggestions (Footbar) for the
 * athletes' coaches and console staff; families never see drafts. Pending first, newest first.
 * Decisions go through `PUT /development/suggestions/:id/decision` (one queue, one rule).
 */
export const wearableSuggestions = api(
  { expose: true, auth: true, method: "GET", path: "/development/wearable-suggestions" },
  async (req: {
    status?: Query<"status">;
    athleteId?: Query<"athleteId">;
    suggestionId?: Query<"suggestionId">;
  }): Promise<{ suggestions: WearableSuggestionViewWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isStaffView(a)) return { suggestions: [] };
      return withTenant(await getOrm(), a, async (em) => {
        if (req.athleteId) await visibleAthleteOr404(em, await loadViewer(em, a), req.athleteId);
        const where: Record<string, unknown> = { source: "wearable" };
        if (req.status) where.status = req.status;
        if (req.athleteId) where.athleteId = req.athleteId;
        if (req.suggestionId) where.id = req.suggestionId;
        const rows = await em.find(SuggestionRow, where, {
          orderBy: { createdAt: "desc" },
          limit: 500,
        });
        const teams = await teamsById(
          em,
          rows.map((s) => s.teamId),
        );
        const athletes = await athletesById(
          em,
          rows.map((s) => s.athleteId),
        );
        return {
          suggestions: rows
            .flatMap((s): WearableSuggestionViewWire[] => {
              const team = teams.get(s.teamId);
              if (!team || !canReadTeam(a, team)) return [];
              const athlete = athletes.get(s.athleteId);
              return [
                {
                  id: s.id,
                  athleteId: s.athleteId,
                  enrollmentId: s.enrollmentId,
                  provider: "footbar",
                  attribute: s.attribute,
                  from: s.fromValue ?? 0,
                  to: s.toValue,
                  evidence: (s.evidence ?? []).map((e) => ({ ...e })),
                  status: s.status,
                  createdAt: s.createdAt.toISOString(),
                  decidedBy: s.decidedBy ?? null,
                  decidedAt: s.decidedAt?.toISOString() ?? null,
                  note: s.note ?? null,
                  athleteName: athlete ? nameOf(athlete) : "Unknown",
                  teamName: team.name,
                  attributeLabel: attributeLabel(team.sportKey, s.attribute),
                  canDecide: s.status === "pending" && canOnTeam(a, "development.pb.approve", team),
                },
              ];
            })
            .sort(
              (x, y) =>
                Number(y.status === "pending") - Number(x.status === "pending") ||
                y.createdAt.localeCompare(x.createdAt),
            ),
        };
      });
    }),
);

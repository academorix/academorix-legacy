/**
 * Fixture module: Development — performance tests (batteries, bulk results, norms, trends,
 * PB → player-card suggestions), pathways & scouting, awards & certificates.
 *
 * Rules enforced here are the service's rules:
 *  - results are recorded by the team's coaches or staff holding `development.tests.record`;
 *  - a PB proposes a card change; only the athlete's coach (or an admin with
 *    `development.pb.approve`) decides, and approval aborts if the card moved meanwhile;
 *  - scouting notes follow `canReadScoutingNote` and never reach athletes or guardians;
 *  - a minor's certificate is shared only with photo consent, first name only.
 */
import {
  ageOn,
  awardPeriodOf,
  batteryFor,
  buildCertificate,
  canReadScoutingNote,
  canReadWatchList,
  cardProposalForPb,
  certificateShareDecision,
  checkAwardIssue,
  checkTrialInvite,
  detectPersonalBests,
  effectiveConsents,
  evaluatePromotion,
  formatTestValue,
  GOAL_AWARD_TEMPLATE_NAME,
  isPerformanceTestKey,
  NORM_SOURCE,
  normFor,
  normTable,
  overallRating,
  PERFORMANCE_TESTS,
  performanceTest,
  rateAgainstNorm,
  roundTestValue,
  sameSubject,
  shareableCertificate,
  sport,
  trendOf,
  validateAwardTemplate,
  validatePathway,
  validateScoutingNote,
  validateTestValue,
  type Award,
  type AwardTemplate,
  type Enrollment,
  type Id,
  type Iso,
  type NormRow,
  type Pathway,
  type PerformanceTestDef,
  type PerformanceTestKey,
  type Prospect,
  type ScoutingNote,
  type ScoutingSubject,
  type ScoutingViewer,
  type SuggestionStatus,
  type Team,
  type User,
  type WatchList,
} from "@academorix/domain";
import { isTeamScopedConsoleRole, roleCan } from "@academorix/iam";

import type { AcademorixClient, TeamRef } from "../client";
import type {
  AthletePerformance,
  AwardShare,
  AwardTemplateView,
  AwardView,
  DevelopmentApi,
  PathwayBoard,
  PathwayView,
  PbSuggestionView,
  PromotionCandidate,
  ProspectView,
  RecordedPersonalBest,
  ScoutingNoteView,
  ScoutingSubjectView,
  TestResultView,
  TestSessionDetail,
  TeamTestCell,
  TestSessionRow,
  WatchListView,
} from "../development";
import { ApiError } from "../errors";
import { auditSnapshot, type RecordAudit } from "./audit";
import type { World } from "./world";

export interface DevelopmentModuleDeps {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  recordAudit?: RecordAudit;
  teamRef: (t: Team) => TeamRef;
  teamOr404: (id: string) => Team;
  userName: (id: string) => string;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  activeEnrollments: (athleteId: string) => Enrollment[];
  rosterIds: (teamId: string) => string[];
  attendanceRate: (athleteId: string) => number | null;
  /** Late-bound client: promotions open a transfer, trial invites create a CRM lead. */
  client: () => AcademorixClient;
}

type DevelopmentMethods = { [K in keyof DevelopmentApi]: AcademorixClient[K] };

interface SessionRec {
  id: Id<"testSession">;
  teamId: Id<"team">;
  title: string;
  testedOn: string;
  createdBy: Id<"user">;
  testKeys: string[];
}

interface ResultRec {
  id: Id<"testResult">;
  sessionId: Id<"testSession">;
  athleteId: Id<"athlete">;
  testKey: string;
  value: number;
  recordedAt: Iso;
  pb: boolean;
  baseline: boolean;
  improvement: number | null;
}

interface PbSuggestionRec {
  id: Id<"suggestion">;
  athleteId: Id<"athlete">;
  enrollmentId: Id<"enrollment">;
  teamId: Id<"team">;
  testKey: string;
  value: number;
  attribute: string;
  from: number | null;
  to: number;
  basis: string;
  source: "test" | "gala";
  status: SuggestionStatus;
  createdAt: Iso;
  decidedBy: Id<"user"> | null;
  decidedAt: Iso | null;
  note: string | null;
}

interface InviteRec {
  invitedAt: Iso;
  trialOn: string | null;
  leadId: string | null;
}

const DAY = 86_400_000;

/** Deterministic PRNG (mulberry32) seeded from a string. */
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  let a = (h << 13) | (h >>> 19);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The value at a performance percentile (inverse of `percentileFor`, same anchors). */
function valueAtPercentile(row: NormRow, p: number): number {
  const anchors: [number, number][] = [
    [10, row.p10],
    [25, row.p25],
    [50, row.p50],
    [75, row.p75],
    [90, row.p90],
  ];
  let i = 0;
  while (i < anchors.length - 2 && p > anchors[i + 1]![0]) i++;
  const [p0, v0] = anchors[i]!;
  const [p1, v1] = anchors[i + 1]!;
  return v0 + ((p - p0) / (p1 - p0)) * (v1 - v0);
}

export function developmentModule(deps: DevelopmentModuleDeps) {
  const { world, now, currentUser, run, idempotent } = deps;
  const audit = (input: Parameters<RecordAudit>[0]) => void deps.recordAudit?.(input);

  const sessions: SessionRec[] = [];
  const results: ResultRec[] = [];
  const suggestions: PbSuggestionRec[] = [];
  const pathways: Pathway[] = [];
  const recommendations = new Set<string>();
  const prospects: Prospect[] = [];
  const notes: ScoutingNote[] = [];
  const watchLists: WatchList[] = [];
  const invites = new Map<string, InviteRec>();
  const templates: AwardTemplate[] = [];
  const awards: Award[] = [];
  let seq = 0;
  const nextId = <P extends string>(prefix: P) => `${prefix}_${String(++seq).padStart(4, "0")}`;

  // --- who may do what --------------------------------------------------------------------
  // A team-scoped console role (coach) sees their teams through `coaches`, not everything.
  const consoleRole = (u: User) => {
    const r = world.consoleRoles.get(u.id) ?? null;
    return isTeamScopedConsoleRole(r) ? null : r;
  };
  const staffOf = (u: User) => world.staff.find((s) => s.userId === u.id) ?? null;
  const isStaff = (u: User) => consoleRole(u) !== null || staffOf(u) !== null;
  const coaches = (u: User, teamId: string) => deps.coachedTeamIds(u).has(teamId);
  const coachesAthlete = (u: User, athleteId: string) =>
    deps.activeEnrollments(athleteId).some((e) => coaches(u, e.teamId));
  const canRecordFor = (u: User, teamId: string) =>
    coaches(u, teamId) || roleCan(consoleRole(u), "development.tests.record");
  const canReadTeam = (u: User, teamId: string) => coaches(u, teamId) || consoleRole(u) !== null;
  const canSeeAthlete = (u: User, athleteId: string) =>
    consoleRole(u) !== null ||
    coachesAthlete(u, athleteId) ||
    deps.childIds(u).has(athleteId) ||
    deps.selfAthleteId(u) === athleteId;
  const canDecidePb = (u: User, s: PbSuggestionRec) =>
    s.status === "pending" &&
    (coaches(u, s.teamId) || roleCan(consoleRole(u), "development.pb.approve"));
  const canManagePathways = (u: User) => roleCan(consoleRole(u), "development.pathways.manage");
  const scoutingViewer = (u: User): ScoutingViewer | null => {
    const staff = staffOf(u);
    const role = consoleRole(u);
    if (!staff && !role) return null;
    return {
      userId: u.id,
      canReadShared: !!staff || roleCan(role, "scouting.read"),
      isPanel: staff?.title === "head_coach" || roleCan(role, "scouting.panel"),
    };
  };
  const canWriteScouting = (u: User) => !!staffOf(u) || roleCan(consoleRole(u), "scouting.write");
  const requireScouting = (u: User): ScoutingViewer => {
    const v = scoutingViewer(u);
    if (!v || !v.canReadShared)
      throw new ApiError(
        "permission_denied",
        "Scouting is restricted to coaching staff with scouting access",
      );
    return v;
  };
  const canIssueAward = (u: User, athleteId: string) =>
    coachesAthlete(u, athleteId) || roleCan(consoleRole(u), "awards.issue");
  const canManageAwards = (u: User) => roleCan(consoleRole(u), "awards.manage");

  const athleteOr404 = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    if (!a) throw new ApiError("not_found", "Athlete not found");
    return a;
  };
  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };
  const bad = (message: string, details?: Record<string, string>) =>
    new ApiError(
      "invalid_argument",
      message,
      Object.entries(details ?? {}).map(([field, m]) => ({ field, message: m })),
    );
  const today = () => now().toISOString().slice(0, 10);

  // --- performance tests --------------------------------------------------------------------
  const batteryOf = (team: Team): PerformanceTestDef[] =>
    batteryFor(sport(team.sportKey).performance, team.ageGroup).map((k) => PERFORMANCE_TESTS[k]);

  const resultView = (r: ResultRec): TestResultView => {
    const a = world.athletes.find((x) => x.id === r.athleteId);
    const test = performanceTest(r.testKey);
    const norm =
      a && isPerformanceTestKey(r.testKey)
        ? rateAgainstNorm(
            r.testKey,
            a.gender,
            ageOn(a.dateOfBirth, new Date(r.recordedAt)),
            r.value,
          )
        : null;
    return {
      id: r.id,
      sessionId: r.sessionId,
      athleteId: r.athleteId,
      athleteName: athleteName(r.athleteId),
      testKey: r.testKey,
      value: r.value,
      formatted: formatTestValue(test, r.value),
      recordedAt: r.recordedAt,
      percentile: norm?.percentile ?? null,
      band: norm?.band ?? null,
      pb: r.pb,
      baseline: r.baseline,
      improvement: r.improvement,
    };
  };

  const sessionRow = (s: SessionRec): TestSessionRow => {
    const rs = results.filter((r) => r.sessionId === s.id);
    return {
      id: s.id,
      team: deps.teamRef(deps.teamOr404(s.teamId)),
      title: s.title,
      testedOn: s.testedOn,
      testKeys: s.testKeys,
      athletes: new Set(rs.map((r) => r.athleteId)).size,
      resultCount: rs.length,
      personalBests: rs.filter((r) => r.pb).length,
      recordedByName: deps.userName(s.createdBy),
    };
  };

  const rosterRows = (teamId: string) =>
    deps
      .rosterIds(teamId)
      .map((id) => athleteOr404(id))
      .filter((a) => a.status !== "archived")
      .map((a) => ({
        athleteId: a.id,
        name: `${a.firstName} ${a.lastName}`,
        gender: a.gender,
        age: ageOn(a.dateOfBirth, now()),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

  const sessionDetail = (u: User | null, s: SessionRec): TestSessionDetail => {
    const team = deps.teamOr404(s.teamId);
    const battery = batteryOf(team);
    const keys = new Set([...battery.map((t) => t.key), ...s.testKeys]);
    return {
      ...sessionRow(s),
      tests: [...keys].map((k) => performanceTest(k)),
      roster: rosterRows(s.teamId),
      results: results.filter((r) => r.sessionId === s.id).map(resultView),
      canRecord: u ? canRecordFor(u, s.teamId) : false,
    };
  };

  /**
   * The one write path for results (bulk entry, gala times, seeding): validates every row,
   * detects PBs against the athlete's earlier results, stores them and queues card
   * suggestions for non-baseline PBs.
   */
  function storeResults(input: {
    session: SessionRec;
    team: Team;
    rows: readonly { athleteId: string; testKey: string; value: number }[];
    recordedAt: Iso;
    source: "test" | "gala";
    suggest: boolean;
  }): { personalBests: RecordedPersonalBest[]; suggestions: number } {
    const roster = new Set(deps.rosterIds(input.team.id));
    const errors: Record<string, string> = {};
    input.rows.forEach((row, i) => {
      if (!isPerformanceTestKey(row.testKey))
        errors[`results.${i}.testKey`] = `Unknown test "${row.testKey}"`;
      else {
        const why = validateTestValue(PERFORMANCE_TESTS[row.testKey], row.value);
        if (why) errors[`results.${i}.value`] = why;
      }
      if (!roster.has(row.athleteId))
        errors[`results.${i}.athleteId`] = "This athlete isn't on the team";
    });
    if (Object.keys(errors).length) throw bad(Object.values(errors)[0]!, errors);

    const byAthlete = new Map<string, { testKey: string; value: number }[]>();
    for (const r of input.rows) {
      const test = performanceTest(r.testKey);
      byAthlete.set(r.athleteId, [
        ...(byAthlete.get(r.athleteId) ?? []),
        { testKey: r.testKey, value: roundTestValue(test, r.value) },
      ]);
    }
    const pbsOut: RecordedPersonalBest[] = [];
    let queued = 0;
    for (const [athleteId, rows] of byAthlete) {
      const athlete = athleteOr404(athleteId);
      const history = results
        .filter((r) => r.athleteId === athleteId)
        .map((r) => ({ testKey: r.testKey, value: r.value, recordedAt: r.recordedAt }));
      const pbs = detectPersonalBests(history, rows);
      const flagged = new Set<string>();
      for (const row of rows) {
        const pb = pbs.find(
          (p) => p.testKey === row.testKey && p.value === row.value && !flagged.has(p.testKey),
        );
        if (pb) flagged.add(pb.testKey);
        results.push({
          id: nextId("tsr") as Id<"testResult">,
          sessionId: input.session.id,
          athleteId: athlete.id,
          testKey: row.testKey,
          value: row.value,
          recordedAt: input.recordedAt,
          pb: !!pb && !pb.baseline,
          baseline: !!pb?.baseline,
          improvement: pb?.improvement ?? null,
        });
      }
      for (const pb of pbs.filter((p) => !p.baseline)) {
        const test = performanceTest(pb.testKey);
        pbsOut.push({
          athleteId: athlete.id,
          athleteName: athleteName(athlete.id),
          testKey: pb.testKey,
          value: pb.value,
          formatted: formatTestValue(test, pb.value),
          previous: pb.previous,
          improvement: pb.improvement,
        });
        if (!input.suggest) continue;
        const en = deps.activeEnrollments(athlete.id).find((e) => e.teamId === input.team.id);
        if (!en) continue;
        const norm = isPerformanceTestKey(pb.testKey)
          ? rateAgainstNorm(
              pb.testKey,
              athlete.gender,
              ageOn(athlete.dateOfBirth, new Date(input.recordedAt)),
              pb.value,
            )
          : null;
        const basis = `New PB ${formatTestValue(test, pb.value)}${
          pb.previous !== null ? ` (was ${formatTestValue(test, pb.previous)})` : ""
        }${norm ? ` · P${norm.percentile} for age` : ""}`;
        const proposal = cardProposalForPb({
          sportKey: en.sportKey,
          testKey: pb.testKey,
          value: pb.value,
          percentile: norm?.percentile ?? null,
          attributes: en.attributes,
          attributeDefs: sport(en.sportKey).attributeSet.attributes,
          basis,
        });
        if (!proposal) continue;
        // A newer PB supersedes an older pending suggestion for the same attribute.
        for (const old of suggestions)
          if (
            old.enrollmentId === en.id &&
            old.attribute === proposal.attribute &&
            old.status === "pending"
          )
            Object.assign(old, {
              status: "rejected",
              note: "Superseded by a newer personal best",
              decidedAt: input.recordedAt,
            });
        suggestions.push({
          id: nextId("sug_pb") as Id<"suggestion">,
          athleteId: athlete.id,
          enrollmentId: en.id,
          teamId: input.team.id,
          testKey: pb.testKey,
          value: pb.value,
          attribute: proposal.attribute,
          from: proposal.from,
          to: proposal.to,
          basis: proposal.basis,
          source: input.source,
          status: "pending",
          createdAt: input.recordedAt,
          decidedBy: null,
          decidedAt: null,
          note: null,
        });
        queued++;
      }
    }
    for (const r of input.rows)
      if (!input.session.testKeys.includes(r.testKey)) input.session.testKeys.push(r.testKey);
    return { personalBests: pbsOut, suggestions: queued };
  }

  const suggestionView = (u: User, s: PbSuggestionRec): PbSuggestionView => {
    const test = performanceTest(s.testKey);
    const def = sport(deps.teamOr404(s.teamId).sportKey).attributeSet.attributes.find(
      (d) => d.key === s.attribute,
    );
    return {
      id: s.id,
      athleteId: s.athleteId,
      athleteName: athleteName(s.athleteId),
      team: deps.teamRef(deps.teamOr404(s.teamId)),
      enrollmentId: s.enrollmentId,
      testKey: s.testKey,
      testLabel: test.label,
      value: s.value,
      formattedValue: formatTestValue(test, s.value),
      attribute: s.attribute,
      attributeLabel: def?.label ?? s.attribute,
      from: s.from,
      to: s.to,
      basis: s.basis,
      source: s.source,
      status: s.status,
      createdAt: s.createdAt,
      decidedByName: s.decidedBy ? deps.userName(s.decidedBy) : null,
      decidedAt: s.decidedAt,
      note: s.note,
      canDecide: canDecidePb(u, s),
    };
  };

  /** Gala times → the swimmer's performance-test history (called by the competition module). */
  function recordGalaTimes(input: {
    teamId: Id<"team">;
    title: string;
    date: Iso;
    rows: readonly { athleteId: Id<"athlete">; testKey: string; value: number }[];
    byUserId: Id<"user">;
  }): RecordedPersonalBest[] {
    if (input.rows.length === 0) return [];
    const team = deps.teamOr404(input.teamId);
    const session: SessionRec = {
      id: nextId("tss") as Id<"testSession">,
      teamId: team.id,
      title: input.title,
      testedOn: input.date.slice(0, 10),
      createdBy: input.byUserId,
      testKeys: [],
    };
    sessions.push(session);
    return storeResults({
      session,
      team,
      rows: input.rows,
      recordedAt: input.date,
      source: "gala",
      suggest: true,
    }).personalBests;
  }

  // --- pathways -------------------------------------------------------------------------------
  const pathwayView = (u: User, p: Pathway): PathwayView => ({
    ...p,
    stages: p.stages.map((s) => ({
      ...s,
      teams: s.teamIds.flatMap((id) => {
        const t = world.teams.find((x) => x.id === id);
        return t ? [deps.teamRef(t)] : [];
      }),
      athleteCount: s.teamIds.reduce((n, id) => n + deps.rosterIds(id).length, 0),
    })),
    canManage: canManagePathways(u),
  });

  const pathwayOr404 = (id: string) => {
    const p = pathways.find((x) => x.id === id);
    if (!p) throw new ApiError("not_found", "Pathway not found");
    return p;
  };

  const latestPercentiles = (athleteId: string): Record<string, number | null> => {
    const a = athleteOr404(athleteId);
    const out: Record<string, number | null> = {};
    const mine = results
      .filter((r) => r.athleteId === athleteId)
      .sort((x, y) => x.recordedAt.localeCompare(y.recordedAt));
    for (const r of mine) {
      if (!isPerformanceTestKey(r.testKey)) continue;
      out[r.testKey] =
        rateAgainstNorm(r.testKey, a.gender, ageOn(a.dateOfBirth, new Date(r.recordedAt)), r.value)
          ?.percentile ?? null;
    }
    return out;
  };

  const monthsSince = (date: string) =>
    Math.max(0, Math.floor((now().getTime() - Date.parse(`${date}T00:00:00Z`)) / (30.44 * DAY)));

  function pathwayBoard(u: User, p: Pathway): PathwayBoard {
    const candidates: PromotionCandidate[] = [];
    p.stages.forEach((stage, i) => {
      const next = p.stages[i + 1];
      if (!next) return;
      for (const teamId of stage.teamIds) {
        const team = world.teams.find((t) => t.id === teamId);
        if (!team) continue;
        for (const athleteId of deps.rosterIds(teamId)) {
          const a = athleteOr404(athleteId);
          if (a.status !== "active") continue;
          const en = deps.activeEnrollments(athleteId).find((e) => e.teamId === teamId)!;
          const recommended = recommendations.has(`${p.id}:${athleteId}`);
          const evaluation = evaluatePromotion(
            stage.criteria,
            {
              age: ageOn(a.dateOfBirth, now()),
              attendancePct: deps.attendanceRate(athleteId),
              monthsInStage: monthsSince(en.startedOn),
              percentiles: latestPercentiles(athleteId),
              overall: overallRating(en.sportKey, en.attributes),
              recommended,
            },
            (k) => (isPerformanceTestKey(k) ? PERFORMANCE_TESTS[k].label : k),
          );
          candidates.push({
            athleteId: a.id,
            athleteName: `${a.firstName} ${a.lastName}`,
            age: ageOn(a.dateOfBirth, now()),
            team: deps.teamRef(team),
            enrollmentId: en.id,
            fromStage: { key: stage.key, label: stage.label },
            toStage: {
              key: next.key,
              label: next.label,
              teams: next.teamIds.flatMap((id) => {
                const t = world.teams.find((x) => x.id === id);
                return t ? [deps.teamRef(t)] : [];
              }),
            },
            evaluation,
            recommended,
            pendingTransfer: world.transfers.some(
              (t) => t.athleteId === a.id && (t.status === "requested" || t.status === "approved"),
            ),
          });
        }
      }
    });
    candidates.sort(
      (x, y) =>
        Number(y.evaluation.eligible) - Number(x.evaluation.eligible) ||
        y.evaluation.metCount - x.evaluation.metCount ||
        x.athleteName.localeCompare(y.athleteName),
    );
    return { pathway: pathwayView(u, p), candidates, canPromote: canManagePathways(u) };
  }

  const requirePathwayReader = (u: User) => {
    if (!isStaff(u)) throw new ApiError("permission_denied", "Pathways are for academy staff");
  };

  // --- scouting ---------------------------------------------------------------------------------
  const subjectView = (subject: ScoutingSubject): ScoutingSubjectView => {
    if (subject.kind === "athlete") {
      const a = athleteOr404(subject.athleteId);
      const en = deps.activeEnrollments(a.id)[0];
      const team = en ? world.teams.find((t) => t.id === en.teamId) : null;
      return {
        subject,
        name: `${a.firstName} ${a.lastName}`,
        detail: team ? `${team.name} · ${sport(team.sportKey).name}` : "Academy athlete",
      };
    }
    const p = prospects.find((x) => x.id === subject.prospectId);
    if (!p) throw new ApiError("not_found", "Prospect not found");
    return {
      subject,
      name: `${p.firstName} ${p.lastName}`,
      detail: [
        p.currentClub ?? "No club",
        p.birthYear ? `b. ${p.birthYear}` : null,
        sport(p.sportKey).name,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  };

  const noteView = (u: User, n: ScoutingNote): ScoutingNoteView => ({
    id: n.id,
    subject: subjectView(n.subject),
    authorName: deps.userName(n.authorUserId),
    isMine: n.authorUserId === u.id,
    visibility: n.visibility,
    rating: n.rating,
    tags: n.tags,
    body: n.body,
    context: n.context,
    createdAt: n.createdAt,
  });

  const readableNotes = (viewer: ScoutingViewer) =>
    notes.filter((n) => canReadScoutingNote(n, viewer));
  const avgRating = (viewer: ScoutingViewer, subject: ScoutingSubject) => {
    const ns = readableNotes(viewer).filter((n) => sameSubject(n.subject, subject));
    return ns.length
      ? Math.round((ns.reduce((s, n) => s + n.rating, 0) / ns.length) * 10) / 10
      : null;
  };

  const leadHref = (leadId: string | null) => (leadId ? `/enrollment/leads/${leadId}` : null);
  const crmAvailable = () => typeof deps.client().createLead === "function";

  const prospectView = (viewer: ScoutingViewer, p: Prospect): ProspectView => {
    const subject: ScoutingSubject = { kind: "prospect", prospectId: p.id };
    const inv = invites.get(p.id) ?? null;
    return {
      ...p,
      age: p.birthYear ? now().getUTCFullYear() - p.birthYear : null,
      notes: readableNotes(viewer).filter((n) => sameSubject(n.subject, subject)).length,
      avgRating: avgRating(viewer, subject),
      watchLists: watchLists
        .filter(
          (w) =>
            canReadWatchList(w, viewer) && w.entries.some((e) => sameSubject(e.subject, subject)),
        )
        .map((w) => w.name),
      invite: inv ? { ...inv, leadHref: leadHref(inv.leadId) } : null,
    };
  };

  const watchListView = (viewer: ScoutingViewer, w: WatchList): WatchListView => ({
    id: w.id,
    name: w.name,
    sportKey: w.sportKey,
    visibility: w.visibility,
    ownerName: deps.userName(w.ownerUserId),
    isMine: w.ownerUserId === viewer.userId,
    entries: w.entries.map((e) => ({
      subject: subjectView(e.subject),
      addedAt: e.addedAt,
      addedByName: deps.userName(e.addedBy),
      note: e.note,
      avgRating: avgRating(viewer, e.subject),
    })),
  });

  const checkSubject = (subject: ScoutingSubject) => {
    if (subject.kind === "athlete") athleteOr404(subject.athleteId);
    else if (!prospects.some((p) => p.id === subject.prospectId))
      throw new ApiError("not_found", "Prospect not found");
  };

  // --- awards -----------------------------------------------------------------------------------
  const academyName = () => world.tenant.name;
  const photoConsent = (athleteId: string) =>
    effectiveConsents(world.guardians.filter((g) => g.athleteId === athleteId)).photo.granted;

  const canSeeAward = (u: User, a: Award) => canSeeAthlete(u, a.athleteId);

  const awardView = (u: User, a: Award): AwardView => {
    const t = templates.find((x) => x.id === a.templateId)!;
    const athlete = athleteOr404(a.athleteId);
    const certificate = buildCertificate({
      template: t,
      award: a,
      athlete,
      academyName: academyName(),
      issuedOn: new Date(a.issuedAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    });
    const decision = certificateShareDecision({
      age: ageOn(athlete.dateOfBirth, now()),
      guardianConsent: photoConsent(athlete.id),
    });
    return {
      ...a,
      templateName: t.name,
      kind: t.kind,
      athleteName: `${athlete.firstName} ${athlete.lastName}`,
      teamName: a.teamId ? (world.teams.find((x) => x.id === a.teamId)?.name ?? null) : null,
      issuedByName: deps.userName(a.issuedBy),
      certificate,
      share: {
        allowed: decision.allowed && a.revokedAt === null,
        minor: decision.minor,
        reason: a.revokedAt ? "This award was revoked" : decision.allowed ? null : decision.reason,
      },
      can: { revoke: a.revokedAt === null && canManageAwards(u) },
    };
  };

  const templateView = (t: AwardTemplate): AwardTemplateView => ({
    ...t,
    issuedCount: awards.filter((a) => a.templateId === t.id && a.revokedAt === null).length,
  });

  // --- seed -----------------------------------------------------------------------------------
  if (world.demo)
    (function seed() {
      const t0 = now().getTime();
      const dayIso = (d: number) => new Date(t0 + d * DAY).toISOString().slice(0, 10);
      const coachOf = (teamId: string): Id<"user"> => {
        const a = world.assignments.find(
          (x) => x.teamId === teamId && x.endedOn === null && x.role === "head_coach",
        );
        const s = a ? world.staff.find((x) => x.id === a.staffId) : null;
        return (s?.userId ?? "usr_reem") as Id<"user">;
      };
      const plan: { teamId: string; days: number[] }[] = [
        { teamId: "tea_u10", days: [-70, -35, -6] },
        { teamId: "tea_u12g", days: [-63, -9] },
        { teamId: "tea_swim", days: [-77, -42, -5] },
        { teamId: "tea_tennis", days: [-49, -12] },
      ];
      for (const { teamId, days } of plan) {
        const team = world.teams.find((t) => t.id === teamId);
        if (!team) continue;
        const battery = batteryFor(sport(team.sportKey).performance, team.ageGroup);
        days.forEach((d, k) => {
          const testedOn = dayIso(d);
          const session: SessionRec = {
            id: nextId("tss") as Id<"testSession">,
            teamId: team.id,
            title:
              k === 0
                ? "Pre-season testing"
                : k === days.length - 1
                  ? "Term 1 testing"
                  : "Mid-block retest",
            testedOn,
            createdBy: coachOf(team.id),
            testKeys: [],
          };
          sessions.push(session);
          const rows: { athleteId: string; testKey: string; value: number }[] = [];
          for (const athleteId of deps.rosterIds(team.id)) {
            const a = world.athletes.find((x) => x.id === athleteId);
            if (!a) continue;
            const r = rng(`${athleteId}:perf`);
            const ability = 18 + r() * 70;
            const en = deps.activeEnrollments(a.id).find((e) => e.teamId === team.id);
            const age = ageOn(a.dateOfBirth, new Date(`${testedOn}T12:00:00Z`));
            for (const key of battery as readonly PerformanceTestKey[]) {
              const test = PERFORMANCE_TESTS[key];
              // Absent on the day, now and then.
              const skip = rng(`${athleteId}:${key}:${k}`)() < 0.08;
              if (skip) continue;
              let value: number;
              const cardAttr = test.cardAttribute?.[team.sportKey];
              const cardValue = cardAttr && en ? en.attributes[cardAttr] : undefined;
              if (test.format === "swim_time" && typeof cardValue === "number") {
                // Swimmers track their card time: slower early on, a PB for some in the latest trial.
                const last = k === days.length - 1;
                const factor = last
                  ? r() < 0.55
                    ? 0.985 - r() * 0.01
                    : 1.004 + r() * 0.01
                  : 1.035 - k * 0.012;
                value = cardValue * factor;
              } else {
                const row = normFor(key, a.gender, age);
                const p = Math.max(3, Math.min(97, ability + k * (4 + r() * 5) + (r() - 0.5) * 8));
                value = valueAtPercentile(row, p);
                if (test.format === "swim_time" && key === "swim_100_free") value *= 1;
              }
              value = Math.min(test.max, Math.max(test.min, roundTestValue(test, value)));
              rows.push({ athleteId, testKey: key, value });
            }
          }
          storeResults({
            session,
            team,
            rows,
            recordedAt: `${testedOn}T16:00:00.000Z`,
            source: "test",
            suggest: k === days.length - 1,
          });
        });
      }
      // Keep the review queue short in the demo: a few pending per team, one decided.
      const pendingByTeam = new Map<string, number>();
      for (const s of suggestions) {
        if (s.status !== "pending") continue;
        const n = (pendingByTeam.get(s.teamId) ?? 0) + 1;
        pendingByTeam.set(s.teamId, n);
        if (n > 3 && !["ath_adam", "ath_zain", "ath_layla"].includes(s.athleteId)) {
          s.status = "rejected";
          s.note = "Reviewed at the team meeting — keep the current rating";
          s.decidedBy = coachOf(s.teamId);
          s.decidedAt = new Date(t0 - 3 * DAY).toISOString();
        }
      }

      // Pathways.
      const P = (id: string) => id as Id<"pathway">;
      pathways.push(
        {
          id: P("pwy_football_boys"),
          name: "Football — boys pathway",
          sportKey: "football",
          updatedAt: new Date(t0 - 30 * DAY).toISOString(),
          stages: [
            {
              key: "grassroots",
              label: "Grassroots",
              teamIds: [],
              criteria: { minAge: 6, minAttendancePct: 70 },
            },
            {
              key: "development",
              label: "Development squad",
              teamIds: ["tea_u10"],
              criteria: {
                minAge: 9,
                minMonthsInStage: 1,
                minAttendancePct: 75,
                tests: [
                  { testKey: "sprint_20m", minPercentile: 60 },
                  { testKey: "agility_505", minPercentile: 55 },
                ],
                minOverall: 65,
                coachRecommendation: true,
              },
            },
            { key: "elite", label: "Elite squad", teamIds: [], criteria: {} },
          ],
        },
        {
          id: P("pwy_swimming"),
          name: "Swimming — performance pathway",
          sportKey: "swimming",
          updatedAt: new Date(t0 - 20 * DAY).toISOString(),
          stages: [
            {
              key: "advanced",
              label: "Advanced squad",
              teamIds: ["tea_swim"],
              criteria: {
                minAge: 13,
                minAttendancePct: 80,
                tests: [{ testKey: "swim_50_free", minPercentile: 70 }],
                coachRecommendation: true,
              },
            },
            {
              key: "performance",
              label: "Performance squad (Riyadh)",
              teamIds: ["tea_riyadh_swim"],
              criteria: {},
            },
          ],
        },
      );
      recommendations.add("pwy_football_boys:ath_adam");
      recommendations.add("pwy_swimming:ath_zain");

      // Scouting.
      const PR = (id: string) => id as Id<"prospect">;
      const created = (d: number) => new Date(t0 + d * DAY).toISOString();
      prospects.push(
        {
          id: PR("psp_karim"),
          firstName: "Karim",
          lastName: "Nasser",
          birthYear: now().getUTCFullYear() - 9,
          sportKey: "football",
          currentClub: "Al Wasl Juniors",
          position: "FWD",
          contactName: "Rana Nasser",
          contactEmail: "rana.nasser@example.com",
          createdAt: created(-20),
          createdBy: "usr_omar",
        },
        {
          id: PR("psp_leo"),
          firstName: "Leo",
          lastName: "Martins",
          birthYear: now().getUTCFullYear() - 10,
          sportKey: "football",
          currentClub: "Marina Sharks",
          position: "MID",
          contactName: null,
          contactEmail: null,
          createdAt: created(-12),
          createdBy: "usr_omar",
        },
        {
          id: PR("psp_amira"),
          firstName: "Amira",
          lastName: "Saleh",
          birthYear: now().getUTCFullYear() - 13,
          sportKey: "swimming",
          currentClub: "Dubai Dolphins",
          position: "Freestyle",
          contactName: "Hisham Saleh",
          contactEmail: "h.saleh@example.com",
          createdAt: created(-9),
          createdBy: "usr_lina",
        },
      );
      const N = (id: string) => id as Id<"scoutingNote">;
      notes.push(
        {
          id: N("sct_0001"),
          subject: { kind: "prospect", prospectId: PR("psp_karim") },
          authorUserId: "usr_omar",
          visibility: "coaches",
          rating: 4,
          tags: ["pace", "finishing"],
          body: "Quick off the mark, two good finishes with his weaker foot. Drifts out of games when his team is under pressure.",
          context: "vs Al Wasl Juniors (league)",
          createdAt: created(-20),
        },
        {
          id: N("sct_0002"),
          subject: { kind: "prospect", prospectId: PR("psp_karim") },
          authorUserId: "usr_reem",
          visibility: "panel",
          rating: 5,
          tags: ["elite potential"],
          body: "Panel view: fast-track to a trial in October. Family has asked about the Development squad fee.",
          context: null,
          createdAt: created(-8),
        },
        {
          id: N("sct_0003"),
          subject: { kind: "prospect", prospectId: PR("psp_leo") },
          authorUserId: "usr_daniel",
          visibility: "private",
          rating: 3,
          tags: ["vision"],
          body: "Reads the game well; needs a second look before I share.",
          context: "Marina Sharks friendly",
          createdAt: created(-12),
        },
        {
          id: N("sct_0004"),
          subject: { kind: "athlete", athleteId: "ath_adam" },
          authorUserId: "usr_omar",
          visibility: "coaches",
          rating: 4,
          tags: ["captain", "leadership"],
          body: "Leads the group well, first to every drill. Sprint times up two sessions in a row — Elite squad candidate next season.",
          context: null,
          createdAt: created(-4),
        },
        {
          id: N("sct_0005"),
          subject: { kind: "prospect", prospectId: PR("psp_amira") },
          authorUserId: "usr_lina",
          visibility: "coaches",
          rating: 4,
          tags: ["freestyle", "turns"],
          body: "Strong underwater work off the walls. 50 free in the low 30s at the Dubai Junior Gala.",
          context: "Dubai Junior Gala",
          createdAt: created(-9),
        },
      );
      watchLists.push(
        {
          id: "wtl_u10" as Id<"watchList">,
          name: "U10 targets",
          sportKey: "football",
          ownerUserId: "usr_omar",
          visibility: "coaches",
          updatedAt: created(-4),
          entries: [
            {
              subject: { kind: "prospect", prospectId: PR("psp_karim") },
              addedBy: "usr_omar",
              addedAt: created(-20),
              note: "Trial in October",
            },
            {
              subject: { kind: "prospect", prospectId: PR("psp_leo") },
              addedBy: "usr_omar",
              addedAt: created(-12),
              note: null,
            },
            {
              subject: { kind: "athlete", athleteId: "ath_adam" },
              addedBy: "usr_omar",
              addedAt: created(-4),
              note: "Elite squad next season?",
            },
          ],
        },
        {
          id: "wtl_daniel" as Id<"watchList">,
          name: "My shortlist",
          sportKey: null,
          ownerUserId: "usr_daniel",
          visibility: "private",
          updatedAt: created(-12),
          entries: [
            {
              subject: { kind: "prospect", prospectId: PR("psp_leo") },
              addedBy: "usr_daniel",
              addedAt: created(-12),
              note: null,
            },
          ],
        },
      );

      // Awards.
      const T = (id: string) => id as Id<"awardTemplate">;
      const beltOptions = sport("karate").attributeSet.attributes.find((a) => a.key === "belt")
        ?.options ?? ["White", "Yellow"];
      const at = created(-60);
      templates.push(
        {
          id: T("awt_potm"),
          kind: "player_of_month",
          name: "Player of the month",
          description: "One per team each month, chosen by the coaches.",
          sportKey: null,
          levels: [],
          oncePerPeriod: true,
          certificate: {
            title: "{award}",
            body: "Awarded to {name} for {period}, for effort, attitude and outstanding play at {academy}.",
            accent: "gold",
          },
          active: true,
          updatedAt: at,
        },
        {
          id: T("awt_belt"),
          kind: "belt_grading",
          name: "Belt grading",
          description: "Issued after a passed grading; levels follow the karate belt order.",
          sportKey: "karate",
          levels: beltOptions,
          oncePerPeriod: false,
          certificate: {
            title: "{level} belt",
            body: "{name} has successfully graded to {level} belt at {academy} on {date}.",
            accent: "navy",
          },
          active: true,
          updatedAt: at,
        },
        {
          id: T("awt_swim_level"),
          kind: "swim_level",
          name: "Swim level",
          description: "Learn-to-swim and squad levels 1–8.",
          sportKey: "swimming",
          levels: [
            "Level 1",
            "Level 2",
            "Level 3",
            "Level 4",
            "Level 5",
            "Level 6",
            "Level 7",
            "Level 8",
          ],
          oncePerPeriod: false,
          certificate: {
            title: "Swim {level}",
            body: "{name} has completed {level} of the {academy} swimming programme.",
            accent: "silver",
          },
          active: true,
          updatedAt: at,
        },
        {
          id: T("awt_50_sessions"),
          kind: "milestone",
          name: "50 sessions",
          description: "Attendance milestone.",
          sportKey: null,
          levels: [],
          oncePerPeriod: false,
          certificate: {
            title: "50 sessions",
            body: "Congratulations {name} on your 50th session with {academy}!",
            accent: "bronze",
          },
          active: true,
          updatedAt: at,
        },
      );
      const lastMonth = awardPeriodOf(new Date(t0 - 30 * DAY).toISOString());
      const give = (
        id: string,
        templateId: string,
        athleteId: string,
        teamId: string | null,
        level: string | null,
        period: string | null,
        d: number,
        by: string,
        reason: string | null,
      ) =>
        awards.push({
          id: id as Id<"award">,
          templateId: T(templateId),
          athleteId: athleteId as Id<"athlete">,
          teamId: teamId as Id<"team"> | null,
          level,
          period,
          reason,
          issuedAt: created(d),
          issuedBy: by as Id<"user">,
          revokedAt: null,
          revokedReason: null,
        });
      give(
        "awd_0001",
        "awt_potm",
        "ath_adam",
        "tea_u10",
        null,
        lastMonth,
        -26,
        "usr_omar",
        "Captained the side through three wins in a row.",
      );
      give(
        "awd_0002",
        "awt_swim_level",
        "ath_zain",
        "tea_swim",
        "Level 6",
        null,
        -40,
        "usr_lina",
        null,
      );
      give(
        "awd_0003",
        "awt_swim_level",
        "ath_layla",
        "tea_swim",
        "Level 5",
        null,
        -18,
        "usr_lina",
        null,
      );
      give(
        "awd_0004",
        "awt_50_sessions",
        "ath_yousef",
        "tea_tennis",
        null,
        null,
        -10,
        "usr_reem",
        null,
      );
    })();

  // --- the API --------------------------------------------------------------------------------
  const methods: DevelopmentMethods = {
    testBattery: (teamId) =>
      run(() => {
        const u = currentUser();
        if (!canReadTeam(u, teamId)) throw new ApiError("not_found", "Team not found");
        const team = deps.teamOr404(teamId);
        return { team: deps.teamRef(team), age: null, tests: batteryOf(team) };
      }),

    testSessions: (q = {}) =>
      run(() => {
        const u = currentUser();
        return sessions
          .filter((s) => canReadTeam(u, s.teamId) && (!q.teamId || s.teamId === q.teamId))
          .sort((a, b) => b.testedOn.localeCompare(a.testedOn))
          .map(sessionRow);
      }),

    testSession: (id) =>
      run(() => {
        const u = currentUser();
        const s = sessions.find((x) => x.id === id);
        if (!s || !canReadTeam(u, s.teamId)) throw new ApiError("not_found", "Session not found");
        return sessionDetail(u, s);
      }),

    recordTestResults: (input) =>
      idempotent("recordTestResults", input.idempotencyKey, () => {
        const u = currentUser();
        const team = deps.teamOr404(input.teamId);
        if (!canReadTeam(u, team.id)) throw new ApiError("not_found", "Team not found");
        if (!canRecordFor(u, team.id))
          throw new ApiError(
            "permission_denied",
            "Only the team's coaches or academy admins can record results",
          );
        if (input.results.length === 0) throw bad("Enter at least one result");
        if (input.results.length > 500) throw bad("At most 500 results at a time");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(input.testedOn) || input.testedOn > today())
          throw bad("The test date can't be in the future", {
            testedOn: "Pick today or an earlier date",
          });
        let session: SessionRec;
        if (input.sessionId) {
          const s = sessions.find((x) => x.id === input.sessionId);
          if (!s || s.teamId !== team.id) throw new ApiError("not_found", "Session not found");
          session = s;
        } else {
          session = {
            id: nextId("tss") as Id<"testSession">,
            teamId: team.id,
            title: input.title?.trim() || "Testing session",
            testedOn: input.testedOn,
            createdBy: u.id,
            testKeys: [],
          };
        }
        // Validate before creating the session so a bad grid leaves nothing behind.
        const isNew = !input.sessionId;
        if (isNew) sessions.push(session);
        let outcome: ReturnType<typeof storeResults>;
        try {
          outcome = storeResults({
            session,
            team,
            rows: input.results,
            recordedAt: new Date(
              `${input.testedOn}T${now().toISOString().slice(11)}`,
            ).toISOString(),
            source: "test",
            suggest: true,
          });
        } catch (e) {
          if (isNew) sessions.splice(sessions.indexOf(session), 1);
          throw e;
        }
        audit({
          action: "test_session.recorded",
          target: {
            type: "test_session",
            id: session.id,
            label: `${team.name} · ${session.title}`,
          },
          before: null,
          after: { results: input.results.length, personalBests: outcome.personalBests.length },
          idempotencyKey: input.idempotencyKey,
          scopePath: team.scopePath,
        });
        return { session: sessionDetail(u, session), ...outcome };
      }),

    teamTestBoard: (teamId) =>
      run(() => {
        const u = currentUser();
        if (!canReadTeam(u, teamId)) throw new ApiError("not_found", "Team not found");
        const team = deps.teamOr404(teamId);
        const tests = batteryOf(team);
        return {
          team: deps.teamRef(team),
          tests,
          rows: rosterRows(team.id).map((r) => {
            const a = athleteOr404(r.athleteId);
            const cells: Record<string, TeamTestCell> = {};
            for (const test of tests) {
              const mine = results
                .filter((x) => x.athleteId === r.athleteId && x.testKey === test.key)
                .sort((x, y) => x.recordedAt.localeCompare(y.recordedAt));
              const last = mine[mine.length - 1];
              const norm =
                last && isPerformanceTestKey(test.key)
                  ? rateAgainstNorm(
                      test.key,
                      a.gender,
                      ageOn(a.dateOfBirth, new Date(last.recordedAt)),
                      last.value,
                    )
                  : null;
              cells[test.key] = {
                latest: last?.value ?? null,
                formatted: formatTestValue(test, last?.value),
                percentile: norm?.percentile ?? null,
                band: norm?.band ?? null,
                trend: trendOf(test, mine).direction,
              };
            }
            return { ...r, cells };
          }),
        };
      }),

    athletePerformance: (athleteId) =>
      run((): AthletePerformance => {
        const u = currentUser();
        if (!canSeeAthlete(u, athleteId)) throw new ApiError("not_found", "Athlete not found");
        const a = athleteOr404(athleteId);
        const ens = deps.activeEnrollments(a.id);
        const age = ageOn(a.dateOfBirth, now());
        const mine = results
          .filter((r) => r.athleteId === a.id)
          .sort((x, y) => x.recordedAt.localeCompare(y.recordedAt));
        const keys = new Set<string>();
        for (const en of ens) {
          const team = world.teams.find((t) => t.id === en.teamId);
          if (team) for (const t of batteryOf(team)) keys.add(t.key);
        }
        for (const r of mine) keys.add(r.testKey);
        return {
          athleteId: a.id,
          athleteName: `${a.firstName} ${a.lastName}`,
          age,
          gender: a.gender,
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
              test,
              latest: last ? resultView(last) : null,
              best,
              bestFormatted: formatTestValue(test, best),
              history: rs.map((r) => ({ value: r.value, recordedAt: r.recordedAt, pb: r.pb })),
              trend: trendOf(test, rs),
              median: isPerformanceTestKey(key)
                ? formatTestValue(test, normFor(key, a.gender, age).p50)
                : null,
            };
          }),
          personalBests: mine
            .filter((r) => r.pb)
            .reverse()
            .slice(0, 10)
            .map(resultView),
        };
      }),

    normTable: (testKey) =>
      run(() => {
        currentUser();
        if (!isPerformanceTestKey(testKey)) throw new ApiError("not_found", "Test not found");
        return { test: PERFORMANCE_TESTS[testKey], source: NORM_SOURCE, rows: normTable(testKey) };
      }),

    pbSuggestions: (q = {}) =>
      run(() => {
        const u = currentUser();
        if (q.athleteId && !canSeeAthlete(u, q.athleteId))
          throw new ApiError("not_found", "Athlete not found");
        // Families and athletes don't see drafts — like Footbar suggestions, only staff review.
        return suggestions
          .filter((s) => coaches(u, s.teamId) || consoleRole(u) !== null)
          .filter(
            (s) =>
              (!q.status || s.status === q.status) && (!q.athleteId || s.athleteId === q.athleteId),
          )
          .sort(
            (a, b) =>
              Number(b.status === "pending") - Number(a.status === "pending") ||
              b.createdAt.localeCompare(a.createdAt),
          )
          .map((s) => suggestionView(u, s));
      }),

    decidePbSuggestion: (input) =>
      idempotent("decidePbSuggestion", input.idempotencyKey, () => {
        const u = currentUser();
        const s = suggestions.find((x) => x.id === input.suggestionId);
        if (!s || !(coaches(u, s.teamId) || consoleRole(u) !== null))
          throw new ApiError("not_found", "Suggestion not found");
        if (s.status !== "pending")
          throw new ApiError("failed_precondition", `This suggestion was already ${s.status}`);
        if (!canDecidePb(u, s))
          throw new ApiError(
            "permission_denied",
            "Only the athlete's coach can approve personal bests into the card",
          );
        if (input.decision === "reject" && !input.note?.trim())
          throw bad("Say why you're rejecting it", { note: "Required when rejecting" });
        const before = auditSnapshot(s);
        if (input.decision === "approve") {
          const en = world.enrollments.find((e) => e.id === s.enrollmentId && e.endedOn === null);
          if (!en)
            throw new ApiError("failed_precondition", "The athlete is no longer in this team");
          const cur = en.attributes[s.attribute];
          if ((typeof cur === "number" ? cur : null) !== s.from)
            throw new ApiError(
              "aborted",
              "The card changed since this personal best was recorded — reload and review again",
            );
          en.attributes = { ...en.attributes, [s.attribute]: s.to };
        }
        Object.assign(s, {
          status: input.decision === "approve" ? "approved" : "rejected",
          decidedBy: u.id,
          decidedAt: now().toISOString(),
          note: input.note?.trim() || null,
        });
        audit({
          action: "pb_suggestion.decided",
          target: {
            type: "pb_suggestion",
            id: s.id,
            label: athleteName(s.athleteId),
            athleteId: s.athleteId,
          },
          before,
          after: s,
          idempotencyKey: input.idempotencyKey,
        });
        return suggestionView(u, s);
      }),

    // --- pathways --------------------------------------------------------------------------
    pathways: () =>
      run(() => {
        const u = currentUser();
        requirePathwayReader(u);
        return pathways.map((p) => pathwayView(u, p));
      }),

    pathwayBoard: (id) =>
      run(() => {
        const u = currentUser();
        requirePathwayReader(u);
        return pathwayBoard(u, pathwayOr404(id));
      }),

    savePathway: (input) =>
      idempotent("savePathway", input.idempotencyKey, () => {
        const u = currentUser();
        if (!canManagePathways(u))
          throw new ApiError(
            "permission_denied",
            "Only owners, admins and branch managers can edit pathways",
          );
        const errors = validatePathway(input);
        for (const s of input.stages)
          for (const t of s.teamIds) {
            const team = world.teams.find((x) => x.id === t);
            if (!team) errors.push("A stage names a team that doesn't exist");
            else if (team.sportKey !== input.sportKey)
              errors.push(`${team.name} plays another sport`);
          }
        if (errors.length) throw bad(errors[0]!, { stages: errors[0]! });
        const existing = input.id ? pathwayOr404(input.id) : null;
        const before = existing ? auditSnapshot(existing) : null;
        const next: Pathway = {
          id: existing?.id ?? (nextId("pwy") as Id<"pathway">),
          name: input.name.trim(),
          sportKey: input.sportKey,
          stages: input.stages.map((s) => ({ ...s, label: s.label.trim() })),
          updatedAt: now().toISOString(),
        };
        if (existing) Object.assign(existing, next);
        else pathways.push(next);
        audit({
          action: "pathway.saved",
          target: { type: "pathway", id: next.id, label: next.name },
          before,
          after: next,
          idempotencyKey: input.idempotencyKey,
        });
        return pathwayView(u, existing ?? next);
      }),

    recommendForPromotion: (input) =>
      idempotent("recommendForPromotion", input.idempotencyKey, () => {
        const u = currentUser();
        requirePathwayReader(u);
        const p = pathwayOr404(input.pathwayId);
        athleteOr404(input.athleteId);
        if (!coachesAthlete(u, input.athleteId) && !canManagePathways(u))
          throw new ApiError(
            "permission_denied",
            "Only the athlete's coaches can recommend a promotion",
          );
        const key = `${p.id}:${input.athleteId}`;
        if (input.recommended) recommendations.add(key);
        else recommendations.delete(key);
        return pathwayBoard(u, p);
      }),

    promoteAthlete: async (input) => {
      const { p, candidate, reason } = await run(() => {
        const u = currentUser();
        if (!canManagePathways(u))
          throw new ApiError(
            "permission_denied",
            "Only owners, admins and branch managers can promote",
          );
        const p = pathwayOr404(input.pathwayId);
        const candidate = pathwayBoard(u, p).candidates.find(
          (c) => c.athleteId === input.athleteId,
        );
        if (!candidate)
          throw new ApiError("not_found", "This athlete isn't in a stage that can be promoted");
        if (candidate.pendingTransfer)
          throw new ApiError("failed_precondition", "A transfer for this athlete is already open");
        if (!candidate.toStage.teams.some((t) => t.id === input.toTeamId))
          throw bad(`Pick a team in ${candidate.toStage.label}`, {
            toTeamId: "Not a team of the next stage",
          });
        const unmet = candidate.evaluation.checks.filter((c) => c.met !== true);
        if (unmet.length && !input.overrideReason?.trim())
          throw new ApiError(
            "failed_precondition",
            `Criteria not met (${unmet.map((c) => c.label).join(", ")}) — give a reason to promote anyway`,
          );
        const reason = `Pathway promotion: ${candidate.fromStage.label} → ${candidate.toStage.label}${
          input.overrideReason?.trim() ? ` (override: ${input.overrideReason.trim()})` : ""
        }`;
        return { p, candidate, reason };
      });
      await deps.client().requestTransfer({
        idempotencyKey: `promote:${input.idempotencyKey}`,
        enrollmentId: candidate.enrollmentId,
        toTeamId: input.toTeamId,
        effectiveOn: input.effectiveOn,
        reason,
      });
      return run(() => {
        const u = currentUser();
        audit({
          action: "athlete.promoted",
          target: {
            type: "athlete",
            id: candidate.athleteId,
            label: candidate.athleteName,
            athleteId: candidate.athleteId,
          },
          before: { stage: candidate.fromStage.label },
          after: { stage: candidate.toStage.label, toTeamId: input.toTeamId },
          reason,
          idempotencyKey: input.idempotencyKey,
        });
        return pathwayBoard(u, p);
      });
    },

    // --- scouting --------------------------------------------------------------------------
    scoutingOverview: () =>
      run(() => {
        const u = currentUser();
        const viewer = requireScouting(u);
        return {
          prospects: prospects
            .map((p) => prospectView(viewer, p))
            .sort((a, b) => a.lastName.localeCompare(b.lastName)),
          watchLists: watchLists
            .filter((w) => canReadWatchList(w, viewer))
            .map((w) => watchListView(viewer, w)),
          recentNotes: readableNotes(viewer)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 20)
            .map((n) => noteView(u, n)),
          can: { write: canWriteScouting(u), panel: viewer.isPanel, invite: canWriteScouting(u) },
          crm: crmAvailable(),
        };
      }),

    scoutingNotes: (subject) =>
      run(() => {
        const u = currentUser();
        const viewer = requireScouting(u);
        checkSubject(subject);
        return readableNotes(viewer)
          .filter((n) => sameSubject(n.subject, subject))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((n) => noteView(u, n));
      }),

    addScoutingNote: (input) =>
      idempotent("addScoutingNote", input.idempotencyKey, () => {
        const u = currentUser();
        const viewer = requireScouting(u);
        if (!canWriteScouting(u))
          throw new ApiError("permission_denied", "You can read scouting notes but not add them");
        checkSubject(input.subject);
        const errors = validateScoutingNote(input);
        if (input.visibility === "panel" && !viewer.isPanel)
          errors.visibility = "Only panel members can write panel-only notes";
        if (Object.keys(errors).length) throw bad(Object.values(errors)[0]!, errors);
        const n: ScoutingNote = {
          id: nextId("sct") as Id<"scoutingNote">,
          subject: input.subject,
          authorUserId: u.id,
          visibility: input.visibility,
          rating: input.rating,
          tags: input.tags
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 8),
          body: input.body.trim(),
          context: input.context?.trim() || null,
          createdAt: now().toISOString(),
        };
        notes.push(n);
        // The body is restricted: the audit log records the note, not what it says.
        audit({
          action: "scouting_note.added",
          target: { type: "scouting_note", id: n.id, label: subjectView(n.subject).name },
          before: null,
          after: { visibility: n.visibility, rating: n.rating },
          idempotencyKey: input.idempotencyKey,
        });
        return noteView(u, n);
      }),

    saveProspect: (input) =>
      idempotent("saveProspect", input.idempotencyKey, () => {
        const u = currentUser();
        const viewer = requireScouting(u);
        if (!canWriteScouting(u))
          throw new ApiError("permission_denied", "You can't add prospects");
        const errors: Record<string, string> = {};
        if (!input.firstName.trim()) errors.firstName = "First name is required";
        if (!input.lastName.trim()) errors.lastName = "Last name is required";
        const year = now().getUTCFullYear();
        if (input.birthYear !== null && (input.birthYear < year - 30 || input.birthYear > year - 3))
          errors.birthYear = "Check the year of birth";
        if (input.contactEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.contactEmail))
          errors.contactEmail = "Enter a valid email";
        if (Object.keys(errors).length) throw bad(Object.values(errors)[0]!, errors);
        const existing = input.id ? prospects.find((p) => p.id === input.id) : null;
        if (input.id && !existing) throw new ApiError("not_found", "Prospect not found");
        const before = existing ? auditSnapshot(existing) : null;
        const fields = {
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          birthYear: input.birthYear,
          sportKey: input.sportKey,
          currentClub: input.currentClub?.trim() || null,
          position: input.position?.trim() || null,
          contactName: input.contactName?.trim() || null,
          contactEmail: input.contactEmail?.trim() || null,
        };
        let p: Prospect;
        if (existing) p = Object.assign(existing, fields);
        else {
          p = {
            id: nextId("psp") as Id<"prospect">,
            ...fields,
            createdAt: now().toISOString(),
            createdBy: u.id,
          };
          prospects.push(p);
        }
        audit({
          action: "prospect.saved",
          target: { type: "prospect", id: p.id, label: `${p.firstName} ${p.lastName}` },
          before,
          after: p,
          idempotencyKey: input.idempotencyKey,
        });
        return prospectView(viewer, p);
      }),

    saveWatchList: (input) =>
      idempotent("saveWatchList", input.idempotencyKey, () => {
        const u = currentUser();
        const viewer = requireScouting(u);
        if (!canWriteScouting(u))
          throw new ApiError("permission_denied", "You can't manage watch lists");
        if (!input.name.trim()) throw bad("Name the watch list", { name: "Required" });
        const existing = input.id ? watchLists.find((w) => w.id === input.id) : null;
        if (input.id && (!existing || !canReadWatchList(existing, viewer)))
          throw new ApiError("not_found", "Watch list not found");
        if (existing && existing.ownerUserId !== u.id)
          throw new ApiError("permission_denied", "Only the owner can rename or share this list");
        const w: WatchList = existing
          ? Object.assign(existing, {
              name: input.name.trim(),
              sportKey: input.sportKey,
              visibility: input.visibility,
              updatedAt: now().toISOString(),
            })
          : {
              id: nextId("wtl") as Id<"watchList">,
              name: input.name.trim(),
              sportKey: input.sportKey,
              ownerUserId: u.id,
              visibility: input.visibility,
              entries: [],
              updatedAt: now().toISOString(),
            };
        if (!existing) watchLists.push(w);
        audit({
          action: "watch_list.saved",
          target: { type: "watch_list", id: w.id, label: w.name },
          before: null,
          after: { name: w.name, visibility: w.visibility },
          idempotencyKey: input.idempotencyKey,
        });
        return watchListView(viewer, w);
      }),

    setWatchListEntry: (input) =>
      idempotent("setWatchListEntry", input.idempotencyKey, () => {
        const u = currentUser();
        const viewer = requireScouting(u);
        const w = watchLists.find((x) => x.id === input.watchListId);
        if (!w || !canReadWatchList(w, viewer))
          throw new ApiError("not_found", "Watch list not found");
        if (!canWriteScouting(u))
          throw new ApiError("permission_denied", "You can't change watch lists");
        checkSubject(input.subject);
        const rest = w.entries.filter((e) => !sameSubject(e.subject, input.subject));
        w.entries = input.on
          ? [
              ...rest,
              {
                subject: input.subject,
                addedBy: u.id,
                addedAt: now().toISOString(),
                note: input.note?.trim() || null,
              },
            ]
          : rest;
        w.updatedAt = now().toISOString();
        audit({
          action: "watch_list.saved",
          target: { type: "watch_list", id: w.id, label: w.name },
          before: null,
          after: { entries: w.entries.length },
          idempotencyKey: input.idempotencyKey,
        });
        return watchListView(viewer, w);
      }),

    inviteProspectToTrial: async (input) => {
      const { prospect, viewer } = await run(() => {
        const u = currentUser();
        const viewer = requireScouting(u);
        if (!canWriteScouting(u))
          throw new ApiError("permission_denied", "You can't invite prospects");
        const prospect = prospects.find((p) => p.id === input.prospectId);
        if (!prospect) throw new ApiError("not_found", "Prospect not found");
        const why = checkTrialInvite(prospect, input.trialOn, today());
        if (why) throw new ApiError("failed_precondition", why);
        return { prospect, viewer };
      });
      // CRM (M4) when present: the invite becomes a lead the front desk follows up.
      let leadId: string | null = invites.get(prospect.id)?.leadId ?? null;
      const c = deps.client();
      if (!leadId && typeof c.createLead === "function") {
        const [first, ...last] = (prospect.contactName ?? `Parent of ${prospect.firstName}`).split(
          " ",
        );
        try {
          const lead = await c.createLead({
            idempotencyKey: `trial-invite:${input.idempotencyKey}`,
            source: "event",
            sourceDetail: `Scouting trial invite${input.trialOn ? ` · trial ${input.trialOn}` : ""}`,
            contact: {
              firstName: first ?? "Parent",
              lastName: last.join(" ") || prospect.lastName,
              email: prospect.contactEmail,
            },
            child: { firstName: prospect.firstName, dateOfBirth: null },
            sportKey: prospect.sportKey,
            marketingConsent: false,
            followUpOn: input.trialOn,
            note: `Invited to a trial from scouting (${prospect.currentClub ?? "no club"}).`,
          });
          leadId = lead.id;
        } catch (e) {
          // No CRM permission (a coach) — the invite still stands; the front desk picks it up.
          if (!(e instanceof ApiError) || e.code !== "permission_denied") throw e;
        }
      }
      return idempotent("inviteProspectToTrial", input.idempotencyKey, () => {
        invites.set(prospect.id, {
          invitedAt: now().toISOString(),
          trialOn: input.trialOn,
          leadId,
        });
        audit({
          action: "prospect.invited",
          target: {
            type: "prospect",
            id: prospect.id,
            label: `${prospect.firstName} ${prospect.lastName}`,
          },
          before: null,
          after: { trialOn: input.trialOn, leadId },
          idempotencyKey: input.idempotencyKey,
        });
        return prospectView(viewer, prospect);
      });
    },

    // --- awards ----------------------------------------------------------------------------
    awardTemplates: () =>
      run(() => {
        const u = currentUser();
        if (!isStaff(u))
          throw new ApiError("permission_denied", "Award templates are for academy staff");
        return templates.map(templateView);
      }),

    saveAwardTemplate: (input) =>
      idempotent("saveAwardTemplate", input.idempotencyKey, () => {
        const u = currentUser();
        if (!canManageAwards(u))
          throw new ApiError(
            "permission_denied",
            "Only owners, admins and branch managers can edit award templates",
          );
        const levels = input.levels.map((l) => l.trim()).filter(Boolean);
        const errors = validateAwardTemplate({ ...input, levels });
        if (Object.keys(errors).length) throw bad(Object.values(errors)[0]!, errors);
        const existing = input.id ? templates.find((t) => t.id === input.id) : null;
        if (input.id && !existing) throw new ApiError("not_found", "Template not found");
        const before = existing ? auditSnapshot(existing) : null;
        const fields = {
          kind: input.kind,
          name: input.name.trim(),
          description: input.description.trim(),
          sportKey: input.sportKey,
          levels,
          oncePerPeriod: input.oncePerPeriod,
          certificate: { ...input.certificate, title: input.certificate.title.trim() },
          active: input.active ?? existing?.active ?? true,
          updatedAt: now().toISOString(),
        };
        const t: AwardTemplate = existing
          ? Object.assign(existing, fields)
          : { id: nextId("awt") as Id<"awardTemplate">, ...fields };
        if (!existing) templates.push(t);
        audit({
          action: "award_template.saved",
          target: { type: "award_template", id: t.id, label: t.name },
          before,
          after: t,
          idempotencyKey: input.idempotencyKey,
        });
        return templateView(t);
      }),

    awards: (q = {}) =>
      run(() => {
        const u = currentUser();
        if (q.athleteId && !canSeeAthlete(u, q.athleteId))
          throw new ApiError("not_found", "Athlete not found");
        return (
          awards
            .filter((a) => canSeeAward(u, a))
            .filter(
              (a) =>
                (!q.athleteId || a.athleteId === q.athleteId) &&
                (!q.templateId || a.templateId === q.templateId),
            )
            // Families see live awards only; staff see revoked ones too (struck through).
            .filter((a) => a.revokedAt === null || isStaff(u))
            .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
            .map((a) => awardView(u, a))
        );
      }),

    issueAward: (input) =>
      idempotent("issueAward", input.idempotencyKey, () => {
        const u = currentUser();
        const athlete = athleteOr404(input.athleteId);
        if (!canSeeAthlete(u, athlete.id) || !isStaff(u))
          throw new ApiError("not_found", "Athlete not found");
        if (!canIssueAward(u, athlete.id))
          throw new ApiError(
            "permission_denied",
            "Only the athlete's coaches or academy admins can issue awards",
          );
        const t = templates.find((x) => x.id === input.templateId);
        if (!t) throw new ApiError("not_found", "Award template not found");
        const ens = deps.activeEnrollments(athlete.id);
        const why = checkAwardIssue(
          t,
          {
            level: input.level ?? null,
            period: input.period?.trim() || null,
            athleteSports: ens.map((e) => e.sportKey),
          },
          awards.filter((a) => a.athleteId === athlete.id),
        );
        if (why) throw new ApiError("failed_precondition", why);
        if (input.teamId && !ens.some((e) => e.teamId === input.teamId))
          throw bad("The athlete isn't in that team", { teamId: "Not the athlete's team" });
        const a: Award = {
          id: nextId("awd") as Id<"award">,
          templateId: t.id,
          athleteId: athlete.id,
          teamId:
            input.teamId ??
            (t.sportKey
              ? (ens.find((e) => e.sportKey === t.sportKey)?.teamId ?? null)
              : (ens[0]?.teamId ?? null)),
          level: input.level ?? null,
          period: input.period?.trim() || null,
          reason: input.reason?.trim() || null,
          issuedAt: now().toISOString(),
          issuedBy: u.id,
          revokedAt: null,
          revokedReason: null,
        };
        awards.push(a);
        audit({
          action: "award.issued",
          target: {
            type: "award",
            id: a.id,
            label: `${t.name} · ${athlete.firstName} ${athlete.lastName}`,
            athleteId: athlete.id,
          },
          before: null,
          after: a,
          idempotencyKey: input.idempotencyKey,
        });
        return awardView(u, a);
      }),

    revokeAward: (input) =>
      idempotent("revokeAward", input.idempotencyKey, () => {
        const u = currentUser();
        const a = awards.find((x) => x.id === input.awardId);
        if (!a || !canSeeAward(u, a)) throw new ApiError("not_found", "Award not found");
        if (!canManageAwards(u))
          throw new ApiError(
            "permission_denied",
            "Only owners, admins and branch managers can revoke awards",
          );
        if (a.revokedAt) throw new ApiError("failed_precondition", "Already revoked");
        if (!input.reason.trim()) throw bad("Give a reason", { reason: "Required" });
        const before = auditSnapshot(a);
        a.revokedAt = now().toISOString();
        a.revokedReason = input.reason.trim();
        audit({
          action: "award.revoked",
          target: {
            type: "award",
            id: a.id,
            label: athleteName(a.athleteId),
            athleteId: a.athleteId,
          },
          before,
          after: a,
          reason: a.revokedReason,
          idempotencyKey: input.idempotencyKey,
        });
        return awardView(u, a);
      }),

    shareAward: (awardId) =>
      run((): AwardShare => {
        const u = currentUser();
        const a = awards.find((x) => x.id === awardId);
        if (!a || !canSeeAward(u, a)) throw new ApiError("not_found", "Award not found");
        if (a.revokedAt) throw new ApiError("failed_precondition", "This award was revoked");
        const athlete = athleteOr404(a.athleteId);
        const view = awardView(u, a);
        const decision = certificateShareDecision({
          age: ageOn(athlete.dateOfBirth, now()),
          guardianConsent: photoConsent(athlete.id),
        });
        if (!decision.allowed) throw new ApiError("failed_precondition", decision.reason);
        const cert = shareableCertificate(view.certificate, athlete, decision);
        const text = [
          cert.title,
          cert.body,
          `${cert.academyName} · ${cert.issuedOn} · #${cert.code}`,
        ].join("\n");
        return { certificate: cert, text };
      }),
  };

  /** Goals: an athlete's results for one test, oldest first (performance goals' `current`). */
  const resultsOf = (athleteId: string, testKey: string) =>
    results
      .filter((r) => r.athleteId === athleteId && r.testKey === testKey)
      .sort((x, y) => x.recordedAt.localeCompare(y.recordedAt))
      .map((r) => ({ value: r.value, recordedAt: r.recordedAt }));

  /** Goals: an achieved goal grants the academy's "Goal achieved" award (created on first use). */
  const grantGoalAward = (input: {
    athleteId: Id<"athlete">;
    teamId: Id<"team"> | null;
    reason: string;
    by: Id<"user">;
    at: Iso;
  }): Id<"award"> => {
    let t = templates.find((x) => x.name === GOAL_AWARD_TEMPLATE_NAME);
    if (!t) {
      t = {
        id: nextId("awt") as Id<"awardTemplate">,
        kind: "milestone",
        name: GOAL_AWARD_TEMPLATE_NAME,
        description: "Granted automatically when an athlete achieves a goal.",
        sportKey: null,
        levels: [],
        oncePerPeriod: false,
        certificate: {
          title: "Goal achieved",
          body: "{name} set a goal and reached it at {academy} on {date}.",
          accent: "gold",
        },
        active: true,
        updatedAt: input.at,
      };
      templates.push(t);
    }
    const id = nextId("awd") as Id<"award">;
    awards.push({
      id,
      templateId: t.id,
      athleteId: input.athleteId,
      teamId: input.teamId,
      level: null,
      period: null,
      reason: input.reason,
      issuedAt: input.at,
      issuedBy: input.by,
      revokedAt: null,
      revokedReason: null,
    });
    return id;
  };

  return { methods, recordGalaTimes, resultsOf, grantGoalAward };
}

import {
  gradeLadder,
  gradeProgress,
  GRADING_AWARD_TEMPLATE_NAME,
  gradingCompletionBlocker,
  gradingEntryBlocker,
  gradingResultValues,
  gradingTally,
  sport,
  validateGradingSession,
  type AttributeValues,
  type GradeLadder,
  type GradingOutcome,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import { api, type Header, type Query } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { settleAfterWrite } from "./api-goals";
import { recordAudit } from "./audit-publish";
import { grantGradeAwards, publishAutoGrants, type AutoGrant } from "./auto-awards";
import { idempotencyStore } from "./cache";
import {
  AssessmentRow,
  AwardRow,
  AwardTemplateRow,
  CardRow,
  DevEnrollmentRow,
  GradingCandidateRow,
  GradingSessionRow,
  type DevTeam,
  type GradingCandidateRec,
  type GradingSessionRec,
} from "./entities";
import { awardIssued, cardUpdated } from "./events";
import {
  athletesById,
  canOnTeam,
  canReadTeam,
  loadViewer,
  nameOf,
  rosterOf,
  teamOr404,
  teamsById,
  visibleAthleteOr404,
  type Caller,
  type Em,
} from "./model";
import { getOrm } from "./orm";
import type {
  GradeLadderWire,
  GradingCandidateWire,
  GradingHistoryEntryWire,
  GradingReadinessListWire,
  GradingSessionDetailWire,
  GradingSessionRowWire,
} from "./wire";

/*
 * Gradings (row 2.34). A grading session tests a team's students for their next grade (belts
 * in karate; any sport whose card names an ordered `grade` attribute — `gradeLadder`). Staff
 * who can read the team see its gradings; the team's coaches and academy staff with
 * `playercard.assess` run them. A pass writes the card through the same path as an assessment
 * (next grade, zero stripes, one history row, `card-updated`), issues the grading certificate
 * (the "Grading passed" award, made on first use) and fires `grade_passed` award rules. A pass
 * is final; a fail or an absence can be changed until the grading is completed. Families see
 * their child's grading history.
 */

const MAX_CANDIDATES = 80;

const ladderWire = (l: GradeLadder): GradeLadderWire => ({
  attribute: l.attribute,
  stripesAttribute: l.stripesAttribute,
  maxStripes: l.maxStripes,
  order: [...l.order],
});

function ladderOr400(sportKey: string): GradeLadder {
  const l = gradeLadder(sportKey);
  if (!l)
    throw coded.failedPrecondition(
      "development_this_team_sport_has_no_grades_to",
      "This team's sport has no grades to test",
    );
  return l;
}

const runs = (a: Caller, t: DevTeam) => canOnTeam(a, "playercard.assess", t);

function sessionRow(
  a: Caller,
  s: GradingSessionRec,
  team: DevTeam | undefined,
  candidates: readonly GradingCandidateRec[],
): GradingSessionRowWire {
  return {
    id: s.id,
    teamId: s.teamId,
    teamName: team?.name ?? "",
    sportKey: s.sportKey,
    title: s.title,
    heldOn: s.heldOn,
    examinerName: s.examinerName,
    status: s.status,
    createdByName: s.createdByName,
    createdAt: s.createdAt.toISOString(),
    completedAt: s.completedAt?.toISOString() ?? null,
    version: s.version,
    tally: gradingTally(candidates.map((c) => ({ outcome: c.outcome as GradingOutcome }))),
    canManage: !!team && s.status === "planned" && runs(a, team),
  };
}

async function candidateWires(
  em: Em,
  rows: readonly GradingCandidateRec[],
): Promise<GradingCandidateWire[]> {
  const athletes = await athletesById(
    em,
    rows.map((c) => c.athleteId),
  );
  return rows
    .map((c) => ({
      id: c.id,
      enrollmentId: c.enrollmentId,
      athleteId: c.athleteId,
      athleteName: athletes.get(c.athleteId) ? nameOf(athletes.get(c.athleteId)!) : "Unknown",
      fromGrade: c.fromGrade,
      fromStripes: c.fromStripes,
      outcome: c.outcome,
      toGrade: c.toGrade ?? null,
      note: c.note ?? null,
      awardId: c.awardId ?? null,
      decidedByName: c.decidedByName ?? null,
      decidedAt: c.decidedAt?.toISOString() ?? null,
    }))
    .sort((x, y) => x.athleteName.localeCompare(y.athleteName));
}

/** The session, its team and candidates, readable by the caller (404 otherwise). */
async function loadSession(em: Em, a: Caller, id: string, lock = false) {
  const s = await em.findOne(
    GradingSessionRow,
    { id: id as never },
    lock ? { lockMode: LockMode.PESSIMISTIC_WRITE } : {},
  );
  if (!s) throw coded.notFound("development_grading_not_found", "grading not found");
  const team = await teamOr404(em, s.teamId);
  if (!canReadTeam(a, team))
    throw coded.notFound("development_grading_not_found", "grading not found");
  const candidates = await em.find(GradingCandidateRow, { sessionId: s.id as never });
  return { s, team, candidates };
}

async function detail(
  em: Em,
  a: Caller,
  s: GradingSessionRec,
  team: DevTeam,
  candidates: readonly GradingCandidateRec[],
): Promise<GradingSessionDetailWire> {
  return {
    session: sessionRow(a, s, team, candidates),
    ladder: ladderWire(ladderOr400(s.sportKey)),
    candidates: await candidateWires(em, candidates),
  };
}

/** Planned, run by the caller, at the version the screen loaded. */
function requireEditable(a: Caller, s: GradingSessionRec, team: DevTeam, version?: number) {
  if (!runs(a, team))
    throw coded.permissionDenied(
      "development_only_this_team_coaches_or_academy_staff",
      "Only this team's coaches or academy staff can run gradings",
    );
  if (s.status !== "planned")
    throw coded.failedPrecondition("development_this_grading_is_closed", "This grading is closed");
  if (version !== undefined && version !== s.version)
    throw coded.aborted(
      "development_grading_changed_since_you_opened_it_reload",
      "The grading changed since you opened it — reload and try again",
    );
}

/** Enter students: each must be ready to grade on their card (`readyToGrade`). */
async function enter(
  em: Em,
  a: Caller,
  s: GradingSessionRec,
  team: DevTeam,
  ladder: GradeLadder,
  enrollmentIds: readonly string[],
  existing: readonly GradingCandidateRec[],
): Promise<GradingCandidateRec[]> {
  const uniq = [...new Set(enrollmentIds)].filter(
    (id) => !existing.some((c) => c.enrollmentId === id),
  );
  if (existing.length + uniq.length > MAX_CANDIDATES)
    throw coded.invalidArgument(
      "development_grading_takes_at_most_students",
      `A grading takes at most ${MAX_CANDIDATES} students`,
    );
  if (!uniq.length) return [];
  const ens = await em.find(
    DevEnrollmentRow,
    { id: { $in: uniq as never[] }, teamId: team.id as never, endedOn: null },
    { filters: { scope: false } },
  );
  if (ens.length !== uniq.length)
    throw coded.invalidArgument(
      "development_student_is_not_in_this_team",
      "A student isn't in this team",
    );
  const cards = await em.find(CardRow, { enrollmentId: { $in: uniq as never[] } });
  const athletes = await athletesById(
    em,
    ens.map((e) => e.athleteId),
  );
  const out: GradingCandidateRec[] = [];
  for (const e of ens) {
    const values = (cards.find((c) => c.enrollmentId === e.id)?.values ?? {}) as AttributeValues;
    const why = gradingEntryBlocker(ladder, values);
    if (why) {
      const who = athletes.get(e.athleteId);
      throw coded.failedPrecondition(
        "development_api_gradings_failed_precondition",
        who ? `${nameOf(who)}: ${why}` : why,
      );
    }
    const p = gradeProgress(ladder, values);
    out.push(
      em.create(GradingCandidateRow, {
        id: newPublicId("gradingCandidate"),
        tenantId: a.tenantID as never,
        sessionId: s.id,
        enrollmentId: e.id,
        athleteId: e.athleteId,
        teamId: team.id,
        fromGrade: p.belt ?? "",
        fromStripes: p.stripes,
        outcome: "pending",
        toGrade: null,
        note: null,
        assessmentId: null,
        awardId: null,
        decidedBy: null,
        decidedByName: null,
        decidedAt: null,
      }),
    );
  }
  return out;
}

const changed = (a: Caller, scopePath: string, id: string, kind: "create" | "update") =>
  announce(recordChanged.publish(recordChange(a.tenantID, scopePath, "grading", id, kind)));

// --- reads ---------------------------------------------------------------------------------------

/** Gradings the caller can read (staff over the team), newest first. */
export const gradings = api(
  { expose: true, auth: true, method: "GET", path: "/development/gradings" },
  async (q: {
    teamId?: Query<"teamId">;
    status?: Query<"status">;
  }): Promise<{ sessions: GradingSessionRowWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const where: Record<string, unknown> = {};
        if (q.teamId) where.teamId = q.teamId;
        if (q.status) where.status = q.status;
        const rows = await em.find(GradingSessionRow, where, {
          orderBy: { heldOn: "desc", createdAt: "desc" },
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
        const candidates = visible.length
          ? await em.find(GradingCandidateRow, {
              sessionId: { $in: visible.map((s) => s.id) as never[] },
            })
          : [];
        return {
          sessions: visible.map((s) =>
            sessionRow(
              a,
              s,
              teams.get(s.teamId),
              candidates.filter((c) => c.sessionId === s.id),
            ),
          ),
        };
      });
    }),
);

export const grading = api(
  { expose: true, auth: true, method: "GET", path: "/development/gradings/:id" },
  async ({ id }: { id: string }): Promise<GradingSessionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const { s, team, candidates } = await loadSession(em, a, id);
        return detail(em, a, s, team, candidates);
      });
    }),
);

/** A graded team's students and where each stands — "ready to grade" first. */
export const gradingReadiness = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/development/teams/:teamId/grading-readiness",
  },
  async ({ teamId }: { teamId: string }): Promise<GradingReadinessListWire> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const team = await teamOr404(em, teamId);
        if (!canReadTeam(a, team))
          throw coded.notFound("development_team_not_found", "team not found");
        const ladder = gradeLadder(team.sportKey);
        if (!ladder) return { teamId: team.id, ladder: null, students: [] };
        const roster = await rosterOf(em, team.id);
        const ids = roster.map((r) => r.enrollment.id as string);
        const cards = ids.length
          ? await em.find(CardRow, { enrollmentId: { $in: ids as never[] } })
          : [];
        const planned = await em.find(GradingSessionRow, {
          teamId: team.id as never,
          status: "planned",
        });
        const entered = planned.length
          ? await em.find(GradingCandidateRow, {
              sessionId: { $in: planned.map((s) => s.id) as never[] },
              outcome: "pending",
            })
          : [];
        const students = roster.map(({ athlete, enrollment }) => {
          const values = (cards.find((c) => c.enrollmentId === enrollment.id)?.values ??
            {}) as AttributeValues;
          const p = gradeProgress(ladder, values);
          return {
            enrollmentId: enrollment.id as string,
            athleteId: athlete.id as string,
            athleteName: nameOf(athlete),
            grade: p.belt,
            stripes: p.stripes,
            maxStripes: p.maxStripes,
            next: p.next,
            readyToGrade: p.readyToGrade,
            blocker: gradingEntryBlocker(ladder, values),
            inSessionId:
              (entered.find((c) => c.enrollmentId === enrollment.id)?.sessionId as
                | string
                | undefined) ?? null,
          };
        });
        students.sort(
          (x, y) =>
            Number(y.readyToGrade) - Number(x.readyToGrade) ||
            x.athleteName.localeCompare(y.athleteName),
        );
        return { teamId: team.id, ladder: ladderWire(ladder), students };
      });
    }),
);

/** An athlete's gradings (passed, not yet, absent), newest first: staff and the family. */
export const athleteGradings = api(
  { expose: true, auth: true, method: "GET", path: "/development/athletes/:athleteId/gradings" },
  async ({ athleteId }: { athleteId: string }): Promise<{ entries: GradingHistoryEntryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        // Load the athlete first: an unknown or other-tenant id is not_found for every role.
        await visibleAthleteOr404(em, v, athleteId);
        const rows = await em.find(GradingCandidateRow, {
          athleteId: athleteId as never,
          outcome: { $ne: "pending" },
        });
        const sessions = rows.length
          ? await em.find(GradingSessionRow, {
              id: { $in: [...new Set(rows.map((c) => c.sessionId))] as never[] },
              status: { $ne: "cancelled" },
            })
          : [];
        const teams = await teamsById(
          em,
          sessions.map((s) => s.teamId),
        );
        const entries = rows.flatMap((c) => {
          const s = sessions.find((x) => x.id === c.sessionId);
          if (!s) return [];
          return [
            {
              candidateId: c.id as string,
              sessionId: s.id as string,
              title: s.title,
              heldOn: s.heldOn,
              teamName: teams.get(s.teamId)?.name ?? "",
              fromGrade: c.fromGrade,
              toGrade: c.toGrade ?? null,
              outcome: c.outcome,
              // A coach's note is for staff; the family sees the result only.
              note: v.staff ? (c.note ?? null) : null,
              awardId: c.awardId ?? null,
            },
          ];
        });
        entries.sort((x, y) => y.heldOn.localeCompare(x.heldOn));
        return { entries };
      });
    }),
);

// --- writes --------------------------------------------------------------------------------------

interface CreateGradingRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  teamId: string;
  title: string;
  heldOn: string;
  examinerName?: string;
  /** Students to enter now (each ready to grade); more can be added later. */
  enrollmentIds?: string[];
}

export const createGrading = api(
  { expose: true, auth: true, method: "POST", path: "/development/gradings" },
  async (req: CreateGradingRequest): Promise<GradingSessionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createGrading",
          key: req.idempotencyKey,
        },
        async () => {
          const draft = {
            title: req.title,
            heldOn: req.heldOn,
            examinerName: req.examinerName ?? "",
          };
          const first = Object.values(validateGradingSession(draft))[0];
          if (first) throw coded.invalidArgument("development_api_gradings_invalid_input", first);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const team = await teamOr404(em, req.teamId);
            if (!canReadTeam(a, team))
              throw coded.notFound("development_team_not_found", "team not found");
            if (!runs(a, team))
              throw coded.permissionDenied(
                "development_only_this_team_coaches_or_academy_staff",
                "Only this team's coaches or academy staff can run gradings",
              );
            const ladder = ladderOr400(team.sportKey);
            const s = em.create(GradingSessionRow, {
              id: newPublicId("gradingSession"),
              tenantId: a.tenantID as never,
              teamId: team.id,
              sportKey: team.sportKey,
              title: draft.title.trim(),
              heldOn: draft.heldOn,
              examinerName: draft.examinerName.trim(),
              status: "planned",
              createdBy: a.userID as never,
              createdByName: a.displayName,
              createdAt: new Date(),
              completedAt: null,
              version: 1,
            });
            const candidates = await enter(em, a, s, team, ladder, req.enrollmentIds ?? [], []);
            await em.flush();
            return { view: await detail(em, a, s, team, candidates), scopePath: team.scopePath };
          });
          await recordAudit(a, a.tenantID, {
            action: "grading.created",
            scopePath: out.scopePath,
            target: { type: "grading", id: out.view.session.id, label: out.view.session.title },
            changes: [
              { field: "heldOn", after: out.view.session.heldOn, class: "public" },
              { field: "candidates", after: out.view.candidates.length, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.scopePath, out.view.session.id, "create");
          return out.view;
        },
      );
    }),
);

interface UpdateGradingRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  version: number;
  title?: string;
  heldOn?: string;
  examinerName?: string;
  /** Enrollments to enter (each ready to grade). */
  add?: string[];
  /** Candidates to take out (only those without a result). */
  remove?: string[];
}

/** Rename, move the date, enter or take out students — while the grading is planned. */
export const updateGrading = api(
  { expose: true, auth: true, method: "PUT", path: "/development/gradings/:id" },
  async (req: UpdateGradingRequest): Promise<GradingSessionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateGrading",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { s, team, candidates } = await loadSession(em, a, req.id, true);
            requireEditable(a, s, team, req.version);
            const draft = {
              title: req.title ?? s.title,
              heldOn: req.heldOn ?? s.heldOn,
              examinerName: req.examinerName ?? s.examinerName,
            };
            const first = Object.values(validateGradingSession(draft))[0];
            if (first) throw coded.invalidArgument("development_api_gradings_invalid_input", first);
            s.title = draft.title.trim();
            s.heldOn = draft.heldOn;
            s.examinerName = draft.examinerName.trim();
            let kept = [...candidates];
            for (const id of new Set(req.remove ?? [])) {
              const c = kept.find((x) => x.id === id);
              if (!c)
                throw coded.notFound(
                  "development_student_not_in_this_grading",
                  "student not in this grading",
                );
              if (c.outcome !== "pending")
                throw coded.failedPrecondition(
                  "development_student_with_result_stays_in_grading",
                  "A student with a result stays in the grading",
                );
              em.remove(c);
              kept = kept.filter((x) => x !== c);
            }
            const added = await enter(em, a, s, team, ladderOr400(s.sportKey), req.add ?? [], kept);
            s.version += 1;
            await em.flush();
            return {
              view: await detail(em, a, s, team, [...kept, ...added]),
              scopePath: team.scopePath,
              added: added.length,
              removed: candidates.length - kept.length,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "grading.updated",
            scopePath: out.scopePath,
            target: { type: "grading", id: out.view.session.id, label: out.view.session.title },
            changes: [
              { field: "added", after: out.added, class: "public" },
              { field: "removed", after: out.removed, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.scopePath, out.view.session.id, "update");
          return out.view;
        },
      );
    }),
);

interface GradingResultRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  candidateId: string;
  /** passed | failed | absent */
  outcome: string;
  note?: string | null;
}

/** The grading certificate template of a sport ("Grading passed"), made on first use. */
async function gradingTemplate(em: Em, tenantId: string, sportKey: string, ladder: GradeLadder) {
  let t = await em.findOne(AwardTemplateRow, {
    name: GRADING_AWARD_TEMPLATE_NAME,
    sportKey,
  });
  if (!t)
    t = em.create(AwardTemplateRow, {
      id: newPublicId("awardTemplate"),
      tenantId: tenantId as never,
      kind: "belt_grading",
      name: GRADING_AWARD_TEMPLATE_NAME,
      description: "Issued with every passed grading.",
      sportKey,
      levels: [...ladder.order],
      oncePerPeriod: false,
      certificate: {
        title: "Grading certificate",
        body: "{name} passed the grading for {level} at {academy} on {date}.",
        accent: "gold",
      },
      active: true,
      updatedAt: new Date(),
      autoRule: null,
    });
  return t;
}

/**
 * Record one student's result. A pass moves the card to the next grade (zero stripes), adds a
 * history row, issues the grading certificate and fires `grade_passed` award rules; it is
 * final. A fail or an absence writes nothing to the card and may be changed until completion.
 */
export const recordGradingResult = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/development/gradings/:id/candidates/:candidateId/result",
  },
  async (req: GradingResultRequest): Promise<GradingSessionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.outcome !== "passed" && req.outcome !== "failed" && req.outcome !== "absent")
        throw coded.invalidArgument(
          "development_result_is_passed_failed_or_absent",
          "The result is passed, failed or absent",
        );
      const note = req.note?.trim() || null;
      if (note && note.length > 500)
        throw coded.invalidArgument("development_keep_note_under_500", "Keep the note under 500");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordGradingResult",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { s, team, candidates } = await loadSession(em, a, req.id, true);
            requireEditable(a, s, team);
            const c = candidates.find((x) => x.id === req.candidateId);
            if (!c)
              throw coded.notFound(
                "development_student_not_in_this_grading",
                "student not in this grading",
              );
            if (c.outcome === "passed")
              throw coded.failedPrecondition(
                "development_pass_is_final_it_is_already_on",
                "A pass is final — it is already on the card",
              );
            const ladder = ladderOr400(s.sportKey);
            const now = new Date();
            const before = c.outcome;
            c.outcome = req.outcome;
            c.note = note;
            c.decidedBy = a.userID as never;
            c.decidedByName = a.displayName;
            c.decidedAt = now;
            c.toGrade = null;
            let card: {
              values: Record<string, string | number | boolean>;
              changed: string[];
            } | null = null;
            let award: { id: string; templateName: string; level: string } | null = null;
            let grants: AutoGrant[] = [];
            if (req.outcome === "passed") {
              const e = await em.findOne(
                DevEnrollmentRow,
                { id: c.enrollmentId as never },
                { filters: { scope: false } },
              );
              if (!e || e.endedOn)
                throw coded.failedPrecondition(
                  "development_this_student_placement_has_ended",
                  "This student's placement has ended",
                );
              let row = await em.findOne(CardRow, { enrollmentId: e.id as never });
              const values = (row?.values ?? {}) as AttributeValues;
              const res = gradingResultValues(ladder, values, "passed");
              if (typeof res === "string")
                throw coded.failedPrecondition("development_api_gradings_failed_precondition", res);
              if (!res)
                throw coded.failedPrecondition(
                  "development_nothing_to_record",
                  "Nothing to record",
                );
              const after = { ...values, ...res.values };
              const changedKeys = Object.keys(res.values).filter((k) => values[k] !== after[k]);
              if (!row)
                row = em.create(CardRow, {
                  enrollmentId: e.id,
                  tenantId: a.tenantID as never,
                  athleteId: e.athleteId,
                  teamId: e.teamId,
                  sportKey: e.sportKey,
                  seasonId: e.seasonId ?? team.seasonId ?? null,
                  values: after,
                  attributeSetVersion: sport(e.sportKey).attributeSet.version,
                  version: 1,
                  updatedAt: now,
                });
              else {
                row.values = after;
                row.version += 1;
                row.updatedAt = now;
              }
              const assessment = em.create(AssessmentRow, {
                id: newPublicId("assessment"),
                tenantId: a.tenantID as never,
                enrollmentId: e.id,
                athleteId: e.athleteId,
                teamId: e.teamId,
                sportKey: e.sportKey,
                seasonId: e.seasonId ?? team.seasonId ?? null,
                seasonName: team.seasonName ?? null,
                seasonStartsOn: team.seasonStartsOn ?? null,
                values: after,
                changed: changedKeys,
                note: `${s.title}: passed ${res.toGrade}`,
                assessedBy: a.userID as never,
                assessedByName: a.displayName,
                assessedAt: now,
              });
              const t = await gradingTemplate(em, a.tenantID, s.sportKey, ladder);
              const x = em.create(AwardRow, {
                id: newPublicId("award"),
                tenantId: a.tenantID as never,
                templateId: t.id,
                athleteId: e.athleteId,
                teamId: e.teamId,
                level: res.toGrade,
                period: null,
                reason: s.title,
                issuedAt: now,
                issuedBy: a.userID as never,
                issuedByName: a.displayName,
                revokedAt: null,
                revokedReason: null,
                autoKey: `grading:${c.id}`,
              });
              c.toGrade = res.toGrade;
              c.assessmentId = assessment.id;
              c.awardId = x.id;
              card = {
                values: after as Record<string, string | number | boolean>,
                changed: changedKeys,
              };
              award = { id: x.id as string, templateName: t.name, level: res.toGrade };
              grants = await grantGradeAwards(em, a.tenantID, {
                candidateId: c.id as string,
                athleteId: e.athleteId as string,
                teamId: e.teamId as string,
                toGrade: res.toGrade,
                sessionTitle: s.title,
                by: { userId: a.userID, name: a.displayName },
                at: now,
              });
            }
            s.version += 1;
            await em.flush();
            return {
              view: await detail(em, a, s, team, candidates),
              scopePath: team.scopePath,
              before,
              c,
              card,
              award,
              grants,
              team,
            };
          });
          const { c } = out;
          if (out.card) {
            await cardUpdated.publish({
              version: 1,
              dedupeKey: `card:${c.assessmentId}`,
              tenantId: a.tenantID,
              enrollmentId: c.enrollmentId,
              athleteId: c.athleteId,
              teamId: c.teamId,
              sportKey: out.team.sportKey,
              seasonId: out.team.seasonId ?? null,
              values: out.card.values,
              changed: out.card.changed,
              evolvedTo: null,
              assessmentId: c.assessmentId!,
              occurredAt: c.decidedAt!.toISOString(),
            });
            await announce(
              recordChanged.publish(
                recordChange(
                  a.tenantID,
                  out.scopePath,
                  "development_card",
                  c.enrollmentId,
                  "update",
                ),
              ),
            );
          }
          if (out.award) {
            await awardIssued.publish({
              version: 1,
              dedupeKey: `award-issued:${out.award.id}`,
              tenantId: a.tenantID,
              kind: "issued",
              awardId: out.award.id,
              athleteId: c.athleteId,
              templateName: out.award.templateName,
              level: out.award.level,
              occurredAt: c.decidedAt!.toISOString(),
            });
            await recordAudit(a, a.tenantID, {
              action: "award.issued",
              scopePath: out.scopePath,
              target: {
                type: "award",
                id: out.award.id,
                label: out.award.templateName,
                athleteId: c.athleteId,
              },
              dedupeKey: `audit:award-issued:${out.award.id}`,
            });
          }
          await publishAutoGrants(a.tenantID, out.grants);
          await recordAudit(a, a.tenantID, {
            action: "grading.result_recorded",
            scopePath: out.scopePath,
            target: {
              type: "grading",
              id: out.view.session.id,
              label: out.view.session.title,
              athleteId: c.athleteId,
            },
            changes: [
              { field: "outcome", before: out.before, after: c.outcome, class: "internal" },
              { field: "toGrade", after: c.toGrade ?? null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.scopePath, out.view.session.id, "update");
          // A new grade may reach a skill goal's target.
          if (out.card) await settleAfterWrite(a.tenantID, [c.athleteId]);
          return out.view;
        },
      );
    }),
);

interface CloseGradingRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  version: number;
  /** cancel only: why (kept in the audit). */
  reason?: string;
}

/** Close the grading once every student has a result. */
export const completeGrading = api(
  { expose: true, auth: true, method: "PUT", path: "/development/gradings/:id/complete" },
  async (req: CloseGradingRequest): Promise<GradingSessionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "completeGrading",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { s, team, candidates } = await loadSession(em, a, req.id, true);
            requireEditable(a, s, team, req.version);
            const why = gradingCompletionBlocker(
              candidates.map((c) => ({ outcome: c.outcome as GradingOutcome })),
            );
            if (why)
              throw coded.failedPrecondition("development_api_gradings_failed_precondition", why);
            s.status = "completed";
            s.completedAt = new Date();
            s.version += 1;
            await em.flush();
            return { view: await detail(em, a, s, team, candidates), scopePath: team.scopePath };
          });
          await recordAudit(a, a.tenantID, {
            action: "grading.completed",
            scopePath: out.scopePath,
            target: { type: "grading", id: out.view.session.id, label: out.view.session.title },
            changes: [
              { field: "passed", after: out.view.session.tally.passed, class: "public" },
              { field: "failed", after: out.view.session.tally.failed, class: "public" },
              { field: "absent", after: out.view.session.tally.absent, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.scopePath, out.view.session.id, "update");
          return out.view;
        },
      );
    }),
);

/** Call off a planned grading. Refused once a student has passed (the card already moved). */
export const cancelGrading = api(
  { expose: true, auth: true, method: "PUT", path: "/development/gradings/:id/cancel" },
  async (req: CloseGradingRequest): Promise<GradingSessionDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reason = req.reason?.trim() ?? "";
      if (!reason)
        throw coded.invalidArgument(
          "development_say_why_grading_is_cancelled",
          "Say why the grading is cancelled",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelGrading",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const { s, team, candidates } = await loadSession(em, a, req.id, true);
            requireEditable(a, s, team, req.version);
            if (candidates.some((c) => c.outcome === "passed"))
              throw coded.failedPrecondition(
                "development_student_already_passed_complete_grading_instead",
                "A student already passed — complete the grading instead",
              );
            s.status = "cancelled";
            s.completedAt = new Date();
            s.version += 1;
            await em.flush();
            return { view: await detail(em, a, s, team, candidates), scopePath: team.scopePath };
          });
          await recordAudit(a, a.tenantID, {
            action: "grading.cancelled",
            scopePath: out.scopePath,
            target: { type: "grading", id: out.view.session.id, label: out.view.session.title },
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          await changed(a, out.scopePath, out.view.session.id, "update");
          return out.view;
        },
      );
    }),
);

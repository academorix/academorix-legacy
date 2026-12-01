import type { ScoutingSubject } from "@academorix/domain";

import type { AcademorixClient } from "../client";
import type { HttpRoutes } from "./routes";

/*
 * Development beyond goals (services/academorix/coaching/player-development): performance tests + norms + PB
 * suggestions, pathways + promotions, scouting (restricted: the backend's `viewerOf()` refuses
 * athletes and guardians whatever their grants), awards, and the player card's extras (academy
 * card settings, special cards, the consent-gated photo). Spread into `HTTP_ROUTES`.
 *
 * The wire types are checked against the contract in
 * `services/platform/service-kit/contracts-development.test.ts`; the casts below lean on that check.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends readonly (infer U)[]
    ? Writable<U>[]
    : T extends object
      ? { -readonly [K in keyof T]: Writable<T[K]> }
      : T;
const w = <T>(v: T) => v as Writable<T>;
const wire = async <T>(p: unknown): Promise<T> => (await p) as T;
type R<K extends keyof AcademorixClient> = Awaited<ReturnType<AcademorixClient[K]>>;

/** `{ kind, athleteId | prospectId }` → the endpoint's `?kind=&id=` query. */
const subjectQuery = (s: ScoutingSubject) => ({
  kind: s.kind,
  id: s.kind === "athlete" ? s.athleteId : s.prospectId,
});

export const DEVELOPMENT_ROUTES: HttpRoutes = {
  // --- performance tests -------------------------------------------------------------------
  testBattery: {
    service: "development",
    endpoint: "GET /development/teams/:teamId/battery",
    impl: (c) => (teamId) => wire(c.enc.development.testBattery(teamId)),
  },
  testSessions: {
    service: "development",
    endpoint: "GET /development/test-sessions",
    impl: (c) => async (q) =>
      wire<R<"testSessions">>(
        (await c.enc.development.testSessions(q?.teamId ? { teamId: q.teamId } : {})).sessions,
      ),
  },
  testSession: {
    service: "development",
    endpoint: "GET /development/test-sessions/:id",
    impl: (c) => (id) => wire(c.enc.development.testSession(id)),
  },
  recordTestResults: {
    service: "development",
    endpoint: "POST /development/test-results",
    impl: (c) => (i) => wire(c.enc.development.recordTestResults(w(i))),
  },
  teamTestBoard: {
    service: "development",
    endpoint: "GET /development/teams/:teamId/test-board",
    impl: (c) => (teamId) => wire(c.enc.development.teamTestBoard(teamId)),
  },
  athletePerformance: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/performance",
    impl: (c) => (athleteId) => wire(c.enc.development.athletePerformance(athleteId)),
  },
  athleteAssessments: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/assessments",
    impl: (c) => async (athleteId) =>
      wire<R<"athleteAssessments">>(
        (await c.enc.development.athleteAssessments(athleteId)).assessments,
      ),
  },
  developmentOverview: {
    service: "development",
    endpoint: "GET /development/overview",
    impl: (c) => () => wire(c.enc.development.developmentOverview()),
  },
  normTable: {
    service: "development",
    endpoint: "GET /development/norms/:testKey",
    impl: (c) => (testKey) => wire(c.enc.development.normTable(testKey)),
  },
  saveNormTable: {
    service: "development",
    endpoint: "PUT /development/norms/:testKey",
    impl: (c) => (i) =>
      wire(
        c.enc.development.saveNormTable(i.testKey, {
          idempotencyKey: i.idempotencyKey,
          rows: i.rows.map((r) => ({ ...r })),
        }),
      ),
  },
  pbSuggestions: {
    service: "development",
    endpoint: "GET /development/suggestions",
    impl: (c) => async (q) =>
      wire<R<"pbSuggestions">>(
        (
          await c.enc.development.pbSuggestions({
            ...(q?.status ? { status: q.status } : {}),
            ...(q?.athleteId ? { athleteId: q.athleteId } : {}),
          })
        ).suggestions,
      ),
  },
  decidePbSuggestion: {
    service: "development",
    endpoint: "PUT /development/suggestions/:suggestionId/decision",
    impl: (c) => (i) => {
      const { suggestionId, ...rest } = i;
      return wire(c.enc.development.decidePbSuggestion(suggestionId, w(rest)));
    },
  },

  // --- pathways ----------------------------------------------------------------------------
  pathways: {
    service: "development",
    endpoint: "GET /development/pathways",
    impl: (c) => async () => wire<R<"pathways">>((await c.enc.development.pathways()).pathways),
  },
  pathwayBoard: {
    service: "development",
    endpoint: "GET /development/pathways/:id/board",
    impl: (c) => (id) => wire(c.enc.development.pathwayBoard(id)),
  },
  savePathway: {
    service: "development",
    endpoint: "POST /development/pathways",
    impl: (c) => (i) => wire(c.enc.development.savePathway(w(i))),
  },
  recommendForPromotion: {
    service: "development",
    endpoint: "PUT /development/pathways/:pathwayId/recommendations",
    impl: (c) => (i) => {
      const { pathwayId, ...rest } = i;
      return wire(c.enc.development.recommendForPromotion(pathwayId, rest));
    },
  },
  promoteAthlete: {
    service: "development",
    endpoint: "POST /development/pathways/:pathwayId/promotions",
    impl: (c) => (i) => {
      const { pathwayId, ...rest } = i;
      return wire(c.enc.development.promoteAthlete(pathwayId, rest));
    },
  },

  // --- scouting (restricted) ---------------------------------------------------------------
  scoutingOverview: {
    service: "development",
    endpoint: "GET /development/scouting",
    impl: (c) => () => wire(c.enc.development.scoutingOverview()),
  },
  scoutingNotes: {
    service: "development",
    endpoint: "GET /development/scouting/notes",
    impl: (c) => async (subject) =>
      wire<R<"scoutingNotes">>(
        (await c.enc.development.scoutingNotes(subjectQuery(subject))).notes,
      ),
  },
  addScoutingNote: {
    service: "development",
    endpoint: "POST /development/scouting/notes",
    impl: (c) => (i) => wire(c.enc.development.addScoutingNote(w(i))),
  },
  saveProspect: {
    service: "development",
    endpoint: "POST /development/scouting/prospects",
    impl: (c) => (i) => wire(c.enc.development.saveProspect(w(i))),
  },
  saveWatchList: {
    service: "development",
    endpoint: "POST /development/scouting/watch-lists",
    impl: (c) => (i) => wire(c.enc.development.saveWatchList(w(i))),
  },
  setWatchListEntry: {
    service: "development",
    endpoint: "PUT /development/scouting/watch-lists/:watchListId/entries",
    impl: (c) => (i) => {
      const { watchListId, ...rest } = i;
      return wire(c.enc.development.setWatchListEntry(watchListId, w(rest)));
    },
  },
  inviteProspectToTrial: {
    service: "development",
    endpoint: "POST /development/scouting/prospects/:prospectId/invite",
    impl: (c) => (i) =>
      wire(
        c.enc.development.inviteProspectToTrial(i.prospectId, {
          idempotencyKey: i.idempotencyKey,
          trialOn: i.trialOn,
        }),
      ),
  },

  // --- awards ------------------------------------------------------------------------------
  awardTemplates: {
    service: "development",
    endpoint: "GET /development/award-templates",
    impl: (c) => async () =>
      wire<R<"awardTemplates">>((await c.enc.development.awardTemplates()).templates),
  },
  saveAwardTemplate: {
    service: "development",
    endpoint: "POST /development/award-templates",
    impl: (c) => (i) => wire(c.enc.development.saveAwardTemplate(w(i))),
  },
  awards: {
    service: "development",
    endpoint: "GET /development/awards",
    impl: (c) => async (q) =>
      wire<R<"awards">>(
        (
          await c.enc.development.awards({
            ...(q?.athleteId ? { athleteId: q.athleteId } : {}),
            ...(q?.templateId ? { templateId: q.templateId } : {}),
          })
        ).awards,
      ),
  },
  issueAward: {
    service: "development",
    endpoint: "POST /development/awards",
    impl: (c) => (i) => wire(c.enc.development.issueAward(w(i))),
  },
  revokeAward: {
    service: "development",
    endpoint: "PUT /development/awards/:awardId/revoke",
    impl: (c) => (i) =>
      wire(
        c.enc.development.revokeAward(i.awardId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  shareAward: {
    service: "development",
    endpoint: "GET /development/awards/:awardId/share",
    impl: (c) => (awardId) => wire(c.enc.development.shareAward(awardId)),
  },
  exportCertificatesPdf: {
    service: "development",
    endpoint: "POST /development/awards/certificates/pdf",
    impl: (c) => (q) =>
      wire(
        c.enc.development.exportCertificatesPdf({
          ...(q.awardIds ? { awardIds: [...q.awardIds] } : {}),
          ...(q.templateId ? { templateId: q.templateId } : {}),
          ...(q.athleteId ? { athleteId: q.athleteId } : {}),
          ...(q.teamId ? { teamId: q.teamId } : {}),
        }),
      ),
  },

  // --- gradings (row 2.34) ------------------------------------------------------------------
  gradings: {
    service: "development",
    endpoint: "GET /development/gradings",
    impl: (c) => async (q) =>
      wire<R<"gradings">>(
        (
          await c.enc.development.gradings({
            ...(q?.teamId ? { teamId: q.teamId } : {}),
            ...(q?.status ? { status: q.status } : {}),
          })
        ).sessions,
      ),
  },
  grading: {
    service: "development",
    endpoint: "GET /development/gradings/:id",
    impl: (c) => (id) => wire(c.enc.development.grading(id)),
  },
  gradingReadiness: {
    service: "development",
    endpoint: "GET /development/teams/:teamId/grading-readiness",
    impl: (c) => (teamId) => wire(c.enc.development.gradingReadiness(teamId)),
  },
  athleteGradings: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/gradings",
    impl: (c) => async (athleteId) =>
      wire<R<"athleteGradings">>((await c.enc.development.athleteGradings(athleteId)).entries),
  },
  createGrading: {
    service: "development",
    endpoint: "POST /development/gradings",
    impl: (c) => (i) =>
      wire(
        c.enc.development.createGrading({
          idempotencyKey: i.idempotencyKey,
          teamId: i.teamId,
          title: i.title,
          heldOn: i.heldOn,
          ...(i.examinerName !== undefined ? { examinerName: i.examinerName } : {}),
          ...(i.enrollmentIds ? { enrollmentIds: [...i.enrollmentIds] } : {}),
        }),
      ),
  },
  updateGrading: {
    service: "development",
    endpoint: "PUT /development/gradings/:id",
    impl: (c) => (i) =>
      wire(
        c.enc.development.updateGrading(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          ...(i.title !== undefined ? { title: i.title } : {}),
          ...(i.heldOn !== undefined ? { heldOn: i.heldOn } : {}),
          ...(i.examinerName !== undefined ? { examinerName: i.examinerName } : {}),
          ...(i.add ? { add: [...i.add] } : {}),
          ...(i.remove ? { remove: [...i.remove] } : {}),
        }),
      ),
  },
  recordGradingResult: {
    service: "development",
    endpoint: "PUT /development/gradings/:id/candidates/:candidateId/result",
    impl: (c) => (i) =>
      wire(
        c.enc.development.recordGradingResult(i.id, i.candidateId, {
          idempotencyKey: i.idempotencyKey,
          outcome: i.outcome,
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },
  completeGrading: {
    service: "development",
    endpoint: "PUT /development/gradings/:id/complete",
    impl: (c) => (i) =>
      wire(
        c.enc.development.completeGrading(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },
  cancelGrading: {
    service: "development",
    endpoint: "PUT /development/gradings/:id/cancel",
    impl: (c) => (i) =>
      wire(
        c.enc.development.cancelGrading(i.id, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
          reason: i.reason,
        }),
      ),
  },

  // --- player card extras (settings, special cards, photo) --------------------------------
  playerCardSettings: {
    service: "development",
    endpoint: "GET /development/player-card/settings",
    impl: (c) => () => wire(c.enc.development.playerCardSettings()),
  },
  savePlayerCardSettings: {
    service: "development",
    endpoint: "PUT /development/player-card/settings",
    impl: (c) => (i) =>
      wire(
        c.enc.development.savePlayerCardSettings({
          idempotencyKey: i.idempotencyKey,
          settings: { hideNumbersUnderAge: i.settings.hideNumbersUnderAge },
        }),
      ),
  },
  playerCardExtras: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/card-extras",
    impl: (c) => (athleteId) => wire(c.enc.development.playerCardExtras(athleteId)),
  },
  awardSpecialCard: {
    service: "development",
    endpoint: "POST /development/athletes/:athleteId/card-specials",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.awardSpecialCard(athleteId, rest));
    },
  },
  setCardPhoto: {
    service: "development",
    endpoint: "PUT /development/athletes/:athleteId/card-photo",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.setCardPhoto(athleteId, rest));
    },
  },
  createCardAvatar: {
    service: "development",
    endpoint: "PUT /development/athletes/:athleteId/card-avatar",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.createCardAvatar(athleteId, rest));
    },
  },

  // --- coach notes ---------------------------------------------------------------------------
  athleteNotes: {
    service: "development",
    endpoint: "GET /development/athletes/:athleteId/notes",
    impl: (c) => (athleteId, q) => wire(c.enc.development.athleteNotes(athleteId, { ...q })),
  },
  coachNotes: {
    service: "development",
    endpoint: "GET /development/notes",
    impl: (c) => (q) =>
      wire(
        c.enc.development.coachNotes({
          teamId: q?.teamId ?? undefined,
          cursor: q?.cursor,
          limit: q?.limit,
        }),
      ),
  },
  addCoachNote: {
    service: "development",
    endpoint: "POST /development/athletes/:athleteId/notes",
    impl: (c) => (i) => {
      const { athleteId, ...rest } = i;
      return wire(c.enc.development.addCoachNote(athleteId, rest));
    },
  },
  setCoachNoteVisibility: {
    service: "development",
    endpoint: "PUT /development/notes/:noteId/visibility",
    impl: (c) => (i) => {
      const { noteId, ...rest } = i;
      return wire(c.enc.development.setCoachNoteVisibility(noteId, rest));
    },
  },
};

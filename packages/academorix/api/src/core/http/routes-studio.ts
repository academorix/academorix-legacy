import type { AcademorixClient } from "../client";
import type { HttpRoutes } from "./routes";

/*
 * Coach Studio (services/academorix/coaching/studio): tactics boards, drills, session plans, lineups, what a
 * session has attached, and the athlete's "my role" cards. Spread into `HTTP_ROUTES`.
 *
 * Every method of `StudioApi` is mapped, so the "studio" service is coherent over http. The
 * wire types are checked against the contract in `services/platform/service-kit/__tests__/contracts.test.ts`.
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
const teamQuery = (q?: { teamId?: string }) => (q?.teamId ? { teamId: q.teamId } : {});

export const STUDIO_ROUTES: HttpRoutes = {
  studioTeams: {
    service: "studio",
    endpoint: "GET /studio/teams",
    impl: (c) => async () => wire<R<"studioTeams">>((await c.enc.studio.studioTeams()).teams),
  },
  studioSquad: {
    service: "studio",
    endpoint: "GET /studio/teams/:teamId/squad",
    impl: (c) => (i) =>
      wire(c.enc.studio.studioSquad(i.teamId, i.eventId ? { eventId: i.eventId } : {})),
  },

  // --- boards ------------------------------------------------------------------------------
  studioBoards: {
    service: "studio",
    endpoint: "GET /studio/boards",
    impl: (c) => async (q) =>
      wire<R<"studioBoards">>((await c.enc.studio.studioBoards(teamQuery(q))).boards),
  },
  studioBoard: {
    service: "studio",
    endpoint: "GET /studio/boards/:id",
    impl: (c) => (id) => wire(c.enc.studio.studioBoard(id)),
  },
  saveStudioBoard: {
    service: "studio",
    endpoint: "POST /studio/boards",
    impl: (c) => (i) => wire(c.enc.studio.saveStudioBoard(w(i))),
  },
  recordStudioBoardBatches: {
    service: "studio",
    endpoint: "POST /studio/boards/:id/batches",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.recordStudioBoardBatches(i.id, {
          idempotencyKey: i.idempotencyKey,
          batches: w(i.batches),
        }),
      ),
  },

  proposeStudioBoardChanges: {
    service: "studio",
    endpoint: "POST /studio/ai/proposals",
    impl: (c) => (i) => wire(c.enc.studio.proposeStudioBoardChanges(w(i))),
  },
  draftStudioSession: {
    service: "studio",
    endpoint: "POST /studio/ai/session-draft",
    impl: (c) => (i) => wire(c.enc.studio.draftStudioSession(w(i))),
  },

  // --- drills ------------------------------------------------------------------------------
  studioDrills: {
    service: "studio",
    endpoint: "GET /studio/drills",
    impl: (c) => async (q) =>
      wire<R<"studioDrills">>(
        (
          await c.enc.studio.studioDrills({
            ...(q?.q ? { q: q.q } : {}),
            ...(q?.sportKey ? { sportKey: q.sportKey } : {}),
            ...(q?.category ? { category: q.category } : {}),
            ...(q?.source ? { source: q.source } : {}),
          })
        ).drills,
      ),
  },
  saveStudioDrill: {
    service: "studio",
    endpoint: "POST /studio/drills",
    impl: (c) => (i) => wire(c.enc.studio.saveStudioDrill(w(i))),
  },
  forkStudioDrill: {
    service: "studio",
    endpoint: "POST /studio/drills/:id/fork",
    impl: (c) => (i) =>
      wire(c.enc.studio.forkStudioDrill(i.id, { idempotencyKey: i.idempotencyKey })),
  },

  // --- session plans -----------------------------------------------------------------------
  studioPlans: {
    service: "studio",
    endpoint: "GET /studio/plans",
    impl: (c) => async (q) =>
      wire<R<"studioPlans">>((await c.enc.studio.studioPlans(teamQuery(q))).plans),
  },
  studioPlan: {
    service: "studio",
    endpoint: "GET /studio/plans/:id",
    impl: (c) => (id) => wire(c.enc.studio.studioPlan(id)),
  },
  saveStudioPlan: {
    service: "studio",
    endpoint: "POST /studio/plans",
    impl: (c) => (i) => wire(c.enc.studio.saveStudioPlan(w(i))),
  },

  // --- curricula (row 2.34) -------------------------------------------------------------------
  studioCurricula: {
    service: "studio",
    endpoint: "GET /studio/curricula",
    impl: (c) => async (q) =>
      wire(
        (
          await c.enc.studio.studioCurricula({
            ...(q?.sportKey ? { sportKey: q.sportKey } : {}),
            ...(q?.teamId ? { teamId: q.teamId } : {}),
          })
        ).curricula,
      ),
  },
  studioCurriculum: {
    service: "studio",
    endpoint: "GET /studio/curricula/:id",
    impl: (c) => (id) => wire(c.enc.studio.studioCurriculum(id)),
  },
  saveStudioCurriculum: {
    service: "studio",
    endpoint: "POST /studio/curricula",
    impl: (c) => (i) => wire(c.enc.studio.saveStudioCurriculum(w(i))),
  },
  archiveStudioCurriculum: {
    service: "studio",
    endpoint: "PUT /studio/curricula/:id/archive",
    impl: (c) => (i) =>
      wire(c.enc.studio.archiveStudioCurriculum(i.id, { idempotencyKey: i.idempotencyKey })),
  },
  planFromCurriculumUnit: {
    service: "studio",
    endpoint: "POST /studio/curricula/:id/units/:unitId/plan",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.planFromCurriculumUnit(i.id, i.unitId, {
          idempotencyKey: i.idempotencyKey,
          teamId: i.teamId,
          ...(i.title !== undefined ? { title: i.title } : {}),
        }),
      ),
  },

  // --- lineups -----------------------------------------------------------------------------
  studioLineups: {
    service: "studio",
    endpoint: "GET /studio/lineups",
    impl: (c) => async (q) =>
      wire<R<"studioLineups">>((await c.enc.studio.studioLineups(teamQuery(q))).lineups),
  },
  studioLineup: {
    service: "studio",
    endpoint: "GET /studio/lineups/:id",
    impl: (c) => (id) => wire(c.enc.studio.studioLineup(id)),
  },
  saveStudioLineup: {
    service: "studio",
    endpoint: "POST /studio/lineups",
    impl: (c) => (i) => wire(c.enc.studio.saveStudioLineup(w(i))),
  },

  // --- academy formations (row 2.67) ------------------------------------------------------
  studioFormations: {
    service: "studio",
    endpoint: "GET /studio/formations",
    impl: (c) => async (q) =>
      wire<R<"studioFormations">>(
        (await c.enc.studio.studioFormations(q?.sportKey ? { sportKey: q.sportKey } : {}))
          .formations,
      ),
  },
  saveStudioFormation: {
    service: "studio",
    endpoint: "POST /studio/formations",
    impl: (c) => (i) => {
      const fields = {
        idempotencyKey: i.idempotencyKey,
        name: i.name,
        area: i.area,
        phase: i.phase,
        slots: i.slots.map((s) => ({ ...s })),
      };
      return wire(
        i.id
          ? c.enc.studio.updateStudioFormation(i.id, { ...fields, version: i.version ?? 0 })
          : c.enc.studio.createStudioFormation({
              ...fields,
              sportKey: i.sportKey,
              format: i.format,
            }),
      );
    },
  },

  // --- studio props (row 12.25) -------------------------------------------------------------
  studioProps: {
    service: "studio",
    endpoint: "GET /studio/props",
    impl: (c) => async () => wire<R<"studioProps">>((await c.enc.studio.studioProps()).props),
  },
  createStudioProp: {
    service: "studio",
    endpoint: "POST /studio/props",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.createStudioProp({
          idempotencyKey: i.idempotencyKey,
          kind: i.kind,
          name: i.name,
          imageFileId: i.imageFileId,
        }),
      ),
  },
  archiveStudioProp: {
    service: "studio",
    endpoint: "PUT /studio/props/:id/archive",
    impl: (c) => async (i) => {
      await c.enc.studio.archiveStudioProp(i.id, { idempotencyKey: i.idempotencyKey });
      return { archived: true } as const;
    },
  },

  // --- archive, sessions -------------------------------------------------------------------
  archiveStudioItem: {
    service: "studio",
    endpoint: "PUT /studio/items/:kind/:id/archive",
    impl: (c) => async (i) => {
      await c.enc.studio.archiveStudioItem(i.kind, i.id, { idempotencyKey: i.idempotencyKey });
      return { archived: true } as const;
    },
  },
  sessionStudio: {
    service: "studio",
    endpoint: "GET /studio/sessions/:eventId",
    impl: (c) => (eventId) => wire(c.enc.studio.sessionStudio(eventId)),
  },
  attachToSession: {
    service: "studio",
    endpoint: "POST /studio/attach",
    impl: (c) => async (i) =>
      wire<R<"attachToSession">>(
        (
          await c.enc.studio.attachToSession({
            idempotencyKey: i.idempotencyKey,
            kind: i.kind,
            id: i.id,
            eventId: i.eventId,
          })
        ).session,
      ),
  },

  // --- the athlete's (and guardian's) role cards -------------------------------------------
  myRoles: {
    service: "studio",
    endpoint: "GET /studio/my-roles",
    impl: (c) => async () => wire<R<"myRoles">>((await c.enc.studio.myRoles()).roles),
  },
  myRole: {
    service: "studio",
    endpoint: "GET /studio/my-roles/:id",
    impl: (c) => (i) =>
      wire(c.enc.studio.myRole(i.id, i.athleteId ? { athleteId: i.athleteId } : {})),
  },

  // --- shot & event maps (row 12.24) ----------------------------------------------------------
  tagMapEvent: {
    service: "studio",
    endpoint: "POST /studio/map-events",
    impl: (c) => (i) => wire(c.enc.studio.tagMapEvent(w(i))),
  },
  voidMapEvent: {
    service: "studio",
    endpoint: "PUT /studio/map-events/:id/void",
    impl: (c) => (i) =>
      wire(c.enc.studio.voidMapEvent(i.id, { idempotencyKey: i.idempotencyKey, voided: i.voided })),
  },
  teamEventMap: {
    service: "studio",
    endpoint: "GET /studio/teams/:teamId/event-map",
    impl: (c) => async (i) =>
      wire<R<"teamEventMap">>(
        (await c.enc.studio.teamEventMap(i.teamId, i.sessionId ? { sessionId: i.sessionId } : {}))
          .maps,
      ),
  },
  athleteEventMap: {
    service: "studio",
    endpoint: "GET /studio/athletes/:athleteId/event-map",
    impl: (c) => async (athleteId) =>
      wire<R<"athleteEventMap">>((await c.enc.studio.athleteEventMap(athleteId)).maps),
  },

  // --- season plan (rows 32-34) ---------------------------------------------------------------
  studioSeason: {
    service: "studio",
    endpoint: "GET /studio/teams/:teamId/season",
    impl: (c) => (teamId) => wire(c.enc.studio.studioSeason(teamId)),
  },
  studioSeasonWeek: {
    service: "studio",
    endpoint: "GET /studio/teams/:teamId/season/weeks/:week",
    impl: (c) => (i) => wire(c.enc.studio.studioSeasonWeek(i.teamId, i.week)),
  },
  saveStudioSeasonWeek: {
    service: "studio",
    endpoint: "POST /studio/teams/:teamId/season/weeks/:week",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.saveStudioSeasonWeek(i.teamId, i.week, {
          idempotencyKey: i.idempotencyKey,
          theme: i.theme,
          note: i.note,
          ...(i.copyTo ? { copyTo: [...i.copyTo] } : {}),
          version: i.version,
        }),
      ),
  },
  saveStudioSeasonPhase: {
    service: "studio",
    endpoint: "POST /studio/teams/:teamId/season/phases",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.saveStudioSeasonPhase(i.teamId, {
          idempotencyKey: i.idempotencyKey,
          ...(i.phaseId !== undefined ? { phaseId: i.phaseId } : {}),
          name: i.name,
          firstWeek: i.firstWeek,
          lastWeek: i.lastWeek,
          version: i.version,
        }),
      ),
  },
  removeStudioSeasonPhase: {
    service: "studio",
    endpoint: "POST /studio/teams/:teamId/season/phases/:phaseId/remove",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.removeStudioSeasonPhase(i.teamId, i.phaseId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },
  startStudioSeason: {
    service: "studio",
    endpoint: "POST /studio/teams/:teamId/season/start",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.startStudioSeason(i.teamId, {
          idempotencyKey: i.idempotencyKey,
          from: i.from,
          ...(i.curriculumId !== undefined ? { curriculumId: i.curriculumId } : {}),
          ...(i.replace !== undefined ? { replace: i.replace } : {}),
          version: i.version,
        }),
      ),
  },

  // --- version history (row 5) ----------------------------------------------------------------
  studioBoardVersions: {
    service: "studio",
    endpoint: "GET /studio/boards/:id/versions",
    impl: (c) => (id) => wire(c.enc.studio.studioBoardVersions(id)),
  },
  studioBoardVersion: {
    service: "studio",
    endpoint: "GET /studio/boards/:id/versions/:versionId",
    impl: (c) => (i) => wire(c.enc.studio.studioBoardVersion(i.id, i.versionId)),
  },
  restoreStudioBoardVersion: {
    service: "studio",
    endpoint: "POST /studio/boards/:id/versions/:versionId/restore",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.restoreStudioBoardVersion(i.id, i.versionId, {
          idempotencyKey: i.idempotencyKey,
          version: i.version,
        }),
      ),
  },

  // --- plan staff (row 26) --------------------------------------------------------------------
  studioPlanStaff: {
    service: "studio",
    endpoint: "GET /studio/plans/:id/staff",
    impl: (c) => (id) => wire(c.enc.studio.studioPlanStaff(id)),
  },
  sendStudioPlanToCoaches: {
    service: "studio",
    endpoint: "POST /studio/plans/:id/send-to-coaches",
    impl: (c) => (i) =>
      wire(
        c.enc.studio.sendStudioPlanToCoaches(i.id, {
          idempotencyKey: i.idempotencyKey,
          ...(i.staffIds ? { staffIds: [...i.staffIds] } : {}),
          ...(i.note !== undefined ? { note: i.note } : {}),
        }),
      ),
  },
};

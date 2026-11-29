/**
 * Coach Studio API — tactics boards, drills, session plans and match-day lineups.
 * Separate from the Agenda: the Agenda owns *when / where / who*; Studio owns *what
 * happens inside*. The one link is attaching a plan or lineup to a session.
 *
 * Reads: coaches (their teams), console staff (every team), athletes (only what's
 * shared with them, via `myRoles`). Writes: the team's coaches and console
 * owner/admin; `own` drills by their owner. Every write carries an idempotency key and
 * boards/plans/lineups use optimistic locking (`version`).
 */
import type {
  Availability,
  BatchSummary,
  BoardOrigin,
  BoardPlanContext,
  InjuryStatus,
  BoardContent,
  CurriculumStatus,
  CurriculumUnit,
  Drill,
  DrillCategory,
  Formation,
  FormationDraft,
  DrillDraft,
  DrillSource,
  EligibilityStatus,
  Id,
  Iso,
  Lineup,
  LineupContent,
  MapEvent,
  MyRole,
  PlanChangeNote,
  PlanContent,
  PlanGroup,
  RsvpStatus,
  SessionPlan,
  SportKey,
  StudioBoard,
  StudioAiOp,
  StudioPropKind,
  SurfaceId,
} from "@academorix/domain";

import type { TeamRef } from "../client";
import type { Idempotent } from "../core/idempotency";

/** Studio AI's answer: an AI-labelled proposal to preview, then apply or reject. */
export interface StudioAiProposal {
  id: string;
  summary: string;
  ops: readonly StudioAiOp[];
  /** Proposed ops that didn't fit this board. */
  skipped: number;
  preview: BoardContent;
  aiGenerated: boolean;
  model: string;
  /**
   * The credits line (ADR 0038 §11), from the ledger while token pricing is on (null otherwise):
   * this proposal's credits, what the coach has left this month and what that is "of", and
   * whether they are at 80% of their own cap. Each op may carry its `reason`.
   */
  credits: number | null;
  remaining: number | null;
  allowance: number | null;
  nearCap: boolean;
}

/** One drill's board proposal in a session draft (source `ai`; Keep replays `ops`). */
export interface StudioSessionDraftProposal {
  id: string;
  name: string;
  source: string;
  ops: readonly StudioAiOp[];
  skipped: number;
  preview: BoardContent;
}

export interface StudioSessionDraftBlock {
  id: string;
  phase: string;
  title: string;
  durationMin: number;
  intensity: number;
  notes: string | null;
  proposal: StudioSessionDraftProposal | null;
}

/** Academorix AI's session draft (`ai.studio.sessionDraft`): nothing is saved. */
export interface StudioSessionDraft {
  id: string;
  objectives: string;
  minutes: number;
  blocks: readonly StudioSessionDraftBlock[];
  /** Athletes whose data could be included (AI consent given) / left out. */
  consented: number;
  withheld: number;
  aiGenerated: boolean;
  model: string;
}

export interface StudioTeam extends TeamRef {
  canEdit: boolean;
}

export interface StudioBoardSummary {
  id: Id<"board">;
  title: string;
  sportKey: SportKey;
  mode: BoardContent["mode"];
  surfaceId: SurfaceId | null;
  team: TeamRef | null;
  tokens: number;
  frames: number;
  sharedWithAthletes: boolean;
  drillId: Id<"drill"> | null;
  updatedAt: Iso;
}

export interface StudioBoardView extends StudioBoard {
  team: TeamRef | null;
  canEdit: boolean;
  /** "video": opened from a match video moment, so it stays with the team's staff (never shared). */
  origin: BoardOrigin;
  /** The session plan this drill's board belongs to (the session strip); null for a free board. */
  plan: BoardPlanContext | null;
}

/** A squad member as the board / lineup builder shows them. */
export interface StudioPlayer {
  athleteId: Id<"athlete">;
  name: string;
  /** Short label for a token ("Adam K."). */
  label: string;
  number: number | null;
  position: string | null;
  /** RSVP for the chosen session, when one is given. */
  rsvp: RsvpStatus | null;
  availability: Availability;
  /** Why they're doubtful / unavailable, in words. */
  availabilityNote: string | null;
  /** Medical (M11): available / injured / cleared (null when unknown). Never clinical detail. */
  medicalStatus?: InjuryStatus | null;
  eligibility: EligibilityStatus | null;
  /**
   * The stylised avatar's render (row 12.25), an `avatar_render` file to sign through
   * `downloadUrl` (`useFileDownloadUrl`). Present only while the athlete's photo consent stands
   * and an avatar exists; null otherwise, and the token is drawn as before.
   */
  avatarFileId?: Id<"file"> | null;
}

/**
 * A Studio prop (row 12.25): a kit, ball, cones or trophy made by an image→3D provider from a
 * reference image of the object (never a person). Placed on a board as equipment with a
 * `prop` ref; both files are private and signed per viewer.
 */
export interface StudioProp {
  id: Id<"studioProp">;
  kind: StudioPropKind;
  name: string;
  /** The reference image (`studio_prop_image`); sign it through `downloadUrl`. */
  imageFileId: Id<"file">;
  /** The provider's model (GLB, `studio_prop_model`). */
  modelFileId: Id<"file">;
  createdBy: Id<"user">;
  createdAt: Iso;
  /** Its creator or an academy editor may archive it. */
  canEdit: boolean;
}

export interface StudioSquad {
  team: TeamRef;
  eventId: Id<"event"> | null;
  players: readonly StudioPlayer[];
}

export interface StudioPlanSummary {
  id: Id<"sessionPlan">;
  title: string;
  sportKey: SportKey;
  team: TeamRef | null;
  eventId: Id<"event"> | null;
  blocks: number;
  minutes: number;
  updatedAt: Iso;
  /** The attached session's start; null when the plan is not attached. */
  startsAt: Iso | null;
  /** Σ block minutes × intensity 1-5; null when the plan has no blocks. */
  load: number | null;
}

export interface StudioPlanView extends SessionPlan {
  /** Squad groups and their coaches (row 26); [] when the plan has none. */
  groups: PlanGroup[];
  team: TeamRef | null;
  canEdit: boolean;
  /** The attached session, for its time and length. */
  session: StudioSessionRef | null;
  /**
   * Who a save took out of the groups (a player who left the squad, a coach no longer on the
   * team), newest first, with their ids; [] when no save has pruned anyone.
   */
  changeNotes: readonly PlanChangeNote[];
}

export interface StudioSessionRef {
  id: Id<"event">;
  title: string;
  kind: string;
  startsAt: Iso;
  endsAt: Iso;
  minutes: number;
}

export interface StudioLineupSummary {
  id: Id<"lineup">;
  title: string;
  sportKey: SportKey;
  team: TeamRef;
  eventId: Id<"event"> | null;
  formationId: string | null;
  starters: number;
  bench: number;
  updatedAt: Iso;
}

/** An academy formation (row 2.67): pass a list of these as `custom` to `formation()`. */
export interface StudioFormation extends Formation {
  sportKey: SportKey;
  version: number;
  ownerUserId: Id<"user">;
  updatedAt: Iso;
  canEdit: boolean;
  /** Live lineups that use it ("Used in 6 lineups"); they keep the version they were picked at. */
  usedInLineups: number;
}

export interface StudioLineupView extends Lineup {
  team: TeamRef;
  canEdit: boolean;
  session: StudioSessionRef | null;
  /** The academy formation at the lineup's pinned version (absent for a built-in). */
  formation?: StudioFormation | null;
}

export interface StudioDrillView extends Drill {
  canEdit: boolean;
  /** Who changed it last ("edited by"); null when not known (saved before it was kept). */
  updatedByName: string | null;
  /** Live session plans that use it ("In 3 session plans"). */
  usedInPlans: number;
}

export interface StudioDrillQuery {
  q?: string;
  sportKey?: SportKey;
  category?: DrillCategory;
  source?: DrillSource;
}

/** What a session has attached from Studio. */
export interface SessionStudio {
  eventId: Id<"event">;
  plan: StudioPlanSummary | null;
  lineup: StudioLineupSummary | null;
  /** Plans / lineups for the same team that could be attached. */
  attachable: { plans: readonly StudioPlanSummary[]; lineups: readonly StudioLineupSummary[] };
  canEdit: boolean;
}

/** One board or lineup where the signed-in athlete has a part. */
export interface MyRoleCard {
  kind: "board" | "lineup";
  /** Whose role (the athlete themself, or a guardian's child). */
  athleteId: Id<"athlete">;
  athleteName: string;
  id: Id<"board"> | Id<"lineup">;
  title: string;
  sportKey: SportKey;
  team: TeamRef | null;
  /** The athlete's position / role code, when they have one. */
  role: string | null;
  note: string | null;
  updatedAt: Iso;
}

export interface MyRoleView {
  athleteId: Id<"athlete">;
  kind: "board" | "lineup";
  id: Id<"board"> | Id<"lineup">;
  title: string;
  sportKey: SportKey;
  team: TeamRef | null;
  /** The board to draw (a lineup is drawn as its formation). */
  content: BoardContent;
  role: MyRole | null;
  /** For set boards: the athlete's lane group. */
  lane: string | null;
  updatedAt: Iso;
}

export type BoardDraft = {
  id?: Id<"board">;
  title: string;
  sportKey: SportKey;
  teamId: Id<"team"> | null;
  content: BoardContent;
  sharedWithAthletes: boolean;
  drillId?: Id<"drill"> | null;
  /** Required on update (optimistic lock). */
  version?: number;
  /** Where a new board came from ("video": a match video moment). Kept as created. */
  origin?: BoardOrigin;
  /**
   * The operation batches committed since the last save (`summarizeBatches`): one audit event
   * each, ids and counts only.
   */
  batches?: readonly BatchSummary[];
};

export type PlanDraft = PlanContent & {
  id?: Id<"sessionPlan">;
  title: string;
  sportKey: SportKey;
  teamId: Id<"team"> | null;
  version?: number;
};

export type LineupDraft = LineupContent & {
  id?: Id<"lineup">;
  title: string;
  teamId: Id<"team">;
  eventId: Id<"event"> | null;
  surfaceId: SurfaceId | null;
  sharedWithAthletes: boolean;
  version?: number;
};

export type StudioItemKind = "board" | "drill" | "plan" | "lineup" | "formation";

// --- curricula (row 2.34) ------------------------------------------------------------------------

export interface CurriculumSummary {
  id: Id<"curriculum">;
  sportKey: SportKey;
  title: string;
  /** "" = every level. */
  level: string;
  /** "" = every age group. */
  ageGroup: string;
  status: CurriculumStatus;
  units: number;
  drillCount: number;
  minutes: number;
  updatedByName: string;
  updatedAt: Iso;
  version: number;
}

/** A drill a unit names, as the library has it now. */
export interface CurriculumDrillInfoView {
  id: Id<"drill">;
  title: string;
  category: DrillCategory;
  durationMin: number;
  intensity: number;
}

export interface CurriculumView extends CurriculumSummary {
  content: { summary: string; units: readonly CurriculumUnit[] };
  /** Every library drill the units name (one missing here has left the library). */
  library: readonly CurriculumDrillInfoView[];
  /** Per unit, in order. */
  totals: readonly { unitId: string; drills: number; minutes: number }[];
  archivedAt: Iso | null;
  /** The caller is an academy editor and it isn't archived. */
  canEdit: boolean;
}

export interface CurriculumDraftInput {
  id?: Id<"curriculum">;
  sportKey: SportKey;
  title: string;
  level: string;
  ageGroup: string;
  status: CurriculumStatus;
  summary: string;
  units: readonly CurriculumUnit[];
  /** Required on update (optimistic lock). */
  version?: number;
}

export interface StudioApi {
  /** Curricula: published for every coach, drafts too for academy editors. `teamId` = fits it. */
  studioCurricula(query?: {
    sportKey?: SportKey;
    teamId?: Id<"team">;
  }): Promise<readonly CurriculumSummary[]>;
  studioCurriculum(id: Id<"curriculum">): Promise<CurriculumView>;
  /** Academy editors (`studio.academy.edit`). */
  saveStudioCurriculum(input: Idempotent & CurriculumDraftInput): Promise<CurriculumView>;
  archiveStudioCurriculum(input: Idempotent & { id: Id<"curriculum"> }): Promise<CurriculumView>;
  /** One unit as a session plan (one block per drill) for a team, or a personal plan. */
  planFromCurriculumUnit(
    input: Idempotent & {
      id: Id<"curriculum">;
      unitId: string;
      teamId: Id<"team"> | null;
      title?: string;
    },
  ): Promise<StudioPlanView>;

  /** Teams the caller can plan for (coach: their teams; console: every team). */
  studioTeams(): Promise<readonly StudioTeam[]>;
  studioSquad(input: { teamId: Id<"team">; eventId?: Id<"event"> | null }): Promise<StudioSquad>;

  studioBoards(query?: { teamId?: Id<"team"> }): Promise<readonly StudioBoardSummary[]>;
  studioBoard(id: Id<"board">): Promise<StudioBoardView>;
  /** Creates (no id) or updates (id + version). `aborted` when someone saved first. */
  saveStudioBoard(input: Idempotent & BoardDraft): Promise<StudioBoardView>;
  /**
   * Live Boards: report committed operation batches (no save carries them while the server
   * persists the document). Editors of the board only.
   */
  recordStudioBoardBatches(
    input: Idempotent & { id: Id<"board">; batches: readonly BatchSummary[] },
  ): Promise<{ recorded: number }>;
  /**
   * Studio AI: proposed edits to the board on screen and a preview — nothing is saved. Apply
   * replays `ops` with `applyAiOps` (undoable), then the normal save; reject discards it.
   */
  proposeStudioBoardChanges(
    input: Idempotent & { content: BoardContent; instruction: string; locale: string },
  ): Promise<StudioAiProposal>;
  /**
   * Studio session draft (`ai.studio.sessionDraft`; not_found while it is off): warm-up, drills,
   * game, cool-down for the coach's team, with a board proposal per drill. Nothing is saved.
   */
  draftStudioSession(
    input: Idempotent & {
      teamId: string;
      content?: BoardContent | null;
      focus?: string | null;
      minutes?: number | null;
      locale: string;
    },
  ): Promise<StudioSessionDraft>;

  studioDrills(query?: StudioDrillQuery): Promise<readonly StudioDrillView[]>;
  saveStudioDrill(
    input: Idempotent &
      DrillDraft & {
        id?: Id<"drill">;
        sportKey: SportKey;
        boardId?: Id<"board"> | null;
        version?: number;
      },
  ): Promise<StudioDrillView>;
  /** Copies a template / academy drill (and its diagram) into the caller's own drills. */
  forkStudioDrill(input: Idempotent & { id: Id<"drill"> }): Promise<StudioDrillView>;

  studioPlans(query?: { teamId?: Id<"team"> }): Promise<readonly StudioPlanSummary[]>;
  studioPlan(id: Id<"sessionPlan">): Promise<StudioPlanView>;
  saveStudioPlan(input: Idempotent & PlanDraft): Promise<StudioPlanView>;

  studioLineups(query?: { teamId?: Id<"team"> }): Promise<readonly StudioLineupSummary[]>;
  studioLineup(id: Id<"lineup">): Promise<StudioLineupView>;
  saveStudioLineup(input: Idempotent & LineupDraft): Promise<StudioLineupView>;

  /** The academy's own formations (row 2.67), for one sport or all. Staff only. */
  studioFormations(query?: { sportKey?: SportKey }): Promise<readonly StudioFormation[]>;
  /**
   * Creates (no id) or edits (id + version — every edit bumps the version; lineups keep the
   * one they were picked against). `invalid_argument` when the slots don't fill the format.
   */
  saveStudioFormation(
    input: Idempotent & FormationDraft & { id?: string; version?: number },
  ): Promise<StudioFormation>;

  /** The academy's props (row 12.25), by name; archived ones are left out. Studio users. */
  studioProps(): Promise<readonly StudioProp[]>;
  /**
   * Makes a prop from a clean `studio_prop_image` the caller uploaded (`useFileUpload`): the
   * local fake provider until the owner picks a real one. `invalid_argument` for an unknown
   * kind, an empty or long name, or an image that isn't the caller's prop image;
   * `already_exists` when that image already made a prop.
   */
  createStudioProp(
    input: Idempotent & { kind: StudioPropKind; name: string; imageFileId: Id<"file"> },
  ): Promise<StudioProp>;
  /** Archives a prop (its creator or an academy editor). Boards that placed it keep it. */
  archiveStudioProp(input: Idempotent & { id: Id<"studioProp"> }): Promise<{ archived: true }>;

  /**
   * Archives (never hard-deletes) a board, drill, plan, lineup or academy formation (a lineup that
   * uses an archived formation keeps its pinned version).
   */
  archiveStudioItem(
    input: Idempotent & { kind: StudioItemKind; id: string },
  ): Promise<{ archived: true }>;

  /** Attaches (or with `eventId: null`, detaches) a plan / lineup to a calendar session. */
  attachToSession(
    input: Idempotent & {
      kind: "plan" | "lineup";
      id: Id<"sessionPlan"> | Id<"lineup">;
      eventId: Id<"event"> | null;
    },
  ): Promise<SessionStudio | null>;
  sessionStudio(eventId: Id<"event">): Promise<SessionStudio>;

  /** Athlete (and guardians, for their children): shared boards and lineups they're on. */
  myRoles(): Promise<readonly MyRoleCard[]>;
  myRole(input: { id: Id<"board"> | Id<"lineup">; athleteId?: Id<"athlete"> }): Promise<MyRoleView>;

  /**
   * Shot & event maps (row 12.24). Tag is the second tap of two-tap tagging (the team's
   * coaches, owner / admin); void / restore is the server side of undo / redo — nothing is
   * deleted. A team map is staff only; an athlete's map also answers the athlete and their
   * guardians (who never see voided tags).
   */
  tagMapEvent(input: Idempotent & MapEventDraft): Promise<MapEventView>;
  voidMapEvent(input: Idempotent & { id: Id<"mapEvent">; voided: boolean }): Promise<MapEventView>;
  teamEventMap(input: {
    teamId: Id<"team">;
    sessionId?: Id<"event"> | Id<"fixture">;
  }): Promise<readonly EventMapView[]>;
  athleteEventMap(athleteId: Id<"athlete">): Promise<readonly EventMapView[]>;

  /**
   * The season plan (rows 32-34): a team's weeks with Schedule's sessions, the plans attached to
   * them, breaks, and the coaches' phases and week themes. The team's coaches and console staff
   * read; its editors write. Every edit sends `version` (0 before the first) and answers the grid.
   */
  studioSeason(teamId: Id<"team">): Promise<StudioSeason>;
  studioSeasonWeek(input: { teamId: Id<"team">; week: string }): Promise<StudioSeasonWeekView>;
  saveStudioSeasonWeek(
    input: Idempotent & {
      teamId: Id<"team">;
      week: string;
      theme: string;
      note: string;
      copyTo?: readonly string[];
      version: number;
    },
  ): Promise<StudioSeason>;
  saveStudioSeasonPhase(
    input: Idempotent & {
      teamId: Id<"team">;
      phaseId?: string | null;
      name: string;
      firstWeek: string;
      lastWeek: string;
      version: number;
    },
  ): Promise<StudioSeason>;
  removeStudioSeasonPhase(
    input: Idempotent & { teamId: Id<"team">; phaseId: string; version: number },
  ): Promise<StudioSeason>;
  /** From a published curriculum or last season's plan; `replace` when the plan isn't empty. */
  startStudioSeason(
    input: Idempotent & {
      teamId: Id<"team">;
      from: "curriculum" | "last_season";
      curriculumId?: Id<"curriculum"> | null;
      replace?: boolean;
      version: number;
    },
  ): Promise<StudioSeason>;

  /** Version history (row 5): newest first; `canRestore` for the board's editors. */
  studioBoardVersions(
    id: Id<"board">,
  ): Promise<{ versions: readonly StudioBoardVersion[]; canRestore: boolean }>;
  studioBoardVersion(input: {
    id: Id<"board">;
    versionId: string;
  }): Promise<StudioBoardVersionView>;
  /** Makes an earlier version current again, as a new version (`version` = the board's now). */
  restoreStudioBoardVersion(
    input: Idempotent & { id: Id<"board">; versionId: string; version: number },
  ): Promise<StudioBoardView>;

  /** A plan's coaches and squad groups (row 26), names read per request. */
  studioPlanStaff(id: Id<"sessionPlan">): Promise<StudioPlanStaff>;
  /** "Send to assistant coaches": one Messages conversation with the team's other coaches. */
  sendStudioPlanToCoaches(
    input: Idempotent & { id: Id<"sessionPlan">; staffIds?: readonly string[]; note?: string },
  ): Promise<{ threadId: string; sentTo: number }>;
}

/** The academy's season a team's season plan is for (Schedule's calendar). */
export interface StudioSeasonRef {
  /** Schedule's season id, or `dates:<startsOn>`. */
  key: string;
  id: string | null;
  name: string;
  startsOn: string;
  endsOn: string;
}

export interface StudioSeasonPhase {
  id: string;
  name: string;
  /** Monday of the first and last week (YYYY-MM-DD). */
  firstWeek: string;
  lastWeek: string;
}

export interface StudioSeasonSession {
  id: string;
  title: string;
  kind: string;
  startsAt: Iso;
  endsAt: Iso;
  /** 0 = Monday … 6 = Sunday, academy-local. */
  weekday: number;
}

export interface StudioSeasonPlanRef {
  id: string;
  title: string;
  startsAt: Iso;
  minutes: number;
  load: number;
  weekday: number;
}

export interface StudioSeasonBreak {
  id: string;
  kind: string;
  name: string;
  startsOn: string;
  endsOn: string;
  closed: boolean;
}

export interface StudioSeasonWeek {
  /** Monday, YYYY-MM-DD. */
  week: string;
  index: number;
  phaseId: string | null;
  theme: string;
  note: string;
  sessions: readonly StudioSeasonSession[];
  plans: readonly StudioSeasonPlanRef[];
  breaks: readonly StudioSeasonBreak[];
  minutes: number;
  load: number;
}

/** A team's season grid (rows 32-34): `season` is null until the academy's calendar has dates. */
export interface StudioSeason {
  team: TeamRef;
  season: StudioSeasonRef | null;
  timeZone: string;
  phases: readonly StudioSeasonPhase[];
  weeks: readonly StudioSeasonWeek[];
  /** 0 before the first save (send it back with every edit). */
  version: number;
  updatedAt: Iso | null;
  canEdit: boolean;
  lastSeason: { key: string; name: string; startsOn: string } | null;
}

export interface StudioSeasonWeekView {
  team: TeamRef;
  season: StudioSeasonRef;
  week: string;
  index: number;
  phase: StudioSeasonPhase | null;
  theme: string;
  note: string;
  days: readonly {
    date: string;
    weekday: number;
    sessions: readonly StudioSeasonSession[];
    plans: readonly StudioSeasonPlanRef[];
  }[];
  breaks: readonly StudioSeasonBreak[];
  minutes: number;
  load: number;
  previousWeek: string | null;
  nextWeek: string | null;
  version: number;
  canEdit: boolean;
}

/** One saved version of a board (row 5). */
export interface StudioBoardVersion {
  id: string;
  version: number;
  title: string;
  /** save | live | restore */
  source: string;
  /** Empty for the version kept from before history existed. */
  savedByName: string;
  savedAt: Iso;
  current: boolean;
  tokens: number;
  frames: number;
}

export interface StudioBoardVersionView extends StudioBoardVersion {
  boardId: Id<"board">;
  content: BoardContent;
}

/** A plan's coaches and squad groups with names, read per request (row 26). */
export interface StudioPlanStaff {
  planId: Id<"sessionPlan">;
  coaches: readonly {
    staffId: string;
    userId: string | null;
    name: string;
    title: string;
    role: string;
    you: boolean;
  }[];
  groups: readonly {
    id: string;
    name: string;
    coach: { staffId: string; name: string } | null;
    players: readonly { athleteId: Id<"athlete">; label: string }[];
  }[];
  canSend: boolean;
}

/** What two-tap tagging sends: `MapEvent` without the server-minted id, plus the team. */
export type MapEventDraft = Omit<MapEvent, "id"> & { teamId: Id<"team"> };

export interface MapEventView extends Omit<MapEvent, "id"> {
  id: Id<"mapEvent">;
  teamId: Id<"team">;
  /** Undone; still listed for staff so redo can restore it. */
  voided: boolean;
}

export interface EventMapTally {
  attempts: number;
  successes: number;
  /** null with no attempts. */
  pct: number | null;
}

/** One sport's map: events (incl. voided, for staff) and aggregations over the live ones. */
export interface EventMapView {
  sportKey: SportKey;
  events: readonly MapEventView[];
  zones: readonly (EventMapTally & { zone: string })[];
  trend: readonly (EventMapTally & { sessionId: string })[];
  /** Attempt counts, row-major, `heatCols` × `heatRows` (row 0 at the target end). */
  heat: readonly number[];
  heatCols: number;
  heatRows: number;
}

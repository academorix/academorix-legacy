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
  InjuryStatus,
  BoardContent,
  Drill,
  DrillCategory,
  FormatKey,
  Formation,
  FormationArea,
  FormationSlot,
  DrillDraft,
  DrillSource,
  EligibilityStatus,
  Id,
  Iso,
  Lineup,
  LineupContent,
  MyRole,
  PlanContent,
  RsvpStatus,
  SessionPlan,
  SportKey,
  StudioBoard,
  SurfaceId,
} from "@academorix/domain";

import type { TeamRef } from "./client";

interface Idempotent {
  idempotencyKey: string;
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
}

export interface StudioPlanView extends SessionPlan {
  team: TeamRef | null;
  canEdit: boolean;
  /** The attached session, for its time and length. */
  session: StudioSessionRef | null;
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

export interface StudioLineupView extends Lineup {
  team: TeamRef;
  canEdit: boolean;
  session: StudioSessionRef | null;
}

export interface StudioDrillView extends Drill {
  canEdit: boolean;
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
  /**
   * The operation batches committed since the last save (`summarizeBatches`): one audit event
   * each, ids and counts only.
   */
  batches?: readonly BatchSummary[];
};

/** A saved formation template (X.79): the academy's library or a coach's own. */
export interface StudioFormationTemplate {
  id: Id<"formationTemplate">;
  source: "own" | "academy";
  format: FormatKey;
  name: string;
  area: FormationArea;
  phase: Formation["phase"];
  slots: readonly FormationSlot[];
  ownerUserId: Id<"user"> | null;
  version: number;
  updatedAt: Iso;
  canEdit: boolean;
}

export type FormationTemplateDraft = {
  id?: Id<"formationTemplate">;
  /** own (default) | academy (`studio.academy.edit`); fixed once created. */
  source?: "own" | "academy";
  format: FormatKey;
  name: string;
  area: FormationArea;
  phase?: Formation["phase"];
  slots: readonly FormationSlot[];
  /** Required on update (optimistic lock). */
  version?: number;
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

export type StudioItemKind = "board" | "drill" | "plan" | "lineup";

export interface StudioApi {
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

  /** Saved formation templates the caller can read (optionally one format). */
  studioFormationTemplates(query?: {
    format?: FormatKey;
  }): Promise<readonly StudioFormationTemplate[]>;
  saveStudioFormationTemplate(
    input: Idempotent & FormationTemplateDraft,
  ): Promise<StudioFormationTemplate>;
  archiveStudioFormationTemplate(
    input: Idempotent & { id: Id<"formationTemplate"> },
  ): Promise<{ archived: boolean }>;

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

  /** Archives (never hard-deletes) a board, drill, plan or lineup. */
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
}

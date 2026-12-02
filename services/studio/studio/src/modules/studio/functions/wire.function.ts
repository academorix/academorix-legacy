/*
 * studio wire types — the client contract (`@academorix/api` studio.ts) with branded ids and
 * literal unions widened to strings. Board content is the versioned board schema: its shape is
 * checked by zod (`parseBoardContent`) on every save, so the wire keeps its elements loose.
 * `platform/service-kit/__tests__/contracts.test.ts` checks these still fit the contract.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type JsonObject = Record<string, any>;

export interface BoardContentWire {
  schemaVersion: number;
  mode: string;
  surfaceId: string | null;
  formationId: string | null;
  formations?: JsonObject[];
  layers: JsonObject[];
  tokens: JsonObject[];
  arrows: JsonObject[];
  zones: JsonObject[];
  equipment: JsonObject[];
  notes: JsonObject[];
  frames: JsonObject[];
  swim: JsonObject | null;
  sequence: JsonObject | null;
  /** Steps' cues as captions on playback and in Present (absent = on). */
  showCues?: boolean;
}

export interface TeamRefWire {
  id: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
}

export interface StudioTeamWire extends TeamRefWire {
  canEdit: boolean;
}

export interface StudioBoardSummaryWire {
  id: string;
  title: string;
  sportKey: string;
  mode: string;
  surfaceId: string | null;
  team: TeamRefWire | null;
  tokens: number;
  frames: number;
  sharedWithAthletes: boolean;
  drillId: string | null;
  updatedAt: string;
}

export interface StudioBoardViewWire {
  id: string;
  title: string;
  sportKey: string;
  teamId: string | null;
  ownerUserId: string;
  content: BoardContentWire;
  sharedWithAthletes: boolean;
  drillId: string | null;
  version: number;
  updatedAt: string;
  archivedAt: string | null;
  team: TeamRefWire | null;
  canEdit: boolean;
  /** studio | video: a board opened from a match video moment is never shared with athletes. */
  origin: string;
  /** The session plan this drill's board belongs to (the session strip); null for a free board. */
  plan: BoardPlanContextWire | null;
}

/** The plan a drill's board belongs to, and its blocks in order (`boardPlanContext`). */
export interface BoardPlanContextWire {
  planId: string;
  title: string;
  eventId: string | null;
  startsAt: string | null;
  minutes: number;
  blocks: {
    id: string;
    phase: string;
    title: string;
    durationMin: number;
    onThisBoard: boolean;
  }[];
}

export interface StudioPlayerWire {
  athleteId: string;
  name: string;
  label: string;
  number: number | null;
  position: string | null;
  rsvp: string | null;
  availability: string;
  availabilityNote: string | null;
  medicalStatus?: string | null;
  eligibility: string | null;
  /**
   * The stylised avatar's render (row 12.25), a file id the client signs through `downloadUrl`.
   * Set only while the athlete's photo consent stands and an avatar exists; null otherwise.
   */
  avatarFileId?: string | null;
}

/** A Studio prop asset (row 12.25): a kit, ball, cones or trophy from an image→3D provider. */
export interface StudioPropWire {
  id: string;
  kind: string;
  name: string;
  /** The reference image of the object; the client signs it through `downloadUrl`. */
  imageFileId: string;
  /** The provider's model (GLB). */
  modelFileId: string;
  createdBy: string;
  createdAt: string;
  canEdit: boolean;
}

export interface StudioSquadWire {
  team: TeamRefWire;
  eventId: string | null;
  players: StudioPlayerWire[];
}

export interface StudioSessionRefWire {
  id: string;
  title: string;
  kind: string;
  startsAt: string;
  endsAt: string;
  minutes: number;
}

export interface DrillDraftWire {
  title: string;
  category: string;
  objective: string;
  durationMin: number;
  intensity: number;
  minPlayers: number;
  maxPlayers: number | null;
  equipment: string[];
  coachingPoints: string[];
  tags: string[];
  ageGroups: string[];
}

export interface StudioDrillViewWire extends DrillDraftWire {
  id: string;
  sportKey: string;
  source: string;
  ownerUserId: string | null;
  boardId: string | null;
  version: number;
  updatedAt: string;
  archivedAt: string | null;
  canEdit: boolean;
  /** Who changed it last ("edited by"); null when unknown (saved before it was kept). */
  updatedByName: string | null;
  /** Live session plans that use it ("In 3 session plans"). */
  usedInPlans: number;
}

export interface PlanBlockWire {
  id: string;
  phase: string;
  title: string;
  drillId: string | null;
  durationMin: number;
  intensity: number;
  notes: string | null;
  /** The plan groups this block is for (row 26); absent or empty = the whole squad. */
  groupIds?: string[];
}

/** A squad group of a session plan (row 26): ids only — names are read per request. */
export interface PlanGroupWire {
  id: string;
  name: string;
  /** A staff id of the team's coaches, or null. */
  coachStaffId: string | null;
  athleteIds: string[];
}

export interface StudioPlanSummaryWire {
  id: string;
  title: string;
  sportKey: string;
  team: TeamRefWire | null;
  eventId: string | null;
  blocks: number;
  minutes: number;
  updatedAt: string;
  /** The attached session's start; null when the plan is not attached (or its session is gone). */
  startsAt: string | null;
  /** Σ block minutes × intensity 1-5; null when the plan has no blocks. */
  load: number | null;
}

export interface StudioPlanViewWire {
  id: string;
  title: string;
  sportKey: string;
  teamId: string | null;
  eventId: string | null;
  ownerUserId: string;
  objectives: string;
  blocks: PlanBlockWire[];
  /** Squad groups and their coaches (row 26); [] when the plan has none. */
  groups: PlanGroupWire[];
  version: number;
  updatedAt: string;
  archivedAt: string | null;
  team: TeamRefWire | null;
  canEdit: boolean;
  session: StudioSessionRefWire | null;
  /**
   * Who a save took out of the plan's groups (a player who left the squad, a coach no longer on
   * the team), newest first; [] when no save has pruned anyone. The plan's readers only.
   */
  changeNotes: PlanChangeNoteWire[];
}

/** A line in a plan's change notes, with the ids of the people it names. */
export interface PlanChangeNoteWire {
  at: string;
  text: string;
  players: { id: string; name: string }[];
  coaches: { id: string; name: string }[];
}

export interface LineupSlotWire {
  slotId: string;
  role: string;
  athleteId: string | null;
}

export interface SetPieceWire {
  kind: string;
  takerId: string | null;
  boardId: string | null;
  note: string | null;
}

export interface FormationSlotWire {
  id: string;
  role: string;
  depth: number;
  lateral: number;
}

/** An academy formation (row 2.67) — the shape `formation(id, custom)` merges in. */
export interface StudioFormationWire {
  id: string;
  sportKey: string;
  format: string;
  name: string;
  area: string;
  phase: string;
  slots: FormationSlotWire[];
  version: number;
  ownerUserId: string;
  updatedAt: string;
  canEdit: boolean;
  /** Live lineups that use it ("Used in 6 lineups"); they keep their version. */
  usedInLineups: number;
}

export interface LineupContentWire {
  formationId: string | null;
  /** The academy formation's version this lineup was picked against (null for built-ins). */
  formationVersion?: number | null;
  slots: LineupSlotWire[];
  bench: string[];
  captainId: string | null;
  setPieces: SetPieceWire[];
  notes: string | null;
}

export interface StudioLineupSummaryWire {
  id: string;
  title: string;
  sportKey: string;
  team: TeamRefWire;
  eventId: string | null;
  formationId: string | null;
  starters: number;
  bench: number;
  updatedAt: string;
}

export interface StudioLineupViewWire extends LineupContentWire {
  id: string;
  title: string;
  sportKey: string;
  teamId: string;
  eventId: string | null;
  surfaceId: string | null;
  ownerUserId: string;
  sharedWithAthletes: boolean;
  version: number;
  updatedAt: string;
  archivedAt: string | null;
  team: TeamRefWire;
  canEdit: boolean;
  session: StudioSessionRefWire | null;
  /** The academy formation at the lineup's pinned version (null for a built-in or none). */
  formation?: StudioFormationWire | null;
}

export interface SessionStudioWire {
  eventId: string;
  plan: StudioPlanSummaryWire | null;
  lineup: StudioLineupSummaryWire | null;
  attachable: { plans: StudioPlanSummaryWire[]; lineups: StudioLineupSummaryWire[] };
  canEdit: boolean;
}

export interface MyRoleCardWire {
  kind: string;
  athleteId: string;
  athleteName: string;
  id: string;
  title: string;
  sportKey: string;
  team: TeamRefWire | null;
  role: string | null;
  note: string | null;
  updatedAt: string;
}

export interface MyRoleViewWire {
  athleteId: string;
  kind: string;
  id: string;
  title: string;
  sportKey: string;
  team: TeamRefWire | null;
  content: BoardContentWire;
  role: { token: JsonObject; arrows: JsonObject[]; movesInFrames: number } | null;
  lane: string | null;
  updatedAt: string;
}

/** One committed operation batch, as the editor reports it (`summarizeBatch`). */
export interface BatchSummaryWire {
  id: string;
  name: string;
  source: string;
  actorId: string;
  opCount: number;
  byType: Record<string, number>;
  elementIds: string[];
}

// --- curricula (row 2.34) ------------------------------------------------------------------------

export interface CurriculumDrillWire {
  drillId: string;
  /** Overrides the drill's own duration in this unit. */
  durationMin: number | null;
  notes: string | null;
}

export interface CurriculumUnitWire {
  id: string;
  title: string;
  focus: string;
  drills: CurriculumDrillWire[];
}

/** A drill a unit names, as the library has it now. */
export interface CurriculumDrillInfoWire {
  id: string;
  title: string;
  category: string;
  durationMin: number;
  intensity: number;
}

export interface CurriculumSummaryWire {
  id: string;
  sportKey: string;
  title: string;
  level: string;
  ageGroup: string;
  status: string;
  units: number;
  drillCount: number;
  minutes: number;
  updatedByName: string;
  updatedAt: string;
  version: number;
}

export interface CurriculumViewWire extends CurriculumSummaryWire {
  content: { summary: string; units: CurriculumUnitWire[] };
  /** Every library drill the units name (one missing here has left the library). */
  library: CurriculumDrillInfoWire[];
  /** Per unit, in order: drills and minutes. */
  totals: { unitId: string; drills: number; minutes: number }[];
  archivedAt: string | null;
  canEdit: boolean;
}

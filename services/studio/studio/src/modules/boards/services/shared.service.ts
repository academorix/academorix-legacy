import { coded } from "#lib/errors";
import {
  BoardParseError,
  parseBoardContent,
  planTotals,
  prunePlanGroups,
  type BoardContent,
  type Drill,
  type PlanContent,
  type PlanSquad,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { development, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can, ownNodeOf } from "#lib/authz";
import { allowedOn } from "#lib/relations";
import {
  MedicalRow,
  type Board,
  type DrillEntity,
  type LineupEntity,
  type Plan,
} from "../../../database/entities/entities";
import type {
  BoardPlanContextWire,
  BoardContentWire,
  LineupContentWire,
  StudioBoardSummaryWire,
  StudioBoardViewWire,
  StudioDrillViewWire,
  StudioFormationWire,
  StudioLineupSummaryWire,
  StudioLineupViewWire,
  StudioPlanSummaryWire,
  StudioPlanViewWire,
  StudioPlayerWire,
  StudioSessionRefWire,
  TeamRefWire,
} from "../../studio/functions/wire.function";

/*
 * Studio access, team lookups and views.
 *
 *   read a team     `studio.use` on the team node (console roles academy-wide, coaches their teams)
 *   edit a team     `studio.team.edit` (owner / admin anywhere; coaches own-teams)
 *   academy drills  `studio.academy.edit`
 *   personal items  their owner (console staff may read them)
 */

export type TeamInfo = Awaited<ReturnType<typeof scheduling.teamsInfo>>["teams"][number];

export const isStaff = (a: AuthData) => can(a, "studio.use", null);

/**
 * The door to Studio and its personal items (a formation, a prop, a drill of the caller's own, an
 * AI proposal): such an item sits on its owner's own node, where `studio.use` must hold
 * (ACA-2649); team items check the team's node and academy items the academy root on top.
 */
export function requireStaff(a: AuthData): void {
  if (!can(a, "studio.use", ownNodeOf(a, "studio.use")))
    throw coded.permissionDenied(
      "studio_coach_studio_is_for_coaches_and_academy",
      "Coach Studio is for coaches and academy staff",
    );
}

export const canReadTeam = (a: AuthData, t: Pick<TeamInfo, "scopePath">) =>
  can(a, "studio.use", t.scopePath);

export const canEditTeam = (a: AuthData, t: Pick<TeamInfo, "id" | "scopePath">) =>
  allowedOn(a, "studio.team.edit", {
    type: "team",
    id: t.id,
    scopePath: t.scopePath,
    ownerIds: [t.id],
  });

/** The academy's library (drills, curricula, edits to anyone's item): on the academy root (ACA-2649). */
export const isAcademyEditor = (a: AuthData) => can(a, "studio.academy.edit", academyRootOf(a));

/** Every active team, keyed by id (scheduling's read model: name, sport, path, roster). */
export async function teams(): Promise<Map<string, TeamInfo>> {
  const { teams: teamsInner2 } = await scheduling.teamsInfo({});
  return new Map(teamsInner2.map((t) => [t.id, t]));
}

export async function teamOr404(a: AuthData, teamId: string): Promise<TeamInfo> {
  const { teams: teamsInner } = await scheduling.teamsInfo({ teamIds: [teamId] });
  const t = teamsInner[0];
  if (!t || !canReadTeam(a, t)) throw coded.notFound("studio_team_not_found", "team not found");
  return t;
}

export function teamRef(t: TeamInfo): TeamRefWire {
  return {
    id: t.id,
    name: t.name,
    sportKey: t.sportKey,
    ageGroup: t.ageGroup ?? "",
    level: t.level,
  };
}

/** Team items: readable by the team's readers; personal ones by the owner and console staff. */
export function canReadItem(
  a: AuthData,
  item: { teamId: string | null; scopePath: string | null; ownerUserId: string },
): boolean {
  if (item.teamId && item.scopePath) return can(a, "studio.use", item.scopePath);
  return item.ownerUserId === a.userID || can(a, "studio.team.edit", null);
}

export function canEditItem(
  a: AuthData,
  item: { teamId: string | null; scopePath: string | null; ownerUserId: string },
): boolean {
  if (item.teamId && item.scopePath)
    return canEditTeam(a, { id: item.teamId, scopePath: item.scopePath });
  return item.ownerUserId === a.userID;
}

export function checkVersion(
  current: { version: number },
  sent: number | undefined,
  noun: string,
): void {
  if (sent === undefined)
    throw coded.invalidArgument(
      "studio_shared_invalid_input",
      `a ${noun} update needs its version`,
    );
  if (sent !== current.version)
    throw coded.aborted(
      "studio_this",
      `this ${noun} was changed by someone else — reload to see their changes`,
    );
}

export function validContent(input: unknown): BoardContent {
  try {
    return parseBoardContent(input);
  } catch (e) {
    if (e instanceof BoardParseError)
      throw coded.invalidArgument("studio_board_is_not_valid", `board isn't valid: ${e.message}`);
    throw e;
  }
}

/** Athletes on a board: tokens and swim lanes (for "My role"). */
export function boardAthletes(c: BoardContent): string[] {
  const ids = new Set<string>();
  for (const t of c.tokens) if (t.athleteId) ids.add(t.athleteId);
  for (const l of c.swim?.lanes ?? []) for (const id of l.athleteIds) ids.add(id);
  return [...ids];
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function boardView(
  a: AuthData,
  b: Board,
  team: TeamInfo | null,
  plan: BoardPlanContextWire | null = null,
): StudioBoardViewWire {
  return {
    id: b.id,
    title: b.title,
    sportKey: b.sportKey,
    teamId: b.teamId ?? null,
    ownerUserId: b.ownerUserId,
    content: contentAs<BoardContentWire>(b.content),
    sharedWithAthletes: b.sharedWithAthletes,
    drillId: b.drillId ?? null,
    version: b.version,
    updatedAt: b.updatedAt.toISOString(),
    archivedAt: iso(b.archivedAt),
    team: team ? teamRef(team) : null,
    canEdit: canEditItem(a, {
      teamId: b.teamId ?? null,
      scopePath: b.scopePath ?? null,
      ownerUserId: b.ownerUserId,
    }),
    origin: b.origin,
    plan,
  };
}

/**
 * Stored JSON read as its schema type, and a schema value stored as JSON. The `content` columns are
 * `Record<string, unknown>` and the writer validates the shape (`validContent`, the zod parsers),
 * so this is the one place the studio reads or writes that boundary and callers carry no cast.
 */
export function contentAs<T>(value: unknown): T {
  return value as T;
}

export function boardSummary(b: Board, team: TeamInfo | null): StudioBoardSummaryWire {
  const c = contentAs<BoardContent>(b.content);
  return {
    id: b.id,
    title: b.title,
    sportKey: b.sportKey,
    mode: c.mode,
    surfaceId: c.surfaceId ?? null,
    team: team ? teamRef(team) : null,
    tokens: c.tokens.length,
    frames: c.frames.length,
    sharedWithAthletes: b.sharedWithAthletes,
    drillId: b.drillId ?? null,
    updatedAt: b.updatedAt.toISOString(),
  };
}

export function drillOf(d: DrillEntity): Drill {
  return {
    ...(d.draft as Omit<Drill, "id">),
    title: d.title,
    category: d.category as Drill["category"],
    id: d.id as Drill["id"],
    sportKey: d.sportKey as Drill["sportKey"],
    source: d.source as Drill["source"],
    ownerUserId: (d.ownerUserId ?? null) as Drill["ownerUserId"],
    boardId: (d.boardId ?? null) as Drill["boardId"],
    version: d.version,
    updatedAt: d.updatedAt.toISOString(),
    archivedAt: iso(d.archivedAt),
  };
}

export const canEditDrill = (a: AuthData, d: DrillEntity) =>
  d.source === "own"
    ? d.ownerUserId === a.userID
    : d.source === "academy"
      ? isAcademyEditor(a)
      : false;

export const canReadDrill = (a: AuthData, d: DrillEntity) =>
  d.source === "own" ? d.ownerUserId === a.userID || isAcademyEditor(a) : isStaff(a);

export function drillView(a: AuthData, d: DrillEntity, usedInPlans = 0): StudioDrillViewWire {
  return {
    ...contentAs<StudioDrillViewWire>(drillOf(d)),
    canEdit: canEditDrill(a, d),
    updatedByName: d.updatedByName ?? null,
    usedInPlans,
  };
}

export function planSummary(
  p: Plan,
  team: TeamInfo | null,
  startsAt: string | null = null,
): StudioPlanSummaryWire {
  const c = contentAs<PlanContent>(p.content);
  return {
    id: p.id,
    title: p.title,
    sportKey: p.sportKey,
    team: team ? teamRef(team) : null,
    eventId: p.eventId ?? null,
    blocks: c.blocks.length,
    minutes: planTotals(c).minutes,
    updatedAt: p.updatedAt.toISOString(),
    startsAt,
    load: c.blocks.length ? planTotals(c).load : null,
  };
}

/**
 * A team as a plan's groups are checked and pruned against: its roster (Schedule's read model)
 * and its coaches' staff ids; null for a plan without a team.
 */
export function planSquad(
  t: { roster: { athleteId: string }[]; coachStaffIds: string[] } | null,
): PlanSquad | null {
  return t
    ? {
        athleteIds: new Set(t.roster.map((r) => r.athleteId)),
        coachStaffIds: new Set(t.coachStaffIds),
      }
    : null;
}

/**
 * A plan as its readers see it. Its groups leave out a player who left the team and a coach who no
 * longer coaches it (`prunePlanGroups`), so an editor's round-trip never sends a leaver back.
 */
export function planView(
  a: AuthData,
  p: Plan,
  team: TeamInfo | null,
  session: StudioSessionRefWire | null,
): StudioPlanViewWire {
  const c = contentAs<PlanContent>(p.content);
  return {
    id: p.id,
    title: p.title,
    sportKey: p.sportKey,
    teamId: p.teamId ?? null,
    eventId: p.eventId ?? null,
    ownerUserId: p.ownerUserId,
    objectives: c.objectives,
    blocks: c.blocks.map((b) => ({ ...b })),
    groups: prunePlanGroups(c.groups ?? [], planSquad(team)),
    version: p.version,
    updatedAt: p.updatedAt.toISOString(),
    archivedAt: iso(p.archivedAt),
    team: team ? teamRef(team) : null,
    canEdit: canEditItem(a, {
      teamId: p.teamId ?? null,
      scopePath: p.scopePath ?? null,
      ownerUserId: p.ownerUserId,
    }),
    session,
    changeNotes: (p.changeNotes ?? []).map((n) => ({
      at: n.at,
      text: n.text,
      players: n.players.map((x) => ({ id: x.id, name: x.name })),
      coaches: n.coaches.map((x) => ({ id: x.id, name: x.name })),
    })),
  };
}

export function lineupSummary(l: LineupEntity, team: TeamInfo): StudioLineupSummaryWire {
  const c = contentAs<LineupContentWire>(l.content);
  return {
    id: l.id,
    title: l.title,
    sportKey: l.sportKey,
    team: teamRef(team),
    eventId: l.eventId ?? null,
    formationId: c.formationId,
    starters: c.slots.filter((s) => s.athleteId).length,
    bench: c.bench.length,
    updatedAt: l.updatedAt.toISOString(),
  };
}

export function lineupView(
  a: AuthData,
  l: LineupEntity,
  team: TeamInfo,
  session: StudioSessionRefWire | null,
  formation: StudioFormationWire | null = null,
): StudioLineupViewWire {
  const c = contentAs<LineupContentWire>(l.content);
  return {
    ...c,
    formationVersion: c.formationVersion ?? null,
    formation,
    id: l.id,
    title: l.title,
    sportKey: l.sportKey,
    teamId: l.teamId,
    eventId: l.eventId ?? null,
    surfaceId: l.surfaceId ?? null,
    ownerUserId: l.ownerUserId,
    sharedWithAthletes: l.sharedWithAthletes,
    version: l.version,
    updatedAt: l.updatedAt.toISOString(),
    archivedAt: iso(l.archivedAt),
    team: teamRef(team),
    canEdit: canEditTeam(a, team),
    session,
  };
}

/** A session as Studio shows it (time + length), or null when it's gone. */
export async function sessionRef(
  eventId: string | null | undefined,
): Promise<StudioSessionRefWire | null> {
  if (!eventId) return null;
  try {
    const s = await scheduling.sessionInfo({ eventId });
    const e = s.event;
    return {
      id: e.id,
      title: e.title,
      kind: e.kind,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      minutes: Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000),
    };
  } catch {
    return null;
  }
}

/** The squad of a team, with RSVP (for `eventId`) and coach-safe medical availability. */
export async function squadPlayers(
  em: EntityManager,
  team: TeamInfo,
  eventId: string | null,
): Promise<StudioPlayerWire[]> {
  let declined = new Set<string>();
  let confirmed = new Set<string>();
  if (eventId) {
    const s = await scheduling.sessionInfo({ eventId });
    if (s.team.id !== team.id)
      throw coded.failedPrecondition(
        "studio_that_session_belongs_to_another_team",
        "that session belongs to another team",
      );
    declined = new Set(s.declined);
    confirmed = new Set(s.confirmed);
  }
  const ids = team.roster.map((r) => r.athleteId);
  const med = new Map(
    (ids.length ? await em.find(MedicalRow, { athleteId: { $in: ids as never[] } }) : []).map(
      (m) => [m.athleteId as string, m],
    ),
  );
  return team.roster
    .map((r): StudioPlayerWire => {
      const m = med.get(r.athleteId);
      let availability = "available";
      let note: string | null = null;
      if (declined.has(r.athleteId)) {
        availability = "unavailable";
        note = "Not coming";
      } else if (m?.status === "injured") {
        availability = "unavailable";
        note = m.statusNote ?? "Injured";
      } else if (m?.clearance === "expired") {
        availability = "unavailable";
        note = "Medical clearance expired";
      } else if (m?.clearance === "unknown") {
        availability = "doubtful";
        note = "No medical clearance on file";
      }
      return {
        athleteId: r.athleteId,
        name: `${r.firstName} ${r.lastName}`,
        label: `${r.firstName} ${r.lastName.charAt(0)}.`,
        number: r.jerseyNumber ?? null,
        position: r.position ?? null,
        rsvp: eventId
          ? declined.has(r.athleteId)
            ? "declined"
            : confirmed.has(r.athleteId)
              ? "confirmed"
              : "pending"
          : null,
        availability,
        availabilityNote: note ?? (m?.status === "cleared" ? (m.statusNote ?? null) : null),
        medicalStatus: m?.status ?? null,
        // From scheduling's roster (medical clearance); "ineligible" blocks a lineup slot.
        eligibility: r.eligibility ?? null,
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name));
}

/**
 * The squad with each athlete's stylised avatar render (row 12.25) for board tokens, the roster
 * and replay figures. Development answers only for athletes whose photo consent stands and who
 * have an avatar, so a minor without consent, or one whose consent was withdrawn (the avatar and
 * both files are deleted), gets `null` and is drawn as today's token. The caller has already
 * checked that its user may read this team's squad; the file is signed per viewer by
 * platform/files. If development can't answer, everyone falls back to the plain token.
 */
export async function withAvatars(
  tenantId: string,
  players: StudioPlayerWire[],
): Promise<StudioPlayerWire[]> {
  if (players.length === 0) return players;
  let renders = new Map<string, string>();
  try {
    const out = await development.cardAvatarRendersInternal({
      tenantId,
      athleteIds: players.map((p) => p.athleteId),
    });
    renders = new Map(out.renders.map((r) => [r.athleteId, r.renderFileId]));
  } catch (e) {
    warn("studio: avatar renders unavailable", { error: String(e) });
  }
  return players.map((p) => ({ ...p, avatarFileId: renders.get(p.athleteId) ?? null }));
}

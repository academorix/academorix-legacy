import { roleCan } from "@academorix/iam";
/**
 * The fixture adapter's Coach Studio module: boards, drills, session plans and lineups
 * with the rules the Encore `studio` service will enforce — team-scoped reads and
 * writes, owner-only `own` drills, read-only templates (fork to edit), zod-validated
 * board documents, optimistic locking, idempotent writes, archive instead of delete,
 * and athletes seeing only what's shared with them.
 *
 * Studio keeps its own tables (seeded from the world); the only write into the Agenda
 * is the session's optional `sessionPlanId` / `lineupId` on attach.
 */
import {
  applyFormation,
  checkLineup,
  emptyBoardContent,
  filterDrills,
  forkDrill,
  lineupBoard,
  myRole as myRoleOf,
  parseBoardContent,
  parseSwimSet,
  placeAthlete,
  planTotals,
  PlanContentSchema,
  slotsFor,
  formation,
  sport,
  surface,
  validateDrillDraft,
  BoardParseError,
  type Availability,
  type BoardContent,
  type Drill,
  type EligibilityStatus,
  type InjuryStatusView,
  type Id,
  type Lineup,
  type ScheduledEvent,
  type SessionPlan,
  type SquadRef,
  type StudioBoard,
  type Team,
  type User,
} from "@academorix/domain";

import { CONSOLE_ROLES, type AcademorixClient, type TeamRef } from "../client";
import { ApiError } from "../errors";
import type {
  MyRoleCard,
  SessionStudio,
  StudioBoardSummary,
  StudioBoardView,
  StudioDrillView,
  StudioLineupSummary,
  StudioLineupView,
  StudioPlanSummary,
  StudioPlanView,
  StudioPlayer,
  StudioSessionRef,
} from "../studio";
import { rsvpKey, type World } from "./world";

export interface StudioModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  teamRef: (t: Team) => TeamRef;
  coachedTeamIds: (u: User) => Set<string>;
  childIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  rosterIds: (teamId: string) => string[];
  /** Worst eligibility across the athlete's placements (null = not placed). */
  eligibilityOf: (athleteId: string) => EligibilityStatus | null;
  /** Medical (M11): available / injured / cleared with coach-safe words; null = unknown. */
  medicalStatus?: (athleteId: string) => InjuryStatusView | null;
}

type StudioMethods = Pick<
  AcademorixClient,
  | "studioTeams"
  | "studioSquad"
  | "studioBoards"
  | "studioBoard"
  | "saveStudioBoard"
  | "studioDrills"
  | "saveStudioDrill"
  | "forkStudioDrill"
  | "studioPlans"
  | "studioPlan"
  | "saveStudioPlan"
  | "studioLineups"
  | "studioLineup"
  | "saveStudioLineup"
  | "archiveStudioItem"
  | "attachToSession"
  | "sessionStudio"
  | "myRoles"
  | "myRole"
>;

/** Structural view of an Agenda session that may carry Studio links (the Agenda owns the fields). */
type LinkableEvent = ScheduledEvent & { sessionPlanId?: string | null; lineupId?: string | null };

export function studioModule(ctx: StudioModuleContext) {
  const { world, now, currentUser, run, idempotent, teamRef } = ctx;
  const iso = () => now().toISOString();
  let seq = 0;
  const newId = <P extends string>(prefix: P) =>
    `${prefix}_${(Date.now() + ++seq).toString(36)}${seq}` as `${P}_${string}`;

  // --- access -------------------------------------------------------------------------
  const consoleRole = (u: User) => world.consoleRoles.get(u.id) ?? null;
  const isConsole = (u: User) => {
    const r = consoleRole(u);
    return r !== null && (CONSOLE_ROLES as readonly string[]).includes(r);
  };
  const isAdmin = (u: User) => {
    const r = consoleRole(u);
    return roleCan(r, "studio.academy.edit");
  };
  const isStaff = (u: User) => isConsole(u) || ctx.coachedTeamIds(u).size > 0;
  const canReadTeam = (u: User, teamId: string | null) =>
    teamId === null ? isStaff(u) : isConsole(u) || ctx.coachedTeamIds(u).has(teamId);
  const canEditTeam = (u: User, teamId: string | null) =>
    teamId === null ? isStaff(u) : isAdmin(u) || ctx.coachedTeamIds(u).has(teamId);
  const requireStaff = (u: User) => {
    if (!isStaff(u))
      throw new ApiError("permission_denied", "Coach Studio is for coaches and academy staff");
  };
  const teamOrNull = (id: string | null) =>
    id ? (world.teams.find((t) => t.id === id) ?? null) : null;
  const team404 = (id: string) => {
    const t = teamOrNull(id);
    if (!t) throw new ApiError("not_found", "Team not found");
    return t;
  };

  const athleteName = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName}` : "Unknown";
  };
  const shortLabel = (id: string) => {
    const a = world.athletes.find((x) => x.id === id);
    return a ? `${a.firstName} ${a.lastName.charAt(0)}.` : "?";
  };
  const enrollmentOf = (athleteId: string, teamId: string) =>
    world.enrollments.find(
      (e) => e.athleteId === athleteId && e.teamId === teamId && e.endedOn === null,
    ) ?? null;
  const squadRef = (athleteId: Id<"athlete">, teamId: string): SquadRef => ({
    athleteId,
    label: shortLabel(athleteId),
    number: enrollmentOf(athleteId, teamId)?.jerseyNumber ?? null,
  });

  const eventRef = (id: string | null): StudioSessionRef | null => {
    const e = id ? world.events.find((x) => x.id === id) : undefined;
    if (!e) return null;
    return {
      id: e.id,
      title: e.title,
      kind: e.kind,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      minutes: Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000),
    };
  };

  // --- availability ----------------------------------------------------------------------
  function availability(
    athleteId: string,
    eventId: string | null,
  ): { availability: Availability; note: string | null } {
    const rsvp = eventId ? world.rsvps.get(rsvpKey(eventId, athleteId)) : undefined;
    if (rsvp && (rsvp.status === "declined" || rsvp.status === "cancelled"))
      return {
        availability: "unavailable",
        note: rsvp.note ? `Not coming — ${rsvp.note}` : "Not coming",
      };
    // Medical (M11): an open injury makes the player unavailable; a recent return-to-play
    // shows as available with the restriction in words.
    const med = ctx.medicalStatus?.(athleteId) ?? null;
    if (med?.status === "injured")
      return { availability: "unavailable", note: med.note ?? "Injured" };
    const clearance = world.medicalClearance.get(athleteId);
    if (clearance === "expired")
      return { availability: "unavailable", note: "Medical clearance expired" };
    if (clearance === "unknown")
      return { availability: "doubtful", note: "No medical clearance on file" };
    return { availability: "available", note: null };
  }

  function squadPlayers(teamId: string, eventId: string | null): StudioPlayer[] {
    return ctx
      .rosterIds(teamId)
      .map((id) => {
        const athleteId = id as Id<"athlete">;
        const enr = enrollmentOf(athleteId, teamId);
        const pos = enr?.attributes?.position;
        const av = availability(athleteId, eventId);
        return {
          athleteId,
          name: athleteName(athleteId),
          label: shortLabel(athleteId),
          number: enr?.jerseyNumber ?? null,
          position: typeof pos === "string" ? pos : null,
          rsvp: eventId ? (world.rsvps.get(rsvpKey(eventId, athleteId))?.status ?? null) : null,
          availability: av.availability,
          availabilityNote:
            av.note ??
            (ctx.medicalStatus?.(athleteId)?.status === "cleared"
              ? ctx.medicalStatus(athleteId)!.note
              : null),
          medicalStatus: ctx.medicalStatus?.(athleteId)?.status ?? null,
          eligibility: ctx.eligibilityOf(athleteId),
        };
      })
      .sort((a, b) => (a.number ?? 99) - (b.number ?? 99) || a.name.localeCompare(b.name));
  }

  // --- tables ---------------------------------------------------------------------------
  const boards: StudioBoard[] = [];
  const drills: Drill[] = [];
  const plans: SessionPlan[] = [];
  const lineups: Lineup[] = [];

  const validContent = (content: unknown): BoardContent => {
    try {
      return parseBoardContent(content);
    } catch (e) {
      if (e instanceof BoardParseError)
        throw new ApiError(
          "invalid_argument",
          `Board isn't valid: ${e.message}`,
          e.issues.map((i) => ({ field: i.path || "content", message: i.message })),
        );
      throw e;
    }
  };

  const checkVersion = (current: { version: number }, sent: number | undefined, noun: string) => {
    if (sent === undefined)
      throw new ApiError("invalid_argument", `A ${noun} update needs its version`);
    if (sent !== current.version)
      throw new ApiError(
        "aborted",
        `This ${noun} was changed by someone else — reload to see their changes`,
      );
  };

  // --- views -----------------------------------------------------------------------------
  const boardView = (u: User, b: StudioBoard): StudioBoardView => {
    const t = teamOrNull(b.teamId);
    return {
      ...b,
      team: t ? teamRef(t) : null,
      canEdit: b.teamId ? canEditTeam(u, b.teamId) : b.ownerUserId === u.id || isAdmin(u),
    };
  };
  const boardSummary = (b: StudioBoard): StudioBoardSummary => {
    const t = teamOrNull(b.teamId);
    return {
      id: b.id,
      title: b.title,
      sportKey: b.sportKey,
      mode: b.content.mode,
      surfaceId: b.content.surfaceId,
      team: t ? teamRef(t) : null,
      tokens: b.content.tokens.length,
      frames: b.content.frames.length,
      sharedWithAthletes: b.sharedWithAthletes,
      drillId: b.drillId,
      updatedAt: b.updatedAt,
    };
  };
  const canReadBoard = (u: User, b: StudioBoard) => {
    if (b.drillId) return isStaff(u);
    return b.teamId ? canReadTeam(u, b.teamId) : b.ownerUserId === u.id || isConsole(u);
  };
  const drillView = (u: User, d: Drill): StudioDrillView => ({
    ...d,
    canEdit:
      d.source === "own" ? d.ownerUserId === u.id : d.source === "academy" ? isAdmin(u) : false,
  });
  const canReadDrill = (u: User, d: Drill) =>
    d.source === "own" ? d.ownerUserId === u.id || isAdmin(u) : isStaff(u);
  const planSummary = (p: SessionPlan): StudioPlanSummary => {
    const t = teamOrNull(p.teamId);
    return {
      id: p.id,
      title: p.title,
      sportKey: p.sportKey,
      team: t ? teamRef(t) : null,
      eventId: p.eventId,
      blocks: p.blocks.length,
      minutes: planTotals(p).minutes,
      updatedAt: p.updatedAt,
    };
  };
  const planView = (u: User, p: SessionPlan): StudioPlanView => {
    const t = teamOrNull(p.teamId);
    return {
      ...p,
      team: t ? teamRef(t) : null,
      canEdit: p.teamId ? canEditTeam(u, p.teamId) : p.ownerUserId === u.id,
      session: eventRef(p.eventId),
    };
  };
  const lineupSummary = (l: Lineup): StudioLineupSummary => ({
    id: l.id,
    title: l.title,
    sportKey: l.sportKey,
    team: teamRef(team404(l.teamId)),
    eventId: l.eventId,
    formationId: l.formationId,
    starters: l.slots.filter((s) => s.athleteId).length,
    bench: l.bench.length,
    updatedAt: l.updatedAt,
  });
  const lineupView = (u: User, l: Lineup): StudioLineupView => ({
    ...l,
    team: teamRef(team404(l.teamId)),
    canEdit: canEditTeam(u, l.teamId),
    session: eventRef(l.eventId),
  });

  const live = <T extends { archivedAt: string | null }>(xs: readonly T[]) =>
    xs.filter((x) => !x.archivedAt);
  const byUpdated = <T extends { updatedAt: string }>(a: T, b: T) =>
    b.updatedAt.localeCompare(a.updatedAt);

  function find<T extends { id: string; archivedAt: string | null }>(
    xs: T[],
    id: string,
    noun: string,
  ): T {
    const x = xs.find((i) => i.id === id && !i.archivedAt);
    if (!x) throw new ApiError("not_found", `${noun} not found`);
    return x;
  }

  function sessionFor(eventId: string, teamId: string | null) {
    const e = world.events.find((x) => x.id === eventId) as LinkableEvent | undefined;
    if (!e) throw new ApiError("not_found", "Session not found");
    if (teamId && e.teamId !== teamId)
      throw new ApiError("failed_precondition", "That session belongs to another team");
    if (e.status === "cancelled")
      throw new ApiError("failed_precondition", "That session is cancelled");
    return e;
  }

  function sessionStudioView(u: User, eventId: string): SessionStudio {
    const e = world.events.find((x) => x.id === eventId);
    if (!e) throw new ApiError("not_found", "Session not found");
    if (!canReadTeam(u, e.teamId)) throw new ApiError("not_found", "Session not found");
    const plan = live(plans).find((p) => p.eventId === e.id) ?? null;
    const lineup = live(lineups).find((l) => l.eventId === e.id) ?? null;
    return {
      eventId: e.id,
      plan: plan ? planSummary(plan) : null,
      lineup: lineup ? lineupSummary(lineup) : null,
      attachable: {
        plans: live(plans)
          .filter((p) => (p.teamId === e.teamId || p.teamId === null) && p.eventId !== e.id)
          .sort(byUpdated)
          .map(planSummary),
        lineups: live(lineups)
          .filter((l) => l.teamId === e.teamId && l.eventId !== e.id)
          .sort(byUpdated)
          .map(lineupSummary),
      },
      canEdit: canEditTeam(u, e.teamId),
    };
  }

  // Athletes this user may see a role for: themself, plus a guardian's children.
  const roleSubjects = (u: User): Set<string> => {
    const out = new Set(ctx.childIds(u));
    const self = ctx.selfAthleteId(u);
    if (self) out.add(self);
    return out;
  };

  if (world.demo) seed();

  const methods: StudioMethods = {
    studioTeams: () =>
      run(() => {
        const u = currentUser();
        requireStaff(u);
        return world.teams
          .filter((t) => t.status === "active" && canReadTeam(u, t.id))
          .map((t) => ({ ...teamRef(t), canEdit: canEditTeam(u, t.id) }));
      }),

    studioSquad: ({ teamId, eventId }) =>
      run(() => {
        const u = currentUser();
        const t = team404(teamId);
        if (!canReadTeam(u, t.id)) throw new ApiError("not_found", "Team not found");
        if (eventId) sessionFor(eventId, t.id);
        return {
          team: teamRef(t),
          eventId: eventId ?? null,
          players: squadPlayers(t.id, eventId ?? null),
        };
      }),

    // --- boards ---
    studioBoards: (query = {}) =>
      run(() => {
        const u = currentUser();
        requireStaff(u);
        return live(boards)
          .filter((b) => !b.drillId && canReadBoard(u, b))
          .filter((b) => !query.teamId || b.teamId === query.teamId)
          .sort(byUpdated)
          .map(boardSummary);
      }),

    studioBoard: (id) =>
      run(() => {
        const u = currentUser();
        const b = find(boards, id, "Board");
        if (!canReadBoard(u, b)) throw new ApiError("not_found", "Board not found");
        return boardView(u, b);
      }),

    saveStudioBoard: (input) =>
      idempotent("saveStudioBoard", input.idempotencyKey, () => {
        const u = currentUser();
        requireStaff(u);
        const title = input.title.trim();
        if (title.length < 2)
          throw new ApiError("invalid_argument", "Give the board a title", [
            { field: "title", message: "Give the board a title" },
          ]);
        const content = validContent(input.content);
        const t = teamOrNull(input.teamId);
        if (input.teamId && !t) throw new ApiError("not_found", "Team not found");
        if (t && t.sportKey !== input.sportKey)
          throw new ApiError("invalid_argument", "The board's sport must match the team's");
        if (
          content.surfaceId &&
          !(sport(input.sportKey).studio.surfaces as readonly string[]).includes(content.surfaceId)
        )
          throw new ApiError(
            "invalid_argument",
            `${surface(content.surfaceId).label} isn't a ${sport(input.sportKey).name} surface`,
          );
        if (content.mode !== sport(input.sportKey).studio.mode)
          throw new ApiError(
            "invalid_argument",
            `${sport(input.sportKey).name} boards use the ${sport(input.sportKey).studio.mode} editor`,
          );
        const roster = t ? new Set(ctx.rosterIds(t.id)) : null;
        for (const tok of content.tokens)
          if (tok.athleteId && roster && !roster.has(tok.athleteId))
            throw new ApiError(
              "invalid_argument",
              `${athleteName(tok.athleteId)} isn't in this squad`,
            );
        if (input.id) {
          const b = find(boards, input.id, "Board");
          if (!canReadBoard(u, b) || !boardView(u, b).canEdit)
            throw new ApiError("permission_denied", "You can't edit this board");
          checkVersion(b, input.version, "board");
          if (input.teamId !== b.teamId && input.teamId && !canEditTeam(u, input.teamId))
            throw new ApiError("permission_denied", "You can't move a board to that team");
          Object.assign(b, {
            title,
            sportKey: input.sportKey,
            teamId: input.teamId,
            content,
            sharedWithAthletes: input.sharedWithAthletes,
            version: b.version + 1,
            updatedAt: iso(),
          });
          return boardView(u, b);
        }
        if (input.teamId && !canEditTeam(u, input.teamId))
          throw new ApiError("permission_denied", "You can't plan for this team");
        const b: StudioBoard = {
          id: newId("brd"),
          title,
          sportKey: input.sportKey,
          teamId: input.teamId,
          ownerUserId: u.id,
          content,
          sharedWithAthletes: input.sharedWithAthletes,
          drillId: input.drillId ?? null,
          version: 1,
          updatedAt: iso(),
          archivedAt: null,
        };
        if (b.drillId) {
          const d = find(drills, b.drillId, "Drill");
          if (!drillView(u, d).canEdit)
            throw new ApiError("permission_denied", "You can't edit this drill");
          d.boardId = b.id;
          d.version += 1;
          d.updatedAt = b.updatedAt;
        }
        boards.push(b);
        return boardView(u, b);
      }),

    // --- drills ---
    studioDrills: (query = {}) =>
      run(() => {
        const u = currentUser();
        requireStaff(u);
        const visible = drills.filter((d) => canReadDrill(u, d));
        return filterDrills(visible, query).map((d) => drillView(u, d));
      }),

    saveStudioDrill: (input) =>
      idempotent("saveStudioDrill", input.idempotencyKey, () => {
        const u = currentUser();
        requireStaff(u);
        const v = validateDrillDraft(input);
        if (!v.ok)
          throw new ApiError(
            "invalid_argument",
            Object.values(v.errors)[0] ?? "Invalid drill",
            Object.entries(v.errors).map(([field, message]) => ({ field, message })),
          );
        if (input.id) {
          const d = find(drills, input.id, "Drill");
          if (!canReadDrill(u, d)) throw new ApiError("not_found", "Drill not found");
          if (!drillView(u, d).canEdit)
            throw new ApiError(
              "permission_denied",
              d.source === "template"
                ? "Templates are read-only — copy it to edit"
                : "You can't edit this drill",
            );
          checkVersion(d, input.version, "drill");
          Object.assign(d, v.draft, { version: d.version + 1, updatedAt: iso() });
          if (input.boardId !== undefined) d.boardId = input.boardId;
          return drillView(u, d);
        }
        const d: Drill = {
          ...v.draft,
          id: newId("drl"),
          sportKey: input.sportKey,
          source: "own",
          ownerUserId: u.id,
          boardId: input.boardId ?? null,
          version: 1,
          updatedAt: iso(),
          archivedAt: null,
        };
        drills.push(d);
        return drillView(u, d);
      }),

    forkStudioDrill: ({ id, idempotencyKey }) =>
      idempotent("forkStudioDrill", idempotencyKey, () => {
        const u = currentUser();
        requireStaff(u);
        const src = find(drills, id, "Drill");
        if (!canReadDrill(u, src)) throw new ApiError("not_found", "Drill not found");
        const d = forkDrill(src, newId("drl"), u.id, iso());
        const diagram = src.boardId ? boards.find((b) => b.id === src.boardId) : undefined;
        if (diagram) {
          const copy: StudioBoard = {
            ...structuredClone(diagram),
            id: newId("brd"),
            ownerUserId: u.id,
            drillId: d.id,
            version: 1,
            updatedAt: iso(),
          };
          boards.push(copy);
          d.boardId = copy.id;
        }
        drills.push(d);
        return drillView(u, d);
      }),

    // --- plans ---
    studioPlans: (query = {}) =>
      run(() => {
        const u = currentUser();
        requireStaff(u);
        return live(plans)
          .filter((p) =>
            p.teamId ? canReadTeam(u, p.teamId) : p.ownerUserId === u.id || isConsole(u),
          )
          .filter((p) => !query.teamId || p.teamId === query.teamId)
          .sort(byUpdated)
          .map(planSummary);
      }),

    studioPlan: (id) =>
      run(() => {
        const u = currentUser();
        const p = find(plans, id, "Session plan");
        if (p.teamId ? !canReadTeam(u, p.teamId) : p.ownerUserId !== u.id && !isConsole(u))
          throw new ApiError("not_found", "Session plan not found");
        return planView(u, p);
      }),

    saveStudioPlan: (input) =>
      idempotent("saveStudioPlan", input.idempotencyKey, () => {
        const u = currentUser();
        requireStaff(u);
        const title = input.title.trim();
        if (title.length < 2)
          throw new ApiError("invalid_argument", "Give the plan a title", [
            { field: "title", message: "Give the plan a title" },
          ]);
        const parsed = PlanContentSchema.safeParse({
          objectives: input.objectives,
          blocks: input.blocks,
        });
        if (!parsed.success)
          throw new ApiError(
            "invalid_argument",
            parsed.error.issues[0]?.message ?? "Invalid plan",
            parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          );
        for (const b of parsed.data.blocks)
          if (b.drillId && !drills.some((d) => d.id === b.drillId && canReadDrill(u, d)))
            throw new ApiError(
              "invalid_argument",
              `Block "${b.title}" links a drill you can't see`,
            );
        const t = teamOrNull(input.teamId);
        if (input.teamId && !t) throw new ApiError("not_found", "Team not found");
        if (t && !canEditTeam(u, t.id))
          throw new ApiError("permission_denied", "You can't plan for this team");
        if (input.id) {
          const p = find(plans, input.id, "Session plan");
          if (!planView(u, p).canEdit)
            throw new ApiError("permission_denied", "You can't edit this plan");
          checkVersion(p, input.version, "plan");
          if (p.eventId && input.teamId !== p.teamId)
            throw new ApiError(
              "failed_precondition",
              "Detach the plan from its session before changing team",
            );
          Object.assign(p, {
            title,
            sportKey: input.sportKey,
            teamId: input.teamId,
            objectives: parsed.data.objectives,
            blocks: parsed.data.blocks,
            version: p.version + 1,
            updatedAt: iso(),
          });
          return planView(u, p);
        }
        const p: SessionPlan = {
          id: newId("spl"),
          title,
          sportKey: input.sportKey,
          teamId: input.teamId,
          eventId: null,
          ownerUserId: u.id,
          objectives: parsed.data.objectives,
          blocks: parsed.data.blocks,
          version: 1,
          updatedAt: iso(),
          archivedAt: null,
        };
        plans.push(p);
        return planView(u, p);
      }),

    // --- lineups ---
    studioLineups: (query = {}) =>
      run(() => {
        const u = currentUser();
        requireStaff(u);
        return live(lineups)
          .filter((l) => canReadTeam(u, l.teamId))
          .filter((l) => !query.teamId || l.teamId === query.teamId)
          .sort(byUpdated)
          .map(lineupSummary);
      }),

    studioLineup: (id) =>
      run(() => {
        const u = currentUser();
        const l = find(lineups, id, "Lineup");
        if (!canReadTeam(u, l.teamId)) throw new ApiError("not_found", "Lineup not found");
        return lineupView(u, l);
      }),

    saveStudioLineup: (input) =>
      idempotent("saveStudioLineup", input.idempotencyKey, () => {
        const u = currentUser();
        const t = team404(input.teamId);
        if (!canReadTeam(u, t.id)) throw new ApiError("not_found", "Team not found");
        if (!canEditTeam(u, t.id))
          throw new ApiError("permission_denied", "You can't pick this team");
        const title = input.title.trim();
        if (title.length < 2) throw new ApiError("invalid_argument", "Give the lineup a title");
        const fm = input.formationId ? formation(input.formationId) : null;
        if (input.formationId && !fm) throw new ApiError("invalid_argument", "Unknown formation");
        if (fm && input.surfaceId && fm.format !== surface(input.surfaceId).format)
          throw new ApiError(
            "invalid_argument",
            `${fm.name} doesn't fit ${surface(input.surfaceId).label}`,
          );
        if (
          fm &&
          (input.slots.length !== fm.slots.length ||
            input.slots.some((s, i) => s.slotId !== fm.slots[i]!.id))
        )
          throw new ApiError("invalid_argument", "Slots don't match the formation");
        if (input.eventId) sessionFor(input.eventId, t.id);
        const squad = squadPlayers(t.id, input.eventId);
        const issues = checkLineup(
          input,
          squad.map((p) => ({
            athleteId: p.athleteId,
            availability: p.availability,
            eligible: p.eligibility !== "ineligible",
          })),
          {
            playersPerSide: input.surfaceId ? surface(input.surfaceId).playersPerSide : null,
            maxBench: sport(t.sportKey).studio.maxBench,
          },
        ).filter((i) => i.level === "error");
        // Picking an unavailable player is allowed as a draft; duplicates and outsiders are not.
        const blocking = issues.filter((i) => !/unavailable|isn't eligible/.test(i.message));
        if (blocking.length)
          throw new ApiError(
            "invalid_argument",
            blocking[0]!.message,
            blocking.map((i) => ({ field: i.athleteId ?? "lineup", message: i.message })),
          );
        const content = {
          formationId: input.formationId,
          slots: input.slots,
          bench: input.bench,
          captainId: input.captainId,
          setPieces: input.setPieces,
          notes: input.notes,
        };
        if (input.id) {
          const l = find(lineups, input.id, "Lineup");
          checkVersion(l, input.version, "lineup");
          if (l.teamId !== t.id)
            throw new ApiError("failed_precondition", "A lineup can't change team");
          Object.assign(l, content, {
            title,
            eventId: input.eventId,
            surfaceId: input.surfaceId,
            sharedWithAthletes: input.sharedWithAthletes,
            version: l.version + 1,
            updatedAt: iso(),
          });
          syncEventLink("lineup", l.id, l.eventId);
          return lineupView(u, l);
        }
        const l: Lineup = {
          ...content,
          id: newId("lnp"),
          title,
          sportKey: t.sportKey,
          teamId: t.id,
          eventId: input.eventId,
          surfaceId: input.surfaceId,
          ownerUserId: u.id,
          sharedWithAthletes: input.sharedWithAthletes,
          version: 1,
          updatedAt: iso(),
          archivedAt: null,
        };
        lineups.push(l);
        syncEventLink("lineup", l.id, l.eventId);
        return lineupView(u, l);
      }),

    archiveStudioItem: ({ kind, id, idempotencyKey }) =>
      idempotent("archiveStudioItem", idempotencyKey, () => {
        const u = currentUser();
        const at = iso();
        if (kind === "board") {
          const b = find(boards, id, "Board");
          if (!canReadBoard(u, b) || !boardView(u, b).canEdit)
            throw new ApiError("permission_denied", "You can't archive this board");
          b.archivedAt = at;
          for (const d of drills) if (d.boardId === b.id) d.boardId = null;
        } else if (kind === "drill") {
          const d = find(drills, id, "Drill");
          if (!drillView(u, d).canEdit)
            throw new ApiError("permission_denied", "You can't archive this drill");
          d.archivedAt = at;
        } else if (kind === "plan") {
          const p = find(plans, id, "Session plan");
          if (!planView(u, p).canEdit)
            throw new ApiError("permission_denied", "You can't archive this plan");
          p.archivedAt = at;
          syncEventLink("plan", p.id, null);
        } else {
          const l = find(lineups, id, "Lineup");
          if (!canEditTeam(u, l.teamId))
            throw new ApiError("permission_denied", "You can't archive this lineup");
          l.archivedAt = at;
          syncEventLink("lineup", l.id, null);
        }
        return { archived: true as const };
      }),

    attachToSession: ({ kind, id, eventId, idempotencyKey }) =>
      idempotent("attachToSession", idempotencyKey, () => {
        const u = currentUser();
        const item =
          kind === "plan" ? find(plans, id, "Session plan") : find(lineups, id, "Lineup");
        const teamId = item.teamId;
        if (!canEditTeam(u, teamId))
          throw new ApiError("permission_denied", "You can't change this team's sessions");
        if (eventId) {
          const e = sessionFor(eventId, teamId);
          if (!canEditTeam(u, e.teamId))
            throw new ApiError("permission_denied", "You can't change this team's sessions");
          if (kind === "lineup" && e.kind !== "match")
            throw new ApiError("failed_precondition", "Lineups attach to matches");
          // One plan / lineup per session: the previous one is detached.
          for (const other of kind === "plan" ? plans : lineups)
            if (other.eventId === eventId && other.id !== id) other.eventId = null;
        }
        const prev = item.eventId;
        item.eventId = eventId;
        item.updatedAt = iso();
        item.version += 1;
        syncEventLink(kind, item.id, eventId, prev);
        return eventId ? sessionStudioView(u, eventId) : null;
      }),

    sessionStudio: (eventId) => run(() => sessionStudioView(currentUser(), eventId)),

    myRoles: () =>
      run(() => {
        const u = currentUser();
        const subjects = roleSubjects(u);
        const out: MyRoleCard[] = [];
        for (const athleteId of subjects) {
          const teams = new Set(
            world.enrollments
              .filter((e) => e.athleteId === athleteId && e.endedOn === null)
              .map((e) => e.teamId),
          );
          for (const b of live(boards)) {
            if (!b.sharedWithAthletes || !b.teamId || !teams.has(b.teamId)) continue;
            const r = myRoleOf(b.content, athleteId);
            const lane = b.content.swim?.lanes.find((l) => l.athleteIds.includes(athleteId));
            if (!r && !lane) continue;
            out.push({
              kind: "board",
              athleteId: athleteId as Id<"athlete">,
              athleteName: athleteName(athleteId),
              id: b.id,
              title: b.title,
              sportKey: b.sportKey,
              team: teamRef(team404(b.teamId)),
              role: r?.token.role ?? (lane ? lane.name : null),
              note: r?.token.note ?? null,
              updatedAt: b.updatedAt,
            });
          }
          for (const l of live(lineups)) {
            if (!l.sharedWithAthletes || !teams.has(l.teamId)) continue;
            const slot = l.slots.find((s) => s.athleteId === athleteId);
            const benched = l.bench.includes(athleteId as Id<"athlete">);
            if (!slot && !benched) continue;
            out.push({
              kind: "lineup",
              athleteId: athleteId as Id<"athlete">,
              athleteName: athleteName(athleteId),
              id: l.id,
              title: l.title,
              sportKey: l.sportKey,
              team: teamRef(team404(l.teamId)),
              role: slot ? slot.role : "Bench",
              note: l.captainId === athleteId ? "Captain" : null,
              updatedAt: l.updatedAt,
            });
          }
        }
        return out.sort(byUpdated);
      }),

    myRole: ({ id, athleteId }) =>
      run(() => {
        const u = currentUser();
        const subjects = roleSubjects(u);
        const who = athleteId ?? [...subjects][0];
        if (!who || !subjects.has(who)) throw new ApiError("not_found", "Not found");
        const teams = new Set(
          world.enrollments
            .filter((e) => e.athleteId === who && e.endedOn === null)
            .map((e) => e.teamId),
        );
        if (id.startsWith("brd_")) {
          const b = boards.find((x) => x.id === id && !x.archivedAt);
          if (!b || !b.sharedWithAthletes || !b.teamId || !teams.has(b.teamId))
            throw new ApiError("not_found", "Board not found");
          const lane = b.content.swim?.lanes.find((l) => l.athleteIds.includes(who));
          return {
            athleteId: who as Id<"athlete">,
            kind: "board" as const,
            id: b.id,
            title: b.title,
            sportKey: b.sportKey,
            team: teamRef(team404(b.teamId)),
            content: b.content,
            role: myRoleOf(b.content, who),
            lane: lane?.name ?? null,
            updatedAt: b.updatedAt,
          };
        }
        const l = lineups.find((x) => x.id === id && !x.archivedAt);
        if (!l || !l.sharedWithAthletes || !teams.has(l.teamId))
          throw new ApiError("not_found", "Lineup not found");
        const names = new Map(
          [...l.slots.map((s) => s.athleteId), ...l.bench]
            .filter((x): x is Id<"athlete"> => !!x)
            .map((a) => [a, squadRef(a, l.teamId)] as const),
        );
        const content = lineupBoard(l, names);
        return {
          athleteId: who as Id<"athlete">,
          kind: "lineup" as const,
          id: l.id,
          title: l.title,
          sportKey: l.sportKey,
          team: teamRef(team404(l.teamId)),
          content,
          role: myRoleOf(content, who),
          lane: null,
          updatedAt: l.updatedAt,
        };
      }),
  };

  /** Mirrors a Studio attachment onto the Agenda session (the Agenda owns the field). */
  function syncEventLink(
    kind: "plan" | "lineup",
    itemId: string,
    eventId: string | null,
    prevEventId?: string | null,
  ) {
    const field = kind === "plan" ? "sessionPlanId" : "lineupId";
    for (const e of world.events as LinkableEvent[]) {
      if (e[field] === itemId && e.id !== eventId) e[field] = null;
      if (prevEventId && e.id === prevEventId && e[field] === itemId) e[field] = null;
      if (eventId && e.id === eventId) e[field] = itemId;
    }
  }

  // --- seed -------------------------------------------------------------------------------
  function seed() {
    const t0 = new Date(now().getTime() - 3 * 86_400_000).toISOString();
    const coach = (teamId: string): Id<"user"> => {
      const a = world.assignments.find(
        (x) => x.teamId === teamId && x.role === "head_coach" && x.endedOn === null,
      );
      const s = a ? world.staff.find((x) => x.id === a.staffId) : undefined;
      return (s?.userId ?? world.users[0]!.id) as Id<"user">;
    };
    const drill = (
      id: string,
      sportKey: Drill["sportKey"],
      title: string,
      category: Drill["category"],
      durationMin: number,
      intensity: number,
      players: [number, number | null],
      rest: Partial<Drill> = {},
    ) =>
      drills.push({
        id: id as Id<"drill">,
        sportKey,
        title,
        category,
        objective: rest.objective ?? "",
        durationMin,
        intensity,
        minPlayers: players[0],
        maxPlayers: players[1],
        equipment: rest.equipment ?? [],
        coachingPoints: rest.coachingPoints ?? [],
        tags: rest.tags ?? [],
        ageGroups: rest.ageGroups ?? [],
        source: rest.source ?? "template",
        ownerUserId: rest.ownerUserId ?? null,
        boardId: null,
        version: 1,
        updatedAt: t0,
        archivedAt: null,
      });

    drill(
      "drl_warmup11",
      "football",
      "Dynamic warm-up (FIFA 11+ part 1)",
      "warm_up",
      12,
      2,
      [4, null],
      {
        objective: "Raise temperature, mobilise hips and ankles, prime change of direction.",
        equipment: ["cones"],
        coachingPoints: ["Knees over toes on landings", "Stay light on the balls of the feet"],
        tags: ["injury prevention"],
      },
    );
    drill("drl_rondo", "football", "Rondo 4v1", "technical", 12, 3, [5, 10], {
      objective: "Keep the ball under pressure with quick one- and two-touch passing.",
      equipment: ["cones", "bibs", "balls"],
      coachingPoints: [
        "Open body shape to see two passes",
        "Pass to the far foot",
        "Move after every pass",
      ],
      tags: ["passing", "possession"],
    });
    drill(
      "drl_triangle",
      "football",
      "Passing triangle with third-man run",
      "technical",
      15,
      3,
      [6, 12],
      {
        objective: "Timing of the third-man run off a wall pass.",
        equipment: ["cones", "balls"],
        coachingPoints: ["Check away before you check in", "Weight of pass leads the runner"],
        tags: ["passing", "combination"],
      },
    );
    drill("drl_finish", "football", "Finishing 1v1 vs keeper", "technical", 15, 4, [4, 16], {
      objective: "Composure in front of goal: shift the keeper, pick a corner.",
      equipment: ["goal", "balls", "cones"],
      coachingPoints: ["Head up on the last touch", "Low and across the keeper"],
      tags: ["finishing", "shooting"],
    });
    drill("drl_press", "football", "Pressing trigger 6v4", "tactical", 18, 4, [10, 14], {
      objective: "Press as a unit on a backward pass or a poor first touch.",
      equipment: ["cones", "bibs", "mini goals"],
      coachingPoints: [
        "Curve the run to cut the passing lane",
        "Nearest player presses, next two cover",
      ],
      tags: ["pressing", "defending"],
    });
    drill("drl_ssg", "football", "Small-sided game 4v4 + keepers", "game", 16, 5, [8, 10], {
      objective: "Apply the session theme in a game with scoring conditions.",
      equipment: ["goals", "bibs", "balls"],
      coachingPoints: ["Bonus goal after three passes"],
      tags: ["game"],
    });
    drill("drl_corner", "football", "Near-post corner routine", "set_piece", 10, 2, [8, 14], {
      objective: "Flick-on at the near post, runners attack the back post.",
      equipment: ["balls", "mannequins"],
      tags: ["set piece", "corner"],
    });
    drill("drl_cooldown", "football", "Cool-down & stretch", "cool_down", 8, 1, [1, null], {
      objective: "Bring the heart rate down, static stretches for hamstrings, quads, calves.",
      tags: ["recovery"],
    });
    drill("drl_u10pattern", "football", "Elite U10 passing pattern", "technical", 14, 3, [6, 12], {
      source: "academy",
      objective: "The academy's standard build-up pattern for the U10 age group.",
      equipment: ["cones", "balls"],
      ageGroups: ["U10"],
      tags: ["curriculum", "build-up"],
    });
    drill("drl_mikan", "basketball", "Mikan drill", "technical", 8, 3, [1, 6], {
      equipment: ["balls"],
      tags: ["finishing"],
    });
    drill("drl_weave", "basketball", "3-man weave", "warm_up", 10, 3, [3, 15], {
      equipment: ["balls"],
      tags: ["passing"],
    });
    drill("drl_shell", "basketball", "Shell drill 4v4", "tactical", 15, 4, [8, 8], {
      tags: ["defence", "help side"],
    });
    drill("drl_crosscourt", "tennis", "Cross-court rally", "technical", 15, 3, [2, 4], {
      equipment: ["balls", "cones"],
      coachingPoints: ["Aim a metre inside the sideline", "Recover to the centre mark"],
      tags: ["consistency"],
    });
    drill("drl_serve", "tennis", "Serve targets", "technical", 12, 2, [1, 4], {
      equipment: ["balls", "cones"],
      tags: ["serve"],
    });
    drill("drl_kick", "swimming", "Kick set with board", "technical", 10, 3, [1, 12], {
      equipment: ["kickboard", "fins"],
      tags: ["kick"],
    });
    drill("drl_threshold", "swimming", "Threshold main set", "physical", 30, 4, [1, 12], {
      tags: ["EN2", "aerobic"],
    });
    drill("drl_kihon", "karate", "Kihon combination", "technical", 15, 3, [1, null], {
      tags: ["kihon"],
    });

    // A drill diagram: the rondo.
    const rondoContent: BoardContent = {
      ...emptyBoardContent("field", "football-5"),
      tokens: [
        ["p1", 12, 9],
        ["p2", 24, 9],
        ["p3", 24, 18],
        ["p4", 12, 18],
      ].map(([id, x, y]) => ({
        id: id as string,
        layerId: "players",
        kind: "player" as const,
        athleteId: null,
        label: "",
        number: null,
        role: null,
        slotId: null,
        x: x as number,
        y: y as number,
        note: null,
      })),
      equipment: [
        ["c1", 11, 8],
        ["c2", 25, 8],
        ["c3", 25, 19],
        ["c4", 11, 19],
      ].map(([id, x, y]) => ({
        id: id as string,
        layerId: "equipment",
        kind: "cone" as const,
        x: x as number,
        y: y as number,
        rotation: 0,
      })),
      arrows: [
        {
          id: "a1",
          layerId: "drawing",
          type: "pass" as const,
          points: [12, 9, 24, 9],
          fromTokenId: "p1",
          toTokenId: "p2",
          appearsAt: 0,
          label: null,
        },
        {
          id: "a2",
          layerId: "drawing",
          type: "pass" as const,
          points: [24, 9, 24, 18],
          fromTokenId: "p2",
          toTokenId: "p3",
          appearsAt: 1,
          label: null,
        },
      ],
    };
    rondoContent.tokens.push({
      id: "d1",
      layerId: "players",
      kind: "opponent",
      athleteId: null,
      label: "",
      number: null,
      role: null,
      slotId: null,
      x: 18,
      y: 13.5,
      note: null,
    });
    rondoContent.frames = [
      {
        id: "f1",
        durationMs: 1200,
        positions: { d1: { x: 22, y: 11 } },
        label: "Press the receiver",
      },
    ];
    const rondoBoard: StudioBoard = {
      id: "brd_rondo",
      title: "Rondo 4v1",
      sportKey: "football",
      teamId: null,
      ownerUserId: world.users[0]!.id as Id<"user">,
      content: parseBoardContent(rondoContent),
      sharedWithAthletes: false,
      drillId: "drl_rondo",
      version: 1,
      updatedAt: t0,
      archivedAt: null,
    };
    boards.push(rondoBoard);
    drills.find((d) => d.id === "drl_rondo")!.boardId = rondoBoard.id;

    // U10 shape: the real squad on a 7-a-side pitch, with a two-step move.
    const u10 = world.teams.find((t) => t.id === "tea_u10");
    if (u10) {
      const roster = ctx.rosterIds(u10.id) as Id<"athlete">[];
      let content = applyFormation(emptyBoardContent("field", "football-7"), "7-231");
      content.tokens.forEach((tok, i) => {
        const a = roster[i];
        if (a) content = placeAthlete(content, squadRef(a, u10.id), { tokenId: tok.id });
      });
      const st = content.tokens.find((t) => t.slotId === "st");
      const lm = content.tokens.find((t) => t.slotId === "lm");
      if (st && lm) {
        content.tokens = content.tokens.map((t) =>
          t.id === st.id
            ? {
                ...t,
                note: "Pin the centre-back, then spin in behind when the winger gets his head up.",
              }
            : t.id === lm.id
              ? { ...t, note: "Hold the width. Drive at the full-back and cross early." }
              : t,
        );
        content.arrows = [
          {
            id: "a1",
            layerId: "drawing",
            type: "dribble",
            points: [lm.x, lm.y, lm.x + 12, lm.y - 1],
            fromTokenId: lm.id,
            toTokenId: null,
            appearsAt: 0,
            label: null,
          },
          {
            id: "a2",
            layerId: "drawing",
            type: "run",
            points: [st.x, st.y, st.x + 8, st.y - 6],
            fromTokenId: st.id,
            toTokenId: null,
            appearsAt: 1,
            label: "Spin",
          },
          {
            id: "a3",
            layerId: "drawing",
            type: "pass",
            points: [lm.x + 12, lm.y - 1, st.x + 8, st.y - 6],
            fromTokenId: lm.id,
            toTokenId: st.id,
            appearsAt: 1,
            label: null,
          },
        ];
        content.frames = [
          {
            id: "f1",
            durationMs: 1400,
            positions: { [lm.id]: { x: lm.x + 12, y: lm.y - 1 } },
            label: "Winger drives",
          },
          {
            id: "f2",
            durationMs: 1200,
            positions: { [st.id]: { x: st.x + 8, y: st.y - 6 } },
            label: "Striker spins",
          },
        ];
        content.notes = [
          { id: "n1", layerId: "notes", x: 30, y: 3, text: "Trigger: winger faces forward" },
        ];
      }
      boards.push({
        id: "brd_u10shape",
        title: "U10 — attacking down the left",
        sportKey: "football",
        teamId: u10.id,
        ownerUserId: coach(u10.id),
        content: parseBoardContent(content),
        sharedWithAthletes: true,
        drillId: null,
        version: 1,
        updatedAt: t0,
        archivedAt: null,
      });

      // A plan attached to the next U10 training, and a lineup for the next match.
      const upcoming = (kind: string) =>
        world.events
          .filter(
            (e) =>
              e.teamId === u10.id &&
              e.kind === kind &&
              e.status !== "cancelled" &&
              Date.parse(e.startsAt) > now().getTime(),
          )
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
      const training = upcoming("training");
      const plan: SessionPlan = {
        id: "spl_u10thu",
        title: "U10 — passing & finishing",
        sportKey: "football",
        teamId: u10.id,
        eventId: training?.id ?? null,
        ownerUserId: coach(u10.id),
        objectives: "Play through the thirds with third-man runs; finish early.",
        blocks: [
          {
            id: "b1",
            phase: "warm_up",
            title: "Dynamic warm-up",
            drillId: "drl_warmup11",
            durationMin: 12,
            intensity: 2,
            notes: null,
          },
          {
            id: "b2",
            phase: "drill",
            title: "Rondo 4v1",
            drillId: "drl_rondo",
            durationMin: 12,
            intensity: 3,
            notes: "Two-touch max after 5 min",
          },
          {
            id: "b3",
            phase: "drill",
            title: "Finishing 1v1 vs keeper",
            drillId: "drl_finish",
            durationMin: 15,
            intensity: 4,
            notes: null,
          },
          {
            id: "b4",
            phase: "game",
            title: "4v4 + keepers",
            drillId: "drl_ssg",
            durationMin: 16,
            intensity: 5,
            notes: "Goal counts double after a third-man run",
          },
          {
            id: "b5",
            phase: "cool_down",
            title: "Cool-down & stretch",
            drillId: "drl_cooldown",
            durationMin: 8,
            intensity: 1,
            notes: null,
          },
        ],
        version: 1,
        updatedAt: t0,
        archivedAt: null,
      };
      plans.push(plan);
      if (plan.eventId) syncEventLink("plan", plan.id, plan.eventId);

      const match = upcoming("match");
      const available = squadPlayers(u10.id, match?.id ?? null);
      const fm = formation("7-231")!;
      let lineup: Lineup = {
        id: "lnp_u10next",
        title: match ? `U10 vs ${match.opponent ?? "opponent"}` : "U10 — next match",
        sportKey: "football",
        teamId: u10.id,
        eventId: match?.id ?? null,
        surfaceId: "football-7",
        formationId: fm.id,
        slots: slotsFor(fm),
        bench: [],
        captainId: null,
        setPieces: [
          { kind: "corner_left", takerId: null, boardId: null, note: "Near-post flick" },
          { kind: "penalty", takerId: null, boardId: null, note: null },
        ],
        notes: "Arrive 45 min before kick-off.",
        ownerUserId: coach(u10.id),
        sharedWithAthletes: true,
        version: 1,
        updatedAt: t0,
        archivedAt: null,
      };
      const fit = available.filter((p) => p.availability !== "unavailable");
      lineup = {
        ...lineup,
        slots: lineup.slots.map((s, i) => ({ ...s, athleteId: fit[i]?.athleteId ?? null })),
      };
      lineup = {
        ...lineup,
        bench: fit.slice(fm.slots.length, fm.slots.length + 5).map((p) => p.athleteId),
      };
      const starters = lineup.slots.map((s) => s.athleteId).filter((x): x is Id<"athlete"> => !!x);
      lineup = {
        ...lineup,
        captainId: starters[1] ?? null,
        setPieces: lineup.setPieces.map((p, i) => ({
          ...p,
          takerId: starters[i === 0 ? 3 : 6] ?? null,
        })),
      };
      lineups.push(lineup);
      if (lineup.eventId) syncEventLink("lineup", lineup.id, lineup.eventId);
    }

    // Swim squad: a set board with lanes (Zain's "My role" is his lane).
    const swim = world.teams.find((t) => t.sportKey === "swimming");
    if (swim) {
      const roster = ctx.rosterIds(swim.id);
      const content = emptyBoardContent("sets", null);
      const set = (text: string, id: string) => parseSwimSet(text, id)!;
      content.swim = {
        poolLength: 25,
        blocks: [
          {
            id: "warm",
            title: "Warm-up",
            rounds: 1,
            sets: [set("1x400 choice on 7:00 REC", "s1"), set("4x50 kick on 1:10 EN1", "s2")],
          },
          {
            id: "main",
            title: "Main set",
            rounds: 2,
            sets: [set("8x50 free on 1:00 EN2", "s3"), set("4x100 im on 1:50 EN2", "s4")],
          },
          {
            id: "down",
            title: "Swim-down",
            rounds: 1,
            sets: [set("1x200 choice on 4:00 REC", "s5")],
          },
        ],
        lanes: [
          { id: "l1", name: "Lane 1 · fast", intervalOffsetSec: 0, athleteIds: roster.slice(0, 3) },
          { id: "l2", name: "Lane 2", intervalOffsetSec: 5, athleteIds: roster.slice(3, 6) },
          { id: "l3", name: "Lane 3", intervalOffsetSec: 10, athleteIds: roster.slice(6) },
        ],
      };
      boards.push({
        id: "brd_swimthreshold",
        title: "Tuesday threshold set",
        sportKey: "swimming",
        teamId: swim.id,
        ownerUserId: coach(swim.id),
        content: parseBoardContent(content),
        sharedWithAthletes: true,
        drillId: null,
        version: 1,
        updatedAt: t0,
        archivedAt: null,
      });
    }
  }

  return { methods, tables: { boards, drills, plans, lineups } };
}

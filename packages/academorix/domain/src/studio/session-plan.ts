/**
 * The session plan builder: warm-up → drills → game → cool-down, each block with a
 * duration and intensity. A plan can be attached to a calendar session (the Agenda owns
 * the session; the session carries an optional `sessionPlanId`). Pure rules: totals,
 * load, ordering advice, fit against the session length, reordering.
 */
import { z } from "../core/zod";

import type { Id, Iso } from "../core/ids";
import type { SportKey } from "../sports/sports";
import { Intensity, type IntensityLevel } from "./drills";

export const PLAN_PHASES = ["warm_up", "drill", "game", "cool_down"] as const;
export type PlanPhase = (typeof PLAN_PHASES)[number];

export const PLAN_PHASE_LABEL: Readonly<Record<PlanPhase, string>> = {
  warm_up: "Warm-up",
  drill: "Drill",
  game: "Game",
  cool_down: "Cool-down",
};

export const PlanBlockSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(40)),
  phase: z.enum(PLAN_PHASES),
  title: z.string().check(z.trim(), z.minLength(1, "Name the block"), z.maxLength(80)),
  drillId: z.nullable(z.string()),
  durationMin: z.number().check(z.int(), z.gte(1, "At least a minute"), z.lte(180)),
  intensity: Intensity,
  notes: z.nullable(z.string().check(z.maxLength(500))),
  /** The plan groups this block is for (row 26); absent or empty = the whole squad. */
  groupIds: z.optional(
    z.array(z.string().check(z.minLength(1), z.maxLength(40))).check(z.maxLength(8)),
  ),
});
export type PlanBlock = z.output<typeof PlanBlockSchema>;

export const PLAN_GROUP_NAME_MAX = 24;
export const PLAN_MAX_GROUPS = 8;

/**
 * A group the squad is split into for this session (row 26): a name ("Bibs", "Group B"), the
 * coach who runs it (a staff id of the team's coaches) and its players (athlete ids of the team's
 * roster). Names are read per request from the team's staff and roster, never stored here.
 */
export const PlanGroupSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(40)),
  name: z
    .string()
    .check(z.trim(), z.minLength(1, "Name the group"), z.maxLength(PLAN_GROUP_NAME_MAX)),
  coachStaffId: z.nullable(z.string().check(z.minLength(1), z.maxLength(64))),
  athleteIds: z.array(z.string().check(z.minLength(1), z.maxLength(64))).check(z.maxLength(60)),
});
export type PlanGroup = z.infer<typeof PlanGroupSchema>;

export const PlanContentSchema = z.object({
  objectives: z.string().check(z.maxLength(500)),
  blocks: z.array(PlanBlockSchema).check(z.maxLength(40)),
  /** Squad groups and their coaches (row 26); absent on plans saved before groups existed. */
  groups: z.optional(z.array(PlanGroupSchema).check(z.maxLength(PLAN_MAX_GROUPS))),
});
export type PlanContent = z.output<typeof PlanContentSchema>;

/** A team as a plan's groups are checked against: its roster's athlete ids and its coaches. */
export interface PlanSquad {
  athleteIds: ReadonlySet<string>;
  coachStaffIds: ReadonlySet<string>;
}

/**
 * Why a plan's groups can't be saved, or null. Group ids are unique, a player sits in one group,
 * a block names only this plan's groups, and — checked against the plan's team — every player is
 * on its roster and every coach is one of its coaches. A plan without a team has no players or
 * coaches in its groups.
 */
export function planGroupProblem(
  c: Pick<PlanContent, "blocks" | "groups">,
  team: PlanSquad | null,
): string | null {
  const groups = c.groups ?? [];
  const ids = new Set(groups.map((g) => g.id));
  if (ids.size !== groups.length) return "Two groups share an id";
  const seen = new Set<string>();
  for (const g of groups) {
    for (const a of g.athleteIds) {
      if (seen.has(a)) return "A player is in two groups";
      seen.add(a);
      if (!team?.athleteIds.has(a)) return `"${g.name}" names a player who isn't in this squad`;
    }
    if (g.coachStaffId && !team?.coachStaffIds.has(g.coachStaffId))
      return `"${g.name}" is run by someone who doesn't coach this team`;
  }
  for (const b of c.blocks)
    if ((b.groupIds ?? []).some((id) => !ids.has(id)))
      return `"${b.title}" is for a group this plan doesn't have`;
  return null;
}

/**
 * A plan's stored groups with whoever has left the team taken out: a player no longer on its
 * roster, and a coach who no longer coaches it (the group keeps its id, name and blocks, run by no
 * one). Against no team every player and coach goes, as a plan without a team holds none. Stored
 * groups are read and kept through this, so a leaver is never shown or sent back; groups an editor
 * sends are checked strictly by `planGroupProblem` instead.
 */
export function prunePlanGroups(groups: readonly PlanGroup[], team: PlanSquad | null): PlanGroup[] {
  return groups.map((g) => ({
    ...g,
    coachStaffId: g.coachStaffId && team?.coachStaffIds.has(g.coachStaffId) ? g.coachStaffId : null,
    athleteIds: g.athleteIds.filter((a) => team?.athleteIds.has(a) ?? false),
  }));
}

/** Who `prunePlanGroups` took out of a plan's groups: each player and coach id once, in order. */
export interface PlanGroupsPruned {
  athleteIds: string[];
  coachStaffIds: string[];
}

/** The players and coaches in `before` that `after` (its pruned copy) no longer holds. */
export function prunedFromPlanGroups(
  before: readonly PlanGroup[],
  after: readonly PlanGroup[],
): PlanGroupsPruned {
  const now = new Map(after.map((g) => [g.id, g]));
  const athleteIds = new Set<string>();
  const coachStaffIds = new Set<string>();
  for (const g of before) {
    const kept = now.get(g.id);
    const stays = new Set(kept?.athleteIds ?? []);
    for (const a of g.athleteIds) if (!stays.has(a)) athleteIds.add(a);
    if (g.coachStaffId && kept?.coachStaffId !== g.coachStaffId) coachStaffIds.add(g.coachStaffId);
  }
  return { athleteIds: [...athleteIds], coachStaffIds: [...coachStaffIds] };
}

/** A plan keeps its newest change notes only. */
export const PLAN_CHANGE_NOTES_KEPT = 20;

/** Someone a change note names: their id beside the name they had when it was written. */
export interface PlanChangeNotePerson {
  id: string;
  name: string;
}

/**
 * A line in a plan's change notes: who a save took out of the plan's groups because they left the
 * squad or no longer coach the team, so a coach can see who went. Kept on the plan (newest first)
 * and shown to the plan's readers only; never in a message, a notification, analytics or the
 * audit body (the audit records counts).
 */
export interface PlanChangeNote {
  at: Iso;
  text: string;
  players: PlanChangeNotePerson[];
  coaches: PlanChangeNotePerson[];
}

const listOf = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/**
 * The change note for what a save pruned, or null when it pruned no one. Names come from the
 * roster and staff read at save time; someone no read can name is "a player" / "a coach", their
 * id still kept.
 */
export function planPruneNote(
  pruned: PlanGroupsPruned,
  name: { player: (id: string) => string | null; coach: (id: string) => string | null },
  at: Iso,
): PlanChangeNote | null {
  if (!pruned.athleteIds.length && !pruned.coachStaffIds.length) return null;
  const players = pruned.athleteIds.map((id) => ({ id, name: name.player(id) ?? "a player" }));
  const coaches = pruned.coachStaffIds.map((id) => ({ id, name: name.coach(id) ?? "a coach" }));
  const parts: string[] = [];
  if (players.length)
    parts.push(`Removed from groups: ${players.map((p) => p.name).join(", ")} (left the squad)`);
  if (coaches.length) {
    const who = listOf(coaches.map((c) => c.name));
    parts.push(
      `${who.charAt(0).toUpperCase()}${who.slice(1)} no longer ${coaches.length === 1 ? "coaches" : "coach"} this team`,
    );
  }
  return { at, text: parts.join(". "), players, coaches };
}

/** A plan's change notes with `note` added first, the newest `PLAN_CHANGE_NOTES_KEPT` kept. */
export function withPlanChangeNote(
  notes: readonly PlanChangeNote[] | null | undefined,
  note: PlanChangeNote,
): PlanChangeNote[] {
  return [note, ...(notes ?? [])].slice(0, PLAN_CHANGE_NOTES_KEPT);
}

/** Which players each block is for: its groups' players, or null for the whole squad. */
export function blockPlayers(
  c: Pick<PlanContent, "groups">,
  b: Pick<PlanBlock, "groupIds">,
): string[] | null {
  const want = new Set(b.groupIds ?? []);
  if (!want.size) return null;
  return (c.groups ?? []).filter((g) => want.has(g.id)).flatMap((g) => g.athleteIds);
}

export interface SessionPlan extends PlanContent {
  id: Id<"sessionPlan">;
  title: string;
  sportKey: SportKey;
  teamId: Id<"team"> | null;
  /** The calendar session this plan is attached to. */
  eventId: Id<"event"> | null;
  ownerUserId: Id<"user">;
  version: number;
  updatedAt: Iso;
  archivedAt: Iso | null;
}

export interface PlanTotals {
  minutes: number;
  byPhase: Readonly<Record<PlanPhase, number>>;
  /** Duration-weighted mean intensity, 1 decimal (0 for an empty plan). */
  avgIntensity: number;
  /** Σ minutes × intensity — a session-RPE-style training load. */
  load: number;
  peakIntensity: IntensityLevel | 0;
}

export function planTotals(p: Pick<PlanContent, "blocks">): PlanTotals {
  const byPhase = { warm_up: 0, drill: 0, game: 0, cool_down: 0 } as Record<PlanPhase, number>;
  let minutes = 0;
  let load = 0;
  let peak = 0;
  for (const b of p.blocks) {
    minutes += b.durationMin;
    byPhase[b.phase] += b.durationMin;
    load += b.durationMin * b.intensity;
    peak = Math.max(peak, b.intensity);
  }
  return {
    minutes,
    byPhase,
    avgIntensity: minutes ? Math.round((load / minutes) * 10) / 10 : 0,
    load,
    peakIntensity: peak as IntensityLevel | 0,
  };
}

export interface PlanAdvice {
  level: "error" | "warning";
  message: string;
  blockId?: string;
}

/**
 * Coaching-sense checks (warnings) plus hard validation (errors). `sessionMinutes` is the
 * attached session's length, when there is one.
 */
export function checkPlan(p: PlanContent, sessionMinutes: number | null = null): PlanAdvice[] {
  const out: PlanAdvice[] = [];
  const parsed = PlanContentSchema.safeParse(p);
  if (!parsed.success)
    for (const i of parsed.error.issues) {
      const idx = typeof i.path[1] === "number" ? i.path[1] : null;
      out.push({
        level: "error",
        message: i.message,
        blockId: idx !== null ? p.blocks[idx]?.id : undefined,
      });
    }
  const ids = new Set<string>();
  for (const b of p.blocks) {
    if (ids.has(b.id))
      out.push({ level: "error", message: "Two blocks share an id", blockId: b.id });
    ids.add(b.id);
  }
  if (!p.blocks.length) return out;
  const first = p.blocks[0]!;
  const last = p.blocks[p.blocks.length - 1]!;
  if (first.phase !== "warm_up") out.push({ level: "warning", message: "Start with a warm-up" });
  if (last.phase !== "cool_down")
    out.push({ level: "warning", message: "Finish with a cool-down" });
  p.blocks.forEach((b, i) => {
    if (b.phase === "warm_up" && i > 0 && p.blocks.slice(0, i).some((x) => x.phase !== "warm_up"))
      out.push({ level: "warning", message: "Warm-up after the main work", blockId: b.id });
    if (b.phase === "warm_up" && b.intensity >= 4)
      out.push({ level: "warning", message: "Warm-up intensity is high", blockId: b.id });
    if (b.phase === "cool_down" && b.intensity >= 3)
      out.push({ level: "warning", message: "Cool-down should be light", blockId: b.id });
  });
  const t = planTotals(p);
  if (sessionMinutes !== null && t.minutes > sessionMinutes)
    out.push({
      level: "warning",
      message: `Plan runs ${t.minutes - sessionMinutes} min over the session`,
    });
  return out;
}

/** Moves a block (dnd-kit sortable → arrayMove semantics). */
export function moveBlock<T>(blocks: readonly T[], from: number, to: number): T[] {
  const next = [...blocks];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
  return next;
}

/** Start offsets per block ("0:00 warm-up, 0:15 rondo…"), minutes from the start. */
export function blockStarts(blocks: readonly Pick<PlanBlock, "durationMin">[]): number[] {
  const out: number[] = [];
  let t = 0;
  for (const b of blocks) {
    out.push(t);
    t += b.durationMin;
  }
  return out;
}

/** Scales block durations to fit a session length, keeping each ≥ 1 minute. */
export function fitToSession<T extends Pick<PlanBlock, "durationMin">>(
  blocks: readonly T[],
  minutes: number,
): T[] {
  const total = blocks.reduce((s, b) => s + b.durationMin, 0);
  if (!total || minutes <= 0) return [...blocks];
  const scaled = blocks.map((b) => ({
    ...b,
    durationMin: Math.max(1, Math.round((b.durationMin * minutes) / total)),
  }));
  // Absorb rounding drift in the longest block.
  const drift = minutes - scaled.reduce((s, b) => s + b.durationMin, 0);
  if (drift !== 0 && scaled.length) {
    const i = scaled.reduce(
      (best, b, j) => (b.durationMin > scaled[best]!.durationMin ? j : best),
      0,
    );
    scaled[i] = { ...scaled[i]!, durationMin: Math.max(1, scaled[i]!.durationMin + drift) };
  }
  return scaled;
}

/** The message "Send to assistant coaches" posts (row 26): a subject and a plain-text body. */
export interface PlanShareMessage {
  subject: string;
  body: string;
}

/** Longest body a plan message carries (Messages takes 4000 characters). */
export const PLAN_SHARE_BODY_MAX = 3800;
export const PLAN_SHARE_NOTE_MAX = 500;

/**
 * The session plan as a message to the team's other coaches: the title (and the session it is for),
 * the objectives, each block with its minutes and the groups it is for, each group with its coach
 * and how many players it has, the sender's note and where to open it. Never a player's name: a
 * group is counted, not listed. Over `PLAN_SHARE_BODY_MAX` the block list is cut, and says so.
 */
export function planShareMessage(
  plan: { title: string } & Pick<PlanContent, "objectives" | "blocks" | "groups">,
  opts: {
    /** "Tue 25 Nov, 17:00" — already in the academy's words and time zone; null for no session. */
    session: string | null;
    note: string;
    coachName: (staffId: string) => string | null;
    /** The plan's path in the console ("/studio/plans/spl_…"). */
    link: string;
  },
): PlanShareMessage {
  const groups = plan.groups ?? [];
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const head = [
    opts.session ? `${plan.title} · ${opts.session}` : plan.title,
    plan.objectives.trim() ? `Objectives: ${plan.objectives.trim()}` : "",
  ].filter(Boolean);
  const blockLines = plan.blocks.map((b, i) => {
    const forGroups = (b.groupIds ?? []).flatMap((id) => groupName.get(id) ?? []);
    return `${i + 1}. ${PLAN_PHASE_LABEL[b.phase]} · ${b.title} · ${b.durationMin} min${
      forGroups.length ? ` (${forGroups.join(", ")})` : ""
    }`;
  });
  const groupLines = groups.map((g) => {
    const coach = g.coachStaffId ? opts.coachName(g.coachStaffId) : null;
    const players = `${g.athleteIds.length} ${g.athleteIds.length === 1 ? "player" : "players"}`;
    return `${g.name}: ${coach ? `${coach}, ` : ""}${players}`;
  });
  const note = opts.note.trim().slice(0, PLAN_SHARE_NOTE_MAX);
  const tail = [
    groupLines.length ? `Groups\n${groupLines.join("\n")}` : "",
    note ? `Note: ${note}` : "",
    `Open in Coach Studio: ${opts.link}`,
  ].filter(Boolean);
  const total = planTotals(plan).minutes;
  const build = (lines: readonly string[], cut: number) =>
    [
      head.join("\n"),
      `Plan (${total} min)\n${lines.join("\n")}${cut ? `\n… and ${cut} more` : ""}`,
      ...tail,
    ].join("\n\n");
  let shown = blockLines.length;
  let body = build(blockLines, 0);
  while (body.length > PLAN_SHARE_BODY_MAX && shown > 0) {
    shown -= 1;
    body = build(blockLines.slice(0, shown), blockLines.length - shown);
  }
  const subject = `Session plan: ${plan.title}`;
  return {
    subject: subject.length > 118 ? `${subject.slice(0, 117)}…` : subject,
    body: body.slice(0, PLAN_SHARE_BODY_MAX),
  };
}

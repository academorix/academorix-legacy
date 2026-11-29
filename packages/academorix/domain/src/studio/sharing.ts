/**
 * What a shared board shows outside the staff, and where a board sits in the week (Coach Studio
 * canvas, StudioComments and CoachStudioBoard "Session strip"). Pure functions: the studio service
 * answers with them, the console says them.
 */
import type { BoardContent } from "./schema";
import { PLAN_PHASES, type PlanBlock, type PlanPhase } from "./session-plan";

/**
 * The board as an athlete or a guardian sees it ("My role"): every staff-only note is left out,
 * with its step positions and patches, so nothing on it reaches them in any form.
 */
export function athleteBoardView(content: BoardContent): BoardContent {
  const hidden = new Set(content.notes.filter((n) => n.staffOnly).map((n) => n.id));
  if (!hidden.size) return content;
  const keep = <T>(rec: Record<string, T> | undefined): Record<string, T> | undefined =>
    rec ? Object.fromEntries(Object.entries(rec).filter(([id]) => !hidden.has(id))) : rec;
  return {
    ...content,
    notes: content.notes.filter((n) => !hidden.has(n.id)),
    frames: content.frames.map((f) => {
      const patches = keep(f.patches);
      return {
        ...f,
        positions: keep(f.positions) ?? {},
        ...(patches ? { patches } : {}),
      };
    }),
  };
}

/** What sharing leaves out, for the share popover ("2 staff-only notes"). */
export function staffOnlyNoteCount(content: Pick<BoardContent, "notes">): number {
  return content.notes.filter((n) => n.staffOnly).length;
}

/** Where a board came from: drawn in Studio, or opened from a match video moment. */
export const BOARD_ORIGINS = ["studio", "video"] as const;
export type BoardOrigin = (typeof BOARD_ORIGINS)[number];

/**
 * A board opened from a video moment stays with the team's staff: it is never shared with
 * athletes (the copy outlives the video consent it came from).
 */
export function mayShareWithAthletes(origin: BoardOrigin | null | undefined): boolean {
  return origin !== "video";
}

/** A session plan as the board context reads it. */
export interface PlanForContext {
  id: string;
  title: string;
  eventId: string | null;
  /** The attached session's start (ISO), when it is attached. */
  startsAt: string | null;
  updatedAt: string;
  blocks: readonly Pick<PlanBlock, "id" | "phase" | "title" | "durationMin" | "drillId">[];
}

export interface BoardPlanBlock {
  id: string;
  phase: PlanPhase;
  title: string;
  durationMin: number;
  /** This block's drill is the one drawn on this board. */
  onThisBoard: boolean;
}

export interface BoardPlanContext {
  planId: string;
  title: string;
  eventId: string | null;
  startsAt: string | null;
  minutes: number;
  blocks: BoardPlanBlock[];
}

/**
 * The plan a drill's board belongs to: of the plans whose blocks use `drillId`, the one with the
 * next session at or after `now`, else the latest past session, else the plan edited last. Null
 * when no plan uses the drill (a free board, or a drill no plan has yet).
 */
export function boardPlanContext(
  drillId: string | null | undefined,
  plans: readonly PlanForContext[],
  now: Date,
): BoardPlanContext | null {
  if (!drillId) return null;
  const using = plans.filter((p) => p.blocks.some((b) => b.drillId === drillId));
  if (!using.length) return null;
  const t = now.getTime();
  const at = (p: PlanForContext) => (p.startsAt ? Date.parse(p.startsAt) : NaN);
  const upcoming = using
    .filter((p) => at(p) >= t)
    .sort((a, b) => at(a) - at(b) || a.id.localeCompare(b.id));
  const past = using
    .filter((p) => at(p) < t)
    .sort((a, b) => at(b) - at(a) || a.id.localeCompare(b.id));
  const loose = using
    .filter((p) => Number.isNaN(at(p)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  const p = upcoming[0] ?? past[0] ?? loose[0]!;
  return {
    planId: p.id,
    title: p.title,
    eventId: p.eventId,
    startsAt: p.startsAt,
    minutes: p.blocks.reduce((n, b) => n + b.durationMin, 0),
    blocks: p.blocks.map((b) => ({
      id: b.id,
      phase: b.phase,
      title: b.title,
      durationMin: b.durationMin,
      onThisBoard: b.drillId === drillId,
    })),
  };
}

/** How many live plans use each drill ("In 3 session plans"), from the plans' blocks. */
export function drillPlanUsage(
  plans: readonly { blocks: readonly Pick<PlanBlock, "drillId">[] }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of plans)
    for (const id of new Set(p.blocks.map((b) => b.drillId).filter((x): x is string => !!x)))
      out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

/** How many live lineups use each formation ("Used in 6 lineups"). */
export function formationLineupUsage(
  lineups: readonly { formationId: string | null }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lineups)
    if (l.formationId) out.set(l.formationId, (out.get(l.formationId) ?? 0) + 1);
  return out;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const isPhase = (v: unknown): v is PlanPhase =>
  typeof v === "string" && (PLAN_PHASES as readonly string[]).includes(v);

/**
 * A stored plan's blocks as the board context and the usage counts read them, from the stored
 * JSON without trusting its shape: a block that is not well formed is left out.
 */
export function planBlocksIn(content: unknown): PlanForContext["blocks"] {
  const blocks = isRecord(content) ? content["blocks"] : null;
  if (!Array.isArray(blocks)) return [];
  const out: PlanForContext["blocks"][number][] = [];
  for (const b of blocks) {
    if (!isRecord(b)) continue;
    const { id, phase, title, durationMin, drillId } = b;
    if (typeof id !== "string" || !isPhase(phase) || typeof title !== "string") continue;
    if (typeof durationMin !== "number" || !Number.isFinite(durationMin)) continue;
    out.push({
      id,
      phase,
      title,
      durationMin,
      drillId: typeof drillId === "string" ? drillId : null,
    });
  }
  return out;
}

/** A stored lineup's formation id (built-in or academy), from the stored JSON; null when none. */
export function lineupFormationIn(content: unknown): string | null {
  const id = isRecord(content) ? content["formationId"] : null;
  return typeof id === "string" && id ? id : null;
}

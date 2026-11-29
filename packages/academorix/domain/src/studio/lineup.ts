/**
 * Match-day lineup: starters in formation slots, a bench, set-piece takers. Pure rules
 * only — the fixture adapter / service enforce them on save.
 */
import type { Id } from "../core/ids";
import { formation, type Formation } from "./formations";

export interface LineupSlot {
  slotId: string;
  role: string;
  athleteId: Id<"athlete"> | null;
}

export interface SetPieceAssignment {
  /** A key from `SportConfig.studio.setPieces` ("corner", "free_kick", …). */
  kind: string;
  takerId: Id<"athlete"> | null;
  /** A board that diagrams the routine. */
  boardId: Id<"board"> | null;
  note: string | null;
}

export interface LineupContent {
  formationId: string | null;
  /** The academy formation's version this lineup was picked against (null for built-ins). */
  formationVersion?: number | null;
  slots: readonly LineupSlot[];
  bench: readonly Id<"athlete">[];
  captainId: Id<"athlete"> | null;
  setPieces: readonly SetPieceAssignment[];
  notes: string | null;
}

/** Why a squad member can't (or shouldn't) be picked. */
export type Availability = "available" | "doubtful" | "unavailable";

export interface LineupCandidate {
  athleteId: Id<"athlete">;
  availability: Availability;
  /** False when eligibility checks fail (age, documents) — they can't play in a match. */
  eligible: boolean;
}

export interface LineupIssue {
  level: "error" | "warning";
  message: string;
  athleteId?: Id<"athlete">;
}

/** Empty slots for a formation. */
export function slotsFor(fm: Formation | null): LineupSlot[] {
  return fm ? fm.slots.map((s) => ({ slotId: s.id, role: s.role, athleteId: null })) : [];
}

/**
 * Switches formation keeping players: same slot id first, then same role, then the
 * remaining starters in order; anyone left over goes to the front of the bench.
 */
export function changeFormation(
  l: LineupContent,
  formationId: string,
  custom: readonly Formation[] = [],
): LineupContent {
  const fm = formation(formationId, custom);
  if (!fm) return l;
  const starters = l.slots.filter((s) => s.athleteId);
  const used = new Set<string>();
  const slots = fm.slots.map((s) => {
    const same = starters.find((x) => x.slotId === s.id && !used.has(x.athleteId!));
    if (same) {
      used.add(same.athleteId!);
      return { slotId: s.id, role: s.role, athleteId: same.athleteId };
    }
    return { slotId: s.id, role: s.role, athleteId: null as Id<"athlete"> | null };
  });
  for (const s of slots) {
    if (s.athleteId) continue;
    const byRole = starters.find((x) => x.role === s.role && !used.has(x.athleteId!));
    if (byRole) {
      used.add(byRole.athleteId!);
      s.athleteId = byRole.athleteId;
    }
  }
  for (const s of slots) {
    if (s.athleteId) continue;
    const any = starters.find((x) => !used.has(x.athleteId!));
    if (any) {
      used.add(any.athleteId!);
      s.athleteId = any.athleteId;
    }
  }
  const leftover = starters.filter((x) => !used.has(x.athleteId!)).map((x) => x.athleteId!);
  return {
    ...l,
    formationId,
    formationVersion: fm.version ?? null,
    slots,
    bench: [...leftover, ...l.bench],
  };
}

/** Puts an athlete in a slot. Whoever held the slot swaps into the athlete's old place. */
export function assignSlot(
  l: LineupContent,
  slotId: string,
  athleteId: Id<"athlete">,
): LineupContent {
  const target = l.slots.find((s) => s.slotId === slotId);
  if (!target) return l;
  const displaced = target.athleteId;
  const fromSlot = l.slots.find((s) => s.athleteId === athleteId);
  const onBench = l.bench.includes(athleteId);
  const slots = l.slots.map((s) => {
    if (s.slotId === slotId) return { ...s, athleteId };
    if (fromSlot && s.slotId === fromSlot.slotId) return { ...s, athleteId: displaced };
    return s;
  });
  let bench = l.bench.filter((id) => id !== athleteId);
  if (displaced && !fromSlot && displaced !== athleteId) {
    const at = onBench ? l.bench.indexOf(athleteId) : bench.length;
    bench = [...bench.slice(0, at), displaced, ...bench.slice(at)];
  }
  return { ...l, slots, bench };
}

/** Moves an athlete to the bench (at `index`, default end), emptying their slot. */
export function moveToBench(
  l: LineupContent,
  athleteId: Id<"athlete">,
  index?: number,
): LineupContent {
  const bench = l.bench.filter((id) => id !== athleteId);
  const at = index === undefined ? bench.length : Math.max(0, Math.min(bench.length, index));
  return {
    ...l,
    slots: l.slots.map((s) => (s.athleteId === athleteId ? { ...s, athleteId: null } : s)),
    bench: [...bench.slice(0, at), athleteId, ...bench.slice(at)],
    captainId: l.captainId,
  };
}

/** Removes an athlete from the lineup entirely (slot, bench, captaincy, set pieces). */
export function removeFromLineup(l: LineupContent, athleteId: Id<"athlete">): LineupContent {
  return {
    ...l,
    slots: l.slots.map((s) => (s.athleteId === athleteId ? { ...s, athleteId: null } : s)),
    bench: l.bench.filter((id) => id !== athleteId),
    captainId: l.captainId === athleteId ? null : l.captainId,
    setPieces: l.setPieces.map((p) => (p.takerId === athleteId ? { ...p, takerId: null } : p)),
  };
}

export const startersOf = (l: LineupContent) =>
  l.slots.map((s) => s.athleteId).filter((x): x is Id<"athlete"> => x !== null);

/**
 * Checks a lineup against the squad. Errors block saving as "ready"; warnings are shown.
 * `maxBench` null = unlimited.
 */
export function checkLineup(
  l: LineupContent,
  squad: readonly LineupCandidate[],
  opts: { playersPerSide: number | null; maxBench: number | null },
): LineupIssue[] {
  const issues: LineupIssue[] = [];
  const byId = new Map(squad.map((c) => [c.athleteId, c]));
  const starters = startersOf(l);
  const everyone = [...starters, ...l.bench];
  const seen = new Set<string>();
  for (const id of everyone) {
    if (seen.has(id))
      issues.push({ level: "error", message: "A player is picked twice", athleteId: id });
    seen.add(id);
    const c = byId.get(id);
    if (!c)
      issues.push({
        level: "error",
        message: "A picked player isn't in this squad",
        athleteId: id,
      });
    else if (!c.eligible)
      issues.push({ level: "error", message: "A picked player isn't eligible", athleteId: id });
    else if (c.availability === "unavailable")
      issues.push({ level: "error", message: "A picked player is unavailable", athleteId: id });
    else if (c.availability === "doubtful")
      issues.push({ level: "warning", message: "A picked player is doubtful", athleteId: id });
  }
  if (opts.playersPerSide !== null && starters.length > opts.playersPerSide)
    issues.push({ level: "error", message: `Only ${opts.playersPerSide} can start` });
  const empty = l.slots.filter((s) => !s.athleteId).length;
  if (empty)
    issues.push({
      level: "warning",
      message: `${empty} starting slot${empty === 1 ? "" : "s"} empty`,
    });
  if (opts.maxBench !== null && l.bench.length > opts.maxBench)
    issues.push({ level: "error", message: `The bench holds at most ${opts.maxBench}` });
  if (l.captainId && !starters.includes(l.captainId) && !l.bench.includes(l.captainId))
    issues.push({ level: "error", message: "The captain isn't in the lineup" });
  for (const p of l.setPieces)
    if (p.takerId && !everyone.includes(p.takerId))
      issues.push({
        level: "warning",
        message: "A set-piece taker isn't in the lineup",
        athleteId: p.takerId,
      });
  return issues;
}

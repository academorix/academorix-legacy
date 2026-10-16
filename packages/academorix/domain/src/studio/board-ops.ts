/**
 * Studio entities and the board operations screens share: applying a formation, placing
 * a squad member, a lineup drawn as a board, and the athlete's "My role" slice.
 */
import type { Id, Iso } from "../ids";
import type { SportKey } from "../sports";
import {
  asFormation,
  boardFormationOf,
  formation,
  formationsFor,
  normaliseOnSurface,
  placeFormation,
  type Formation,
} from "./formations";
import type { LineupContent } from "./lineup";
import {
  emptyBoardContent,
  nextElementId,
  type BoardArrow,
  type BoardContent,
  type BoardFormation,
  type BoardToken,
} from "./schema";
import { surface as surfaceOf, type SurfaceId } from "./surfaces";

export interface StudioBoard {
  id: Id<"board">;
  title: string;
  sportKey: SportKey;
  teamId: Id<"team"> | null;
  ownerUserId: Id<"user">;
  content: BoardContent;
  /** Athletes with a token (or a note) on it see it read-only in "My role". */
  sharedWithAthletes: boolean;
  /** Set when the board is a drill's diagram. */
  drillId: Id<"drill"> | null;
  version: number;
  updatedAt: Iso;
  archivedAt: Iso | null;
}

export interface Lineup extends LineupContent {
  id: Id<"lineup">;
  title: string;
  sportKey: SportKey;
  teamId: Id<"team">;
  /** The match this lineup is for. */
  eventId: Id<"event"> | null;
  surfaceId: SurfaceId | null;
  ownerUserId: Id<"user">;
  sharedWithAthletes: boolean;
  version: number;
  updatedAt: Iso;
  archivedAt: Iso | null;
}

export interface SquadRef {
  athleteId: Id<"athlete">;
  label: string;
  number: number | null;
}

/**
 * Lays a formation onto a board. Existing tokens of that side filling a slot are
 * re-used (same slot id, then same role) so real players stay on; extra tokens without a
 * slot are left where they are. For the home side the board's formation object becomes this
 * formation; the away side only places opponents.
 */
export function applyFormation(
  b: BoardContent,
  fm: Formation | string,
  side: "home" | "away" = "home",
): BoardContent {
  const f = typeof fm === "string" ? formation(fm) : fm;
  if (!f) return b;
  return layFormation(b, boardFormationOf(f), side);
}

/** `applyFormation` for a formation object (a board's own snapshot, a saved template). */
export function layFormation(
  b: BoardContent,
  bf: BoardFormation,
  side: "home" | "away" = "home",
): BoardContent {
  if (!b.surfaceId) return b;
  const kind: BoardToken["kind"] = side === "home" ? "player" : "opponent";
  const placed = placeFormation(asFormation(bf), b.surfaceId, side);
  const old = b.tokens.filter((t) => t.kind === kind && t.slotId);
  const used = new Set<string>();
  let work: BoardContent = { ...b, tokens: b.tokens.filter((t) => !(t.kind === kind && t.slotId)) };
  // Match old tokens to new slots: same slot id, then same role, then anyone left
  // (real players first) — so switching 4-4-2 → 4-3-3 keeps all eleven on.
  const match = new Map<string, BoardToken>();
  const passes: ((t: BoardToken, s: (typeof placed)[number]) => boolean)[] = [
    (t, s) => t.slotId === s.id,
    (t, s) => t.role === s.role,
    (t) => t.athleteId !== null,
    () => true,
  ];
  for (const pass of passes)
    for (const s of placed) {
      if (match.has(s.id)) continue;
      const t = old.find((o) => !used.has(o.id) && pass(o, s));
      if (t) {
        used.add(t.id);
        match.set(s.id, t);
      }
    }
  const created: BoardToken[] = [];
  for (const s of placed) {
    const keep = match.get(s.id);
    if (keep) {
      created.push({
        ...keep,
        slotId: s.id,
        role: s.role,
        x: s.x,
        y: s.y,
        label: keep.athleteId ? keep.label : side === "home" ? s.role : keep.label,
      });
    } else {
      const id = nextElementId(
        { ...work, tokens: [...work.tokens, ...created] },
        side === "home" ? "p" : "o",
      );
      created.push({
        id,
        layerId: "players",
        kind,
        athleteId: null,
        label: side === "home" ? s.role : "",
        number: null,
        role: s.role,
        slotId: s.id,
        x: s.x,
        y: s.y,
        note: null,
      });
    }
  }
  // Tokens that had a slot but found none this time keep their place, slot cleared.
  const orphans = old.filter((t) => !used.has(t.id)).map((t) => ({ ...t, slotId: null }));
  work = { ...work, tokens: [...work.tokens, ...created, ...orphans] };
  return side === "home" ? { ...work, formation: bf } : work;
}

/** Home players filling a slot of the board's formation (what "select formation" picks). */
export function formationTokenIds(b: BoardContent): string[] {
  if (!b.formation) return [];
  const slots = new Set(b.formation.slots.map((s) => s.id));
  return b.tokens.filter((t) => t.kind === "player" && t.slotId && slots.has(t.slotId)).map((t) => t.id);
}

/** Puts every slotted player back on their slot (after dragging the shape out of place). */
export function snapToFormation(b: BoardContent): BoardContent {
  return b.formation ? layFormation(b, b.formation, "home") : b;
}

/** Drops the formation object; players stay where they stand, their slots cleared. */
export function detachFormation(b: BoardContent): BoardContent {
  return {
    ...b,
    formation: null,
    tokens: b.tokens.map((t) => (t.kind === "player" && t.slotId ? { ...t, slotId: null } : t)),
  };
}

/**
 * Captures the home players as a formation (X.79 "save this shape"): the slotted players when
 * the board has a formation, else every player token (at most 15). Each keeps its role (or gets
 * a generic code) and becomes a slot at its normalised position; the board then holds the new
 * formation object, so a capture never moves anyone. Null when there is no player to capture.
 */
export function captureFormation(
  b: BoardContent,
  name: string,
  opts: { templateId?: string | null } = {},
): { content: BoardContent; formation: BoardFormation } | null {
  if (!b.surfaceId) return null;
  const s = surfaceOf(b.surfaceId);
  const slotted = new Set(formationTokenIds(b));
  const players = b.tokens
    .filter((t) => t.kind === "player" && (slotted.size === 0 || slotted.has(t.id)))
    .slice(0, 15);
  if (!players.length) return null;
  const area = b.formation?.area ?? formationsFor(s.format)[0]?.area ?? "full";
  const ids = new Set<string>();
  const slotFor = new Map<string, string>();
  const slots = players.map((t, i) => {
    let id = (t.slotId ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) || `s${i + 1}`;
    for (let n = 2; ids.has(id); n++) id = `s${i + 1}-${n}`;
    ids.add(id);
    slotFor.set(t.id, id);
    const role = (t.role ?? "").trim().slice(0, 12) || `P${i + 1}`;
    return { id, role, ...normaliseOnSurface(s.id, area, t) };
  });
  const bf: BoardFormation = {
    templateId: opts.templateId ?? null,
    name: name.trim().slice(0, 40) || "Custom",
    format: s.format,
    area,
    slots,
  };
  const content: BoardContent = {
    ...b,
    formation: bf,
    tokens: b.tokens.map((t) => {
      const slot = slotFor.get(t.id);
      if (slot) return { ...t, slotId: slot, role: slots.find((x) => x.id === slot)!.role };
      return t.kind === "player" && t.slotId ? { ...t, slotId: null } : t;
    }),
  };
  return { content, formation: bf };
}

/**
 * Moves a board to another surface. A formation of the same format is laid again so the shape
 * fits the new field; any other format can't apply there, so the formation is detached.
 */
export function retargetSurface(b: BoardContent, surfaceId: SurfaceId): BoardContent {
  const next: BoardContent = { ...b, surfaceId };
  if (!b.formation) return next;
  return surfaceOf(surfaceId).format === b.formation.format
    ? layFormation(next, b.formation, "home")
    : detachFormation(next);
}

/** A lineup drawn as a (read-only) board: starters in their slots. */
export function lineupBoard(l: Lineup, names: ReadonlyMap<string, SquadRef>): BoardContent {
  const base = emptyBoardContent("field", l.surfaceId ?? "generic-field");
  if (!l.formationId) return base;
  const withShape = applyFormation(base, l.formationId);
  return {
    ...withShape,
    tokens: withShape.tokens.map((t) => {
      const slot = l.slots.find((s) => s.slotId === t.slotId);
      const who = slot?.athleteId ? names.get(slot.athleteId) : undefined;
      return who
        ? { ...t, athleteId: who.athleteId, label: who.label, number: who.number }
        : { ...t, label: t.role ?? "" };
    }),
  };
}

export interface MyRole {
  token: BoardToken;
  /** Arrows starting or ending at the athlete's token. */
  arrows: readonly BoardArrow[];
  /** How many keyframes move this athlete. */
  movesInFrames: number;
}

/** The athlete's slice of a board, or null if they aren't on it. */
export function myRole(b: BoardContent, athleteId: string): MyRole | null {
  const token = b.tokens.find((t) => t.athleteId === athleteId);
  if (!token) return null;
  return {
    token,
    arrows: b.arrows.filter((a) => a.fromTokenId === token.id || a.toTokenId === token.id),
    movesInFrames: b.frames.filter((f) => f.positions[token.id]).length,
  };
}

/**
 * Studio entities and the board operations screens share: applying a formation, placing
 * a squad member, a lineup drawn as a board, and the athlete's "My role" slice.
 */
import type { Id, Iso } from "../core/ids";
import type { SportKey } from "../sports/sports";
import { formation, placeFormation, type Formation } from "./formations";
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
 * slot are left where they are.
 */
export function applyFormation(
  b: BoardContent,
  formationId: string,
  side: "home" | "away" = "home",
  custom: readonly Formation[] = [],
): BoardContent {
  const fm = formation(formationId, custom);
  if (!fm || !b.surfaceId) return b;
  const kind: BoardToken["kind"] = side === "home" ? "player" : "opponent";
  const placed = placeFormation(fm, b.surfaceId, side);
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
  const formations = [
    ...boardFormations(b, custom).filter((f) => f.side !== side),
    { side, formationId },
  ];
  return side === "home" ? { ...work, formationId, formations } : { ...work, formations };
}

const sideKind = (side: BoardFormation["side"]): BoardToken["kind"] =>
  side === "home" ? "player" : "opponent";

/** The token ids a placed formation groups: that side's tokens still in a slot. */
export function formationTokenIds(b: BoardContent, side: BoardFormation["side"]): string[] {
  return b.tokens.filter((t) => t.kind === sideKind(side) && t.slotId).map((t) => t.id);
}

/**
 * The formations placed on a board, as objects. Boards saved before `formations` existed
 * read their home `formationId`; a formation whose surface changed format or whose tokens
 * were all deleted or ungrouped is not listed.
 */
export function boardFormations(
  b: BoardContent,
  /** The academy's own formations (row 2.67), so a placed custom shape is listed too. */
  custom: readonly Formation[] = [],
): BoardFormation[] {
  const list: BoardFormation[] =
    b.formations ?? (b.formationId ? [{ side: "home", formationId: b.formationId }] : []);
  const format = b.surfaceId ? surfaceOf(b.surfaceId).format : null;
  return list.filter(
    (f) =>
      formation(f.formationId, custom)?.format === format &&
      formationTokenIds(b, f.side).length > 0,
  );
}

/** Ungroups a placed formation: its tokens stay where they are as free tokens. */
export function ungroupFormation(
  b: BoardContent,
  side: BoardFormation["side"],
  custom: readonly Formation[] = [],
): BoardContent {
  const kind = sideKind(side);
  return {
    ...b,
    formationId: side === "home" ? null : b.formationId,
    formations: boardFormations(b, custom).filter((f) => f.side !== side),
    tokens: b.tokens.map((t) => (t.kind === kind && t.slotId ? { ...t, slotId: null } : t)),
  };
}

/** A lineup drawn as a (read-only) board: starters in their slots. */
export function lineupBoard(
  l: Lineup,
  names: ReadonlyMap<string, SquadRef>,
  /** The lineup's pinned academy formation (`formation` on the lineup view), if any. */
  custom: readonly Formation[] = [],
): BoardContent {
  const base = emptyBoardContent("field", l.surfaceId ?? "generic-field");
  if (!l.formationId) return base;
  const withShape = applyFormation(base, l.formationId, "home", custom);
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

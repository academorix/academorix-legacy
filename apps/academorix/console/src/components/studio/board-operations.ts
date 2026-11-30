/**
 * The board editor's operation layer, as plain data (row 12.11): which named batch an edit is,
 * where a board comment's pin sits, and how a "deleted while you were editing" conflict reads.
 * No React and no runtime import, so `scripts/__tests__/studio-operations.test.mjs` runs it directly.
 *
 * Every edit is one `OperationBatch` (`@academorix/domain` document.ts): one undo step and one
 * `studio_board.batch_committed` audit event, ids and counts only. A gesture (a drag, a text
 * edit, a nudge) grows one batch until it is sealed.
 */
import type { ActivityAnchor, ActivityComment, ActivityPage } from "@academorix/api";
import type {
  BatchName,
  BoardCommand,
  BoardContent,
  BoardElement,
  Point,
} from "@academorix/domain";

/** The batch name for a bare command, when the caller names nothing more precise. */
export function batchNameFor(cmd: BoardCommand): BatchName {
  switch (cmd.type) {
    case "add":
      return "add";
    case "remove":
      return "remove";
    case "translate":
      return "move";
    case "update":
      return "edit";
    case "frame_positions":
      return "keyframe";
    case "frame_patch":
      return "step";
    case "replace":
      return "edit";
  }
}

/** Gesture keys the editor and its panels use → the batch name of that gesture. */
export function gestureName(coalesceKey: string, cmd: BoardCommand): BatchName {
  if (coalesceKey === "drag" || coalesceKey === "nudge") return "move";
  if (coalesceKey.startsWith("patch:")) return "step";
  if (coalesceKey.startsWith("swim")) return "sets";
  if (coalesceKey.startsWith("seq")) return "sequence";
  return batchNameFor(cmd);
}

/** A batch id the server accepts (`[A-Za-z0-9_-]{1,40}`), unique per edit. */
export function newBatchId(random: () => string = defaultRandom): string {
  return `b-${random()}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
}

function defaultRandom(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID
    ? c.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/** Where an element is drawn now (keyframe position for movable ones; an arrow's start). */
export function elementPoint(
  content: BoardContent,
  positions: ReadonlyMap<string, Point>,
  id: string,
): Point | null {
  const at = positions.get(id);
  if (at) return at;
  const z = content.zones.find((x) => x.id === id);
  if (z) return { x: z.x + z.w / 2, y: z.y };
  const n = content.notes.find((x) => x.id === id);
  if (n) return { x: n.x, y: n.y };
  const a = content.arrows.find((x) => x.id === id);
  if (a) return { x: a.points[0] ?? 0, y: a.points[1] ?? 0 };
  const t = content.tokens.find((x) => x.id === id) ?? content.equipment.find((x) => x.id === id);
  return t ? { x: t.x, y: t.y } : null;
}

export interface BoardPin {
  /** The comment id. */
  id: string;
  at: Point;
  /** 1-based order (oldest first). */
  n: number;
  /** The thread's letter on the pin and in the panel ("A", "B" … "Z", "AA"), from `n`. */
  letter: string;
  /** The pinned element still exists (false: the pin stays where it was dropped). */
  attached: boolean;
  /**
   * The thread was on an element that has since been removed: its pin is gone (not drawn) and the
   * thread says so (StudioComments "orphan thread"). A thread on a point is never an orphan.
   */
  orphan: boolean;
  resolved: boolean;
  author: string;
}

/**
 * The pins to draw: anchored, not deleted top-level comments (resolved ones only when asked).
 * A pin on an element follows it (its keyframe position); if the element is gone it stays at
 * the point where it was dropped.
 */
export function boardPins(
  pages: readonly Pick<ActivityPage, "pinned" | "comments">[],
  content: BoardContent,
  positions: ReadonlyMap<string, Point>,
  opts: { includeResolved?: boolean } = {},
): BoardPin[] {
  const seen = new Set<string>();
  const anchored: (ActivityComment & { anchor: ActivityAnchor })[] = [];
  for (const p of pages)
    for (const c of [...p.pinned, ...p.comments]) {
      if (seen.has(c.id) || c.deleted || c.parentId || !c.anchor) continue;
      if (c.resolvedAt && !opts.includeResolved) continue;
      seen.add(c.id);
      anchored.push(c as ActivityComment & { anchor: ActivityAnchor });
    }
  anchored.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return anchored.map((c, i) => {
    const on = c.anchor.elementId ? elementPoint(content, positions, c.anchor.elementId) : null;
    return {
      id: c.id,
      at: on ?? { x: c.anchor.x, y: c.anchor.y },
      n: i + 1,
      letter: threadLetter(i + 1),
      attached: !!on,
      orphan: !!c.anchor.elementId && !on,
      resolved: !!c.resolvedAt,
      author: c.author.name,
    };
  });
}

/** A thread's letter from its 1-based order: A … Z, then AA, AB … (spreadsheet columns). */
export function threadLetter(n: number): string {
  let k = Math.max(1, Math.floor(n));
  let out = "";
  while (k > 0) {
    const r = (k - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    k = Math.floor((k - 1) / 26);
  }
  return out;
}

/** The anchor a new comment gets: the single selected element, else the board's last pointer. */
export function anchorFor(
  content: BoardContent,
  positions: ReadonlyMap<string, Point>,
  selection: readonly string[],
  pointer: Point | null,
): ActivityAnchor | null {
  if (selection.length === 1) {
    const at = elementPoint(content, positions, selection[0]!);
    if (at) return { elementId: selection[0]!, x: round(at.x), y: round(at.y) };
  }
  return pointer ? { elementId: null, x: round(pointer.x), y: round(pointer.y) } : null;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** What a conflicting element is called in the dialog ("Adam H.", "CB", a kind word key). */
export function elementCaption(
  el: BoardElement,
  names: { player: string; arrow: string; zone: string; equipment: string; note: string },
): string {
  switch (el.el) {
    case "token":
      return el.label || el.role || names.player;
    case "arrow":
      return el.label || names.arrow;
    case "zone":
      return el.label || names.zone;
    case "equipment":
      return names.equipment;
    case "note":
      return el.text.slice(0, 24) || names.note;
  }
}

/**
 * Open comment threads on a board (the side panel's "Comments 2"): top-level, not deleted and not
 * resolved, each counted once across the thread's pages and its pinned list.
 */
export function openThreadCount(
  pages: readonly Pick<ActivityPage, "pinned" | "comments">[],
): number {
  const open = new Set<string>();
  for (const p of pages)
    for (const c of [...p.pinned, ...p.comments])
      if (!c.deleted && !c.parentId && !c.resolvedAt) open.add(c.id);
  return open.size;
}

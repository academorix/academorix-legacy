/**
 * Undo / redo for the board editor as a command model. Every edit is a command; applying
 * one returns the new board *and* its inverse, computed against the board it was applied
 * to, so undo is exact even after a multi-select drag. Consecutive commands with the same
 * `coalesceKey` (one drag gesture, one text edit) merge into a single undo step.
 */
import type {
  BoardArrow,
  BoardContent,
  BoardElement,
  BoardEquipment,
  BoardNote,
  BoardToken,
  BoardZone,
  ElementPatch,
} from "./schema";
import type { Point } from "./surfaces";

type Collection = "tokens" | "arrows" | "zones" | "equipment" | "notes";

const COLLECTION: Readonly<Record<BoardElement["el"], Collection>> = {
  token: "tokens",
  arrow: "arrows",
  zone: "zones",
  equipment: "equipment",
  note: "notes",
};

export type BoardCommand =
  | { type: "add"; elements: readonly BoardElement[] }
  | { type: "remove"; ids: readonly string[] }
  /** Move elements by a delta (arrows move all their points). */
  | { type: "translate"; ids: readonly string[]; dx: number; dy: number }
  /** Shallow-patch one element (no `id` / `el` changes). */
  | { type: "update"; id: string; patch: Readonly<Record<string, unknown>> }
  /** Set (or clear, with null) keyframe positions for elements in one frame. */
  | { type: "frame_positions"; frameId: string; positions: Readonly<Record<string, Point | null>> }
  /** Set (or clear, with null) keyframe patches for elements in one frame. */
  | { type: "frame_patch"; frameId: string; patches: Readonly<Record<string, ElementPatch | null>> }
  /** Replace the whole board (formation applied, template loaded, frames edited…). */
  | { type: "replace"; content: BoardContent };

const tagged = (el: BoardElement["el"], e: object): BoardElement => ({ el, ...e }) as BoardElement;

function strip(e: BoardElement): BoardToken | BoardArrow | BoardZone | BoardEquipment | BoardNote {
  const { el: _el, ...rest } = e;
  return rest;
}

function allTagged(b: BoardContent): BoardElement[] {
  return [
    ...b.tokens.map((x) => tagged("token", x)),
    ...b.arrows.map((x) => tagged("arrow", x)),
    ...b.zones.map((x) => tagged("zone", x)),
    ...b.equipment.map((x) => tagged("equipment", x)),
    ...b.notes.map((x) => tagged("note", x)),
  ];
}

function mapAll(
  b: BoardContent,
  fn: <T extends { id: string }>(e: T, kind: BoardElement["el"]) => T,
): BoardContent {
  return {
    ...b,
    tokens: b.tokens.map((e) => fn(e, "token")),
    arrows: b.arrows.map((e) => fn(e, "arrow")),
    zones: b.zones.map((e) => fn(e, "zone")),
    equipment: b.equipment.map((e) => fn(e, "equipment")),
    notes: b.notes.map((e) => fn(e, "note")),
  };
}

/** Applies a command; returns the next board and the command that undoes it. */
export function applyCommand(
  b: BoardContent,
  cmd: BoardCommand,
): { content: BoardContent; inverse: BoardCommand } {
  switch (cmd.type) {
    case "add": {
      const next: BoardContent = { ...b };
      for (const el of cmd.elements) {
        const key = COLLECTION[el.el];
        (next[key] as unknown[]) = [...(next[key] as unknown[]), strip(el)];
      }
      return { content: next, inverse: { type: "remove", ids: cmd.elements.map((e) => e.id) } };
    }
    case "remove": {
      const ids = new Set(cmd.ids);
      const removed = allTagged(b).filter((e) => ids.has(e.id));
      const frames = b.frames.map((f) => {
        const positions = Object.fromEntries(
          Object.entries(f.positions).filter(([id]) => !ids.has(id)),
        );
        const patches = f.patches
          ? Object.fromEntries(Object.entries(f.patches).filter(([id]) => !ids.has(id)))
          : undefined;
        return {
          ...f,
          positions,
          patches: patches && Object.keys(patches).length > 0 ? patches : undefined,
        };
      });
      const framesChanged = frames.some(
        (f, i) =>
          Object.keys(f.positions).length !== Object.keys(b.frames[i]!.positions).length ||
          !!b.frames[i]!.patches !== !!f.patches ||
          (b.frames[i]!.patches &&
            f.patches &&
            Object.keys(b.frames[i]!.patches!).length !== Object.keys(f.patches).length),
      );
      const content: BoardContent = {
        ...b,
        tokens: b.tokens.filter((e) => !ids.has(e.id)),
        arrows: b.arrows
          .filter((e) => !ids.has(e.id))
          .map((a) => ({
            ...a,
            fromTokenId: a.fromTokenId && ids.has(a.fromTokenId) ? null : a.fromTokenId,
            toTokenId: a.toTokenId && ids.has(a.toTokenId) ? null : a.toTokenId,
          })),
        zones: b.zones.filter((e) => !ids.has(e.id)),
        equipment: b.equipment.filter((e) => !ids.has(e.id)),
        notes: b.notes.filter((e) => !ids.has(e.id)),
        frames,
      };
      // Removing detaches arrows and keyframes too, so the exact inverse is the old board.
      const detaches =
        framesChanged ||
        b.arrows.some(
          (a) => (a.fromTokenId && ids.has(a.fromTokenId)) || (a.toTokenId && ids.has(a.toTokenId)),
        );
      return {
        content,
        inverse: detaches ? { type: "replace", content: b } : { type: "add", elements: removed },
      };
    }
    case "translate": {
      const ids = new Set(cmd.ids);
      const content = mapAll(b, (e, kind) => {
        if (!ids.has(e.id)) return e;
        if (kind === "arrow") {
          const a = e as unknown as BoardArrow;
          return { ...e, points: a.points.map((v, i) => v + (i % 2 === 0 ? cmd.dx : cmd.dy)) };
        }
        const p = e as unknown as Point;
        return { ...e, x: p.x + cmd.dx, y: p.y + cmd.dy };
      });
      return { content, inverse: { type: "translate", ids: cmd.ids, dx: -cmd.dx, dy: -cmd.dy } };
    }
    case "update": {
      let prev: Record<string, unknown> = {};
      const content = mapAll(b, (e) => {
        if (e.id !== cmd.id) return e;
        const rec = e as unknown as Record<string, unknown>;
        prev = Object.fromEntries(Object.keys(cmd.patch).map((k) => [k, rec[k]]));
        const { id: _id, el: _el, ...patch } = cmd.patch as Record<string, unknown>;
        return { ...e, ...patch };
      });
      return { content, inverse: { type: "update", id: cmd.id, patch: prev } };
    }
    case "frame_positions": {
      const frame = b.frames.find((f) => f.id === cmd.frameId);
      if (!frame) return { content: b, inverse: { type: "replace", content: b } };
      const prev: Record<string, Point | null> = {};
      const positions = { ...frame.positions };
      for (const [id, p] of Object.entries(cmd.positions)) {
        prev[id] = frame.positions[id] ?? null;
        if (p) positions[id] = p;
        else delete positions[id];
      }
      const content = {
        ...b,
        frames: b.frames.map((f) => (f.id === cmd.frameId ? { ...f, positions } : f)),
      };
      return {
        content,
        inverse: { type: "frame_positions", frameId: cmd.frameId, positions: prev },
      };
    }
    case "frame_patch": {
      const frame = b.frames.find((f) => f.id === cmd.frameId);
      if (!frame) return { content: b, inverse: { type: "replace", content: b } };
      const prev: Record<string, ElementPatch | null> = {};
      const patches = frame.patches ? { ...frame.patches } : {};
      for (const [id, p] of Object.entries(cmd.patches)) {
        prev[id] = frame.patches?.[id] ?? null;
        if (p) patches[id] = p;
        else delete patches[id];
      }
      const content = {
        ...b,
        frames: b.frames.map((f) =>
          f.id === cmd.frameId
            ? { ...f, patches: Object.keys(patches).length > 0 ? patches : undefined }
            : f,
        ),
      };
      return {
        content,
        inverse: { type: "frame_patch", frameId: cmd.frameId, patches: prev },
      };
    }
    case "replace":
      return { content: cmd.content, inverse: { type: "replace", content: b } };
  }
}

// --- history ---------------------------------------------------------------------------

interface Step {
  /** Commands to redo, in order. */
  forward: BoardCommand[];
  /** Commands to undo, in order. */
  backward: BoardCommand[];
  coalesceKey: string | null;
}

export interface BoardHistory {
  present: BoardContent;
  past: readonly Step[];
  future: readonly Step[];
  /** Counts committed edits; the editor compares it to the saved revision for "unsaved". */
  revision: number;
}

export const HISTORY_LIMIT = 200;

export function createHistory(content: BoardContent): BoardHistory {
  return { present: content, past: [], future: [], revision: 0 };
}

export function execute(
  h: BoardHistory,
  cmd: BoardCommand,
  opts: { coalesceKey?: string } = {},
): BoardHistory {
  const { content, inverse } = applyCommand(h.present, cmd);
  const key = opts.coalesceKey ?? null;
  const last = h.past[h.past.length - 1];
  if (key && last && last.coalesceKey === key) {
    const merged: Step = {
      forward: [...last.forward, cmd],
      backward: [inverse, ...last.backward],
      coalesceKey: key,
    };
    return {
      present: content,
      past: [...h.past.slice(0, -1), merged],
      future: [],
      revision: h.revision + 1,
    };
  }
  const past = [...h.past, { forward: [cmd], backward: [inverse], coalesceKey: key }];
  return {
    present: content,
    past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past,
    future: [],
    revision: h.revision + 1,
  };
}

const run = (b: BoardContent, cmds: readonly BoardCommand[]) =>
  cmds.reduce((acc, c) => applyCommand(acc, c).content, b);

export function undo(h: BoardHistory): BoardHistory {
  const step = h.past[h.past.length - 1];
  if (!step) return h;
  return {
    present: run(h.present, step.backward),
    past: h.past.slice(0, -1),
    future: [{ ...step, coalesceKey: null }, ...h.future],
    revision: h.revision + 1,
  };
}

export function redo(h: BoardHistory): BoardHistory {
  const step = h.future[0];
  if (!step) return h;
  return {
    present: run(h.present, step.forward),
    past: [...h.past, { ...step, coalesceKey: null }],
    future: h.future.slice(1),
    revision: h.revision + 1,
  };
}

/** Ends coalescing (call on pointer-up), so the next drag is its own undo step. */
export function seal(h: BoardHistory): BoardHistory {
  const last = h.past[h.past.length - 1];
  if (!last || last.coalesceKey === null) return h;
  return { ...h, past: [...h.past.slice(0, -1), { ...last, coalesceKey: null }] };
}

export const canUndo = (h: BoardHistory) => h.past.length > 0;
export const canRedo = (h: BoardHistory) => h.future.length > 0;

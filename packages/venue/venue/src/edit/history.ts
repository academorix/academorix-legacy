import type { VenueModel } from "../model/model";

/*
 * Undo and redo for the editor: an immutable value, so a React state can hold it. `push` records a new model
 * (the same object again is not a step), `undo` and `redo` walk the steps, and the oldest steps fall away past
 * 200. Draw a drag live without pushing, and push once when it ends.
 */

export const MAX_HISTORY = 200;

export interface History {
  readonly present: VenueModel;
  readonly past: readonly VenueModel[];
  readonly future: readonly VenueModel[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  push(next: VenueModel): History;
  undo(): History;
  redo(): History;
  /** Change the present model without a step of its own (a nudge made again within a moment). */
  replace(next: VenueModel): History;
  /** Start over from another model with no steps (a reload of the draft). */
  reset(model: VenueModel): History;
}

function make(
  present: VenueModel,
  past: readonly VenueModel[],
  future: readonly VenueModel[],
): History {
  const h: History = {
    present,
    past,
    future,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    push(next) {
      if (next === present) return h;
      const trimmed = past.length >= MAX_HISTORY ? past.slice(past.length - MAX_HISTORY + 1) : past;
      return make(next, [...trimmed, present], []);
    },
    undo() {
      if (!past.length) return h;
      return make(past[past.length - 1]!, past.slice(0, -1), [present, ...future]);
    },
    redo() {
      if (!future.length) return h;
      return make(future[0]!, [...past, present], future.slice(1));
    },
    replace(next) {
      return next === present ? h : make(next, past, []);
    },
    reset(model) {
      return make(model, [], []);
    },
  };
  return h;
}

export function createHistory(model: VenueModel): History {
  return make(model, [], []);
}

import type { VenueDraft, VenueDraftGuess } from "@academorix/api";
import type { VenueModel } from "@academorix/venue";

/*
 * "Describe it" (E5), the pure half: what the Assistant's draft looks like next to the drawing, and what
 * "Use this draft" puts in the editor. No React, no I/O. Places only: nothing here holds a person.
 */

/** The text limit the server accepts (`MAX_DESCRIPTION` in services/academy/facilities/venue-draft-ai.ts). */
export const DESCRIPTION_MAX = 2000;

/**
 * The model "Use this draft" gives the editor: the draft's shapes, with what the person already set kept:
 * the venue's own name, the map pin and the compass bearing (the description holds neither). One history
 * step in the editor, so Undo brings the old drawing back.
 */
export function applyDraft(current: VenueModel, draft: VenueModel): VenueModel {
  return {
    ...draft,
    name: current.name,
    plot: {
      ...draft.plot,
      pin: current.plot.pin ?? draft.plot.pin,
      bearingDeg: current.plot.bearingDeg,
    },
  };
}

export interface DraftRow {
  id: string;
  name: string;
  kind: string;
  /** Width and depth in metres, as drawn. */
  size: [number, number];
  /** "Building · Level" for a room, null outdoors. */
  where: string | null;
  /** The sizes and places of this space the description did not state. */
  guesses: VenueDraftGuess[];
}

export interface DraftView {
  /** Guesses about the plot's size. */
  plot: VenueDraftGuess[];
  rows: DraftRow[];
  buildings: number;
  /** Every guess, plot included. */
  toCheck: number;
  failing: string[];
}

export function draftView(draft: VenueDraft): DraftView {
  const m = draft.model;
  const bySpace = new Map<string, VenueDraftGuess[]>();
  for (const g of draft.guessed) bySpace.set(g.spaceId, [...(bySpace.get(g.spaceId) ?? []), g]);
  return {
    plot: bySpace.get("plot") ?? [],
    rows: m.spaces.map((s) => {
      const b = s.buildingId ? m.buildings.find((x) => x.id === s.buildingId) : undefined;
      return {
        id: s.id,
        name: s.name,
        kind: s.kind,
        size: [s.rect[2], s.rect[3]],
        where: b ? `${b.name} · ${b.levels[s.level ?? 0]?.name ?? ""}`.replace(/ · $/, "") : null,
        guesses: bySpace.get(s.id) ?? [],
      };
    }),
    buildings: m.buildings.length,
    toCheck: draft.guessed.length,
    failing: draft.checks.filter((c) => c.level === "fail").map((c) => c.message),
  };
}

import type { VenueDraft, VenueDraftGuess } from "@academorix/api";
import type { VenueModel } from "@academorix/venue-geometry";

/*
 * "Describe it" (E5), the pure half: what the Assistant's draft looks like next to the drawing, and what
 * "Use this draft" puts in the editor. No React, no I/O. Places only: nothing here holds a person.
 */

/** The text limit the server accepts (`MAX_DESCRIPTION` in services/academorix/operations/facilities/src/modules/venue/actions/venue-draft-ai.action.ts). */
export const DESCRIPTION_MAX = 2000;

/**
 * The model "Use this draft" gives the editor: the draft's shapes, with what the person already set kept:
 * the venue's own name, the map pin and the compass bearing (the description holds neither), and the schedule
 * link (`resourceId`) of every space the draft draws again (same name and same kind, each link used once).
 * One history step in the editor, so Undo brings the old drawing back.
 */
export function applyDraft(current: VenueModel, draft: VenueModel): VenueModel {
  const key = (name: string, kind: string) => `${kind}\u0000${name.trim().toLowerCase()}`;
  const links = new Map<string, string[]>();
  for (const s of current.spaces)
    if (s.resourceId)
      links.set(key(s.name, s.kind), [...(links.get(key(s.name, s.kind)) ?? []), s.resourceId]);
  const taken = new Set(draft.spaces.map((s) => s.resourceId).filter(Boolean));
  return {
    ...draft,
    name: current.name,
    plot: {
      ...draft.plot,
      pin: current.plot.pin ?? draft.plot.pin,
      bearingDeg: current.plot.bearingDeg,
    },
    spaces: draft.spaces.map((s) => {
      if (s.resourceId) return s;
      const list = links.get(key(s.name, s.kind));
      const id = list?.find((r) => !taken.has(r));
      if (!id) return s;
      taken.add(id);
      return { ...s, resourceId: id };
    }),
  };
}

/**
 * "Use this draft" replaces the drawing: true when there is a drawing to replace (the venue already has
 * spaces), so the panel asks first. An empty venue takes the draft at once.
 */
export function draftReplacesDrawing(model: VenueModel, _draft: VenueModel): boolean {
  return model.spaces.length > 0;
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

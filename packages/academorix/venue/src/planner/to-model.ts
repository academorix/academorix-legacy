import { round } from "../geometry";
import { KINDS } from "../kinds";
import type { Building, GeoPin, Rect, Space, VenueModel } from "../model";
import {
  fitOption,
  withConceptLine,
  type FitRules,
  type PositionedOption,
  type PositionedSpace,
} from "./fit";
import { RUN_OFFS, runOffFor, type RunOffFigure } from "./rules";
import { isClubhouse } from "./timetable";
import type { PlanPlot } from "./types";

/*
 * Planner rows P16 and S7: a layout option opened in 3D. `toVenueModel` turns an option on a plot into the venue model the Plan
 * and 3D views already draw; nothing here draws.
 *
 * Where each space goes is the packing rule documented in `fit.ts`. That file does not export its placement, so `packZones`
 * below repeats the same rule step for step (a test holds the two to the same spare length, and to the same refusals). When
 * `fit.ts` exports its placement this copy goes.
 *
 * How a space becomes a model space:
 * - Its rectangle is the space's own size (the playing area), at the place the packing gave it; the run-off stays free around it
 *   and is not drawn, so a rule's size check sees the size the person typed. A turned outdoor space keeps its size and is
 *   rotated a quarter about its centre; a room in a building is drawn with its sides swapped (a room cannot be rotated yet).
 * - A football or futsal pitch is marked right to its edge (inset 0), so the lines are the pitch size that was typed.
 * - A room (an indoor kind, or the clubhouse) stands in a one-level building of its own size. A clubhouse of a kind outside the
 *   library becomes a reception.
 * - A space split into parts (`parts: 2`) becomes a group with equal parts across its longer side ("half A", "half B"), like
 *   the sample venues.
 * - A space the packing refuses is not hidden: it is drawn outside the plot, beside its long side, so the venue checks report
 *   that it crosses the plot's edge, and the notes carry the fit finding that says why.
 * - Ids come from the option key and the space's place in the list ("A-s1", "A-s1-p1", "A-b1"): the same option gives the same
 *   ids on every run.
 */

export interface ToModelOptions {
  /** The venue's name; the model is named "<name>, option <key>". */
  name?: string;
  /** The venue's pin on the map; none by default. */
  pin?: GeoPin | null;
  /** One entrance on the plot (default true). Its place is a placeholder for the person to set. */
  gate?: boolean;
  /** Rule data in place of the sample rule sets (the same seam `fitOption` has). */
  rules?: FitRules;
}

export interface ConvertedOption {
  model: VenueModel;
  /** The spaces drawn outside the plot because the packing refused them. */
  unplaced: string[];
  /** Length of the plot's long side the strips use; null when every space came with its own place. */
  alongUsed: number | null;
  /** Plain-word lines about what the conversion could not place, with the concept line last. */
  notes: string[];
}

const EPS = 1e-6;
const OUTSIDE_GAP = 2;

/** A space's body placed in the plot: axis-aligned size as placed, metres from the plot's corner. */
interface Body {
  x: number;
  y: number;
  w: number;
  d: number;
  turned: boolean;
}

interface Frame {
  along: number;
  across: number;
}

interface Item {
  s: PositionedSpace;
  /** Place in the option's own list: ids are made from it. */
  index: number;
}

interface Row {
  thick: number;
  alongUsed: number;
}
interface Strip {
  length: number;
  acrossUsed: number;
  rows: Row[];
  x: number;
}

/** The packing rule of `fit.ts` (see its header), returning each space's body and the ones it refuses. */
function packZones(
  frame: Frame,
  items: Item[],
  runOffOf: (kind: string) => number,
): { bodies: Map<number, Body>; refused: number[]; used: number } {
  const order = [...items].sort((a, b) => b.s.w * b.s.d - a.s.w * a.s.d || a.index - b.index);
  const strips: Strip[] = [];
  const bodies = new Map<number, Body>();
  const refused: number[] = [];
  let used = 0;

  for (const { s, index } of order) {
    const r = runOffOf(s.kind);
    const all = [
      { turned: false, along: s.w + 2 * r, across: s.d + 2 * r },
      { turned: true, along: s.d + 2 * r, across: s.w + 2 * r },
    ];
    const put = (strip: Strip, rowIndex: number, c: (typeof all)[number]): void => {
      const row = strip.rows[rowIndex] as Row;
      const y = strip.rows.slice(0, rowIndex).reduce((n, x) => n + x.thick, 0);
      bodies.set(index, {
        x: strip.x + row.alongUsed + r,
        y: y + r,
        w: c.along - 2 * r,
        d: c.across - 2 * r,
        turned: c.turned,
      });
      row.alongUsed += c.along;
    };

    let done = false;
    for (const strip of strips) {
      for (const c of all) {
        const at = strip.rows.findIndex(
          (row) => c.across <= row.thick + EPS && row.alongUsed + c.along <= strip.length + EPS,
        );
        if (at >= 0) {
          put(strip, at, c);
          done = true;
          break;
        }
      }
      if (done) break;
    }
    if (!done) {
      for (const strip of strips) {
        for (const c of all) {
          if (c.along <= strip.length + EPS && strip.acrossUsed + c.across <= frame.across + EPS) {
            strip.rows.push({ thick: c.across, alongUsed: 0 });
            strip.acrossUsed += c.across;
            put(strip, strip.rows.length - 1, c);
            done = true;
            break;
          }
        }
        if (done) break;
      }
    }
    if (done) continue;

    const fitsAcross = all.filter((c) => c.across <= frame.across + EPS);
    if (fitsAcross.length === 0) {
      refused.push(index);
      continue;
    }
    const best = fitsAcross.reduce((a, b) => (b.along < a.along - EPS ? b : a));
    if (used + best.along > frame.along + EPS) {
      refused.push(index);
      continue;
    }
    const strip: Strip = {
      length: best.along,
      acrossUsed: best.across,
      rows: [{ thick: best.across, alongUsed: 0 }],
      x: used,
    };
    strips.push(strip);
    used += best.along;
    put(strip, 0, best);
  }
  return { bodies, refused, used };
}

const usableSize = (s: PositionedSpace): boolean =>
  Number.isFinite(s.w) && Number.isFinite(s.d) && s.w > 0 && s.d > 0;

const hasPlace = (s: PositionedSpace): boolean =>
  typeof s.x === "number" &&
  typeof s.y === "number" &&
  Number.isFinite(s.x) &&
  Number.isFinite(s.y);

/** Letters, digits and dashes only, so an id is always valid in the model. */
const idPart = (text: string): string =>
  text.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x";

const clip = (text: string, max = 80): string =>
  text.length > max ? text.slice(0, max).trim() : text;

const fmt = (n: number): string => String(round(n, 2));

const r3 = (n: number): number => round(n, 3);

/** Floor to floor height of a room's building (metres); halls are taller than rooms. */
const HALL_HEIGHT: Record<string, number> = {
  "pool-hall": 7.2,
  handball: 7,
  gymnastics: 7,
  "multi-use": 7,
};
const ROOM_HEIGHT = 4;

const PITCH_KINDS = new Set(["football", "futsal"]);

/** The plan's up is the bearing of the long side turned a quarter back; unset is drawn north up, as the sample venues are. */
const upBearing = (plot: PlanPlot): number => {
  const b = plot.bearingDeg;
  if (typeof b !== "number" || !Number.isFinite(b)) return 0;
  return (((b - 90) % 360) + 360) % 360;
};

/**
 * Convert an option into a venue model, with the notes about anything it could not place. Spaces carrying their own `x` and `y`
 * (all of them) are put where they say; otherwise the packing rule of `fit.ts` places them.
 */
export function convertOption(
  plot: PlanPlot,
  option: PositionedOption,
  opts: ToModelOptions = {},
): ConvertedOption {
  const frame: Frame = { along: Math.max(plot.w, plot.d), across: Math.min(plot.w, plot.d) };
  const runOffs: Record<string, RunOffFigure> = opts.rules?.runOffs ?? RUN_OFFS;
  const runOffOf = (kind: string): number => runOffFor(kind, runOffs)?.m ?? 0;

  const key = idPart(option.key);
  const items: Item[] = option.spaces
    .map((s, index) => ({ s, index }))
    .filter(({ s }) => usableSize(s));

  // 1. Where does each space go?
  const explicit = items.length > 0 && items.every(({ s }) => hasPlace(s));
  let bodies = new Map<number, Body>();
  let refused: number[] = [];
  let alongUsed: number | null = null;
  if (explicit) {
    for (const { s, index } of items)
      bodies.set(index, { x: s.x as number, y: s.y as number, w: s.w, d: s.d, turned: false });
  } else {
    const packed = packZones(frame, items, runOffOf);
    bodies = packed.bodies;
    refused = packed.refused;
    alongUsed = packed.used;
  }

  // A refused space is drawn beside the plot, in order, so its failure shows in every check and in 3D.
  let overflowX = frame.along + OUTSIDE_GAP;
  let extentX = frame.along;
  let extentY = frame.across;
  const unplaced: string[] = [];
  for (const index of [...refused].sort((a, b) => a - b)) {
    const s = option.spaces[index] as PositionedSpace;
    bodies.set(index, { x: overflowX, y: 0, w: s.w, d: s.d, turned: false });
    overflowX += s.w + OUTSIDE_GAP;
    unplaced.push(s.name);
  }

  // 2. The model's spaces and buildings.
  const spaces: Space[] = [];
  const buildings: Building[] = [];

  for (const { s, index } of items) {
    const body = bodies.get(index) as Body;
    const id = `${key}-s${index + 1}`;
    const clubhouse = isClubhouse(s);
    const kind = !KINDS[s.kind] && clubhouse ? "reception" : s.kind;
    const info = KINDS[kind];
    const indoor = info?.group === "indoor";
    const name = clip(s.name.trim() || info?.label || kind);
    const turned = body.turned && Math.abs(s.w - s.d) > EPS;

    // The rectangle drawn: a turned outdoor space keeps its size and is rotated; a room has its sides swapped.
    let rect: Rect = [r3(body.x), r3(body.y), r3(body.w), r3(body.d)];
    let rotation = 0;
    if (turned && !indoor) {
      const cx = body.x + body.w / 2;
      const cy = body.y + body.d / 2;
      rect = [r3(cx - s.w / 2), r3(cy - s.d / 2), r3(s.w), r3(s.d)];
      rotation = 90;
    }

    let buildingId: string | null = null;
    if (indoor) {
      buildingId = `${key}-b${index + 1}`;
      buildings.push({
        id: buildingId,
        name,
        rect,
        roof: { type: "flat", rise: 0 },
        levels: [{ id: "G", name: "Ground", short: "G", height: HALL_HEIGHT[kind] ?? ROOM_HEIGHT }],
        cores: [],
        openings: [
          { side: "N", level: 0, a: 0.35, b: 0.6, type: "door" },
          { side: "S", level: 0, a: 0.15, b: 0.85, type: "glass", sill: 1, head: 3 },
        ],
      });
    }

    const parts = Number.isFinite(s.parts) ? Math.floor(s.parts as number) : 1;
    const split = parts >= 2;
    const space: Space = {
      id,
      resourceId: null,
      name,
      kind,
      use: `${info?.label ?? kind}, ${fmt(s.w)} x ${fmt(s.d)} m`,
      rect,
      rotation,
      buildingId,
      level: indoor ? 0 : null,
      ...(split ? { group: true } : {}),
      ...(PITCH_KINDS.has(kind) ? { spec: { inset: 0 } } : {}),
    };
    spaces.push(space);

    if (split) {
      // Equal parts across the longer side of the body as placed (axis-aligned, so a turned pitch splits the way it lies).
      const alongX = body.w >= body.d;
      const start = alongX ? body.x : body.y;
      const length = alongX ? body.w : body.d;
      const edges = Array.from({ length: parts + 1 }, (_, i) => r3(start + (length * i) / parts));
      for (let i = 0; i < parts; i++) {
        const a = edges[i] as number;
        const size = r3((edges[i + 1] as number) - a);
        const partRect: Rect = alongX
          ? [a, r3(body.y), size, r3(body.d)]
          : [r3(body.x), a, r3(body.w), size];
        spaces.push({
          id: `${id}-p${i + 1}`,
          resourceId: null,
          name: clip(parts === 2 ? `${name}, half ${"AB"[i]}` : `${name}, part ${i + 1}`),
          kind: "part",
          use: `Part of ${name}`,
          rect: partRect,
          rotation: 0,
          buildingId,
          level: indoor ? 0 : null,
          parentId: id,
        });
      }
    }
  }

  for (const sp of spaces) {
    extentX = Math.max(extentX, sp.rect[0] + sp.rect[2]);
    extentY = Math.max(extentY, sp.rect[1] + sp.rect[3]);
  }

  const venue = clip(opts.name?.trim() || "Planned venue", 60);
  const model: VenueModel = {
    schema: 1,
    name: clip(`${venue}, option ${option.key}`),
    plot: {
      size: [r3(extentX), r3(extentY)],
      outline: [
        [0, 0],
        [frame.along, 0],
        [frame.along, frame.across],
        [0, frame.across],
      ],
      pin: opts.pin ?? null,
      bearingDeg: upBearing(plot),
      wall: null,
      road: null,
      planting: null,
    },
    buildings,
    spaces,
    paths: [],
    gates:
      opts.gate === false
        ? []
        : [
            {
              id: `${key}-gate`,
              name: "Entrance",
              note: "Position is a placeholder: set it on the plot.",
              edge: 2,
              at: r3(frame.along / 2),
              width: Math.min(6, frame.along),
            },
          ],
    fixtures: [],
  };

  // 3. The notes: what the fit check refuses, in its own words (never restated here), and the concept line last.
  const refusals = fitOption(plot, option, opts.rules ?? {})
    .filter((f) => f.level === "refuse")
    .map((f) => f.message);
  const outside = unplaced.map(
    (n) =>
      `${n} did not fit, so it is drawn outside the plot to show that it crosses the plot's edge.`,
  );
  return {
    model,
    unplaced,
    alongUsed,
    notes: withConceptLine([...refusals, ...outside]),
  };
}

/** The option as a venue model the Plan and 3D views draw. Same input, same model, same ids. */
export function toVenueModel(
  plot: PlanPlot,
  option: PositionedOption,
  opts: ToModelOptions = {},
): VenueModel {
  return convertOption(plot, option, opts).model;
}

import { KINDS } from "../model/kinds";
import {
  RULE_SETS,
  RUN_OFFS,
  SET_IN_YOUR_RULE_SET,
  SUN_GUIDANCE,
  ruleFor,
  runOffFor,
  type RunOffFigure,
} from "./rules";
import { isSessionSpace } from "./timetable";
import { CONCEPT_LINE } from "./types";
import type { PlanFinding, PlanOption, PlannedSpace, PlanPlot, RuleSet } from "./types";

/*
 * Planner rows P1 and P2: fit checks and capacity per space. Pure maths on metres; no I/O, no clock.
 *
 * The packing rule (documented so a figure can be reproduced by hand):
 * 1. Work in the plot's own frame: "along" is its long side, "across" the short one.
 * 2. Every space takes a zone: its size plus the run-off its kind asks for on all four sides (the sample 3 m for football and
 *    futsal; none for a kind with no run-off figure). Each space keeps its own run-off; neighbours do not share one.
 * 3. Spaces are placed biggest first (by playing area; a tie keeps the order given). A space may be turned a quarter turn.
 * 4. The plot is cut into strips along the long side. A space joins an earlier strip when it fits without making the strip
 *    longer: first beside something already in one of its rows, then as a new row across the strip. Otherwise it opens a new
 *    strip, turned whichever way takes the least length along the plot.
 * 5. The spare length is the plot's long side minus the strips. A space that needs more than is left is refused with the length
 *    it would need in all.
 * `packOption` is that rule as code. On the sample plot (100 x 60 m) option A packs as a 60 x 40 pitch (66 m with its run-off) and a 40 x 20 pitch turned
 * (26 m): 92 m, 8 m spare. A further 40 x 20 pitch would need 26 m more, 118 m in all.
 */

/** A space with an optional place in the plot (metres from the plot's corner: x along the long side, y across). */
export interface PositionedSpace extends PlannedSpace {
  x?: number;
  y?: number;
}

export interface PositionedOption extends Omit<PlanOption, "spaces"> {
  spaces: PositionedSpace[];
}

/** Optional rule data to use in place of the sample rule sets (the loader seam in `rules.ts`). */
export interface FitRules {
  sets?: RuleSet[];
  runOffs?: Record<string, RunOffFigure>;
}

const EPS = 1e-6;

/** Up to two decimals, no trailing zeros: 17.07, 34.75, 8, 118. */
const fmt = (n: number): string => String(Math.round(n * 100) / 100);

const ORDINALS = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];
const ordinal = (n: number): string => ORDINALS[n - 1] ?? `${n}th`;

const labelOf = (kind: string, name: string): string => {
  if (kind === "football" || kind === "futsal") return "pitch";
  const info = KINDS[kind];
  return info ? info.label.toLowerCase() : name;
};

/** A zone placed in the plot: the space's size plus its run-off, with its top-left corner. */
export interface PackedZone {
  index: number;
  x: number;
  y: number;
  along: number;
  across: number;
  runOff: number;
  turned: boolean;
}

/** A space the packing refuses, with the words that say why (the deciding length, no source). */
export interface PackRefusal {
  index: number;
  message: string;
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

/**
 * What the packing rule makes of an option: `index` on a zone or a refusal is the space's place in the list given to
 * `packOption`. `usedLength` is the strips' length along the plot; `spare` the plot's long side less that (never negative:
 * a space that would not fit is refused instead).
 */
export interface PackedOption {
  placed: PackedZone[];
  refused: PackRefusal[];
  usedLength: number;
  spare: number;
}

/** The plot in its own frame: "along" is its long side, "across" the short one. */
export interface PlotFrame {
  along: number;
  across: number;
}

export const plotFrame = (plot: PlanPlot): PlotFrame => ({
  along: Math.max(plot.w, plot.d),
  across: Math.min(plot.w, plot.d),
});

const runOffOf = (kind: string, runOffs: Record<string, RunOffFigure>): number =>
  runOffFor(kind, runOffs)?.m ?? 0;

/**
 * The packing rule above, the one place it lives: `fitOption` checks with it, `toVenueModel` draws with it and the planning
 * pack's plan page lists it. Spaces are taken as given (a caller drops a space with no usable size first). `forceTurn` fixes the
 * orientation of chosen spaces (by index in the list given).
 */
export function packOption(
  frame: PlotFrame,
  spaces: PositionedSpace[],
  runOffs: Record<string, RunOffFigure>,
  forceTurn: ReadonlyMap<number, boolean> = new Map(),
): PackedOption {
  const order = spaces
    .map((s, index) => ({ s, index }))
    .sort((a, b) => b.s.w * b.s.d - a.s.w * a.s.d || a.index - b.index);

  const strips: Strip[] = [];
  const placed: PackedZone[] = [];
  const refused: PackRefusal[] = [];
  const kindCount = new Map<string, number>();
  let used = 0;

  for (const { s, index } of order) {
    const r = runOffOf(s.kind, runOffs);
    const nth = (kindCount.get(s.kind) ?? 0) + 1;
    kindCount.set(s.kind, nth);

    const all = [
      { turned: false, along: s.w + 2 * r, across: s.d + 2 * r },
      { turned: true, along: s.d + 2 * r, across: s.w + 2 * r },
    ];
    const forced = forceTurn.get(index);
    const cands = forced === undefined ? all : all.filter((c) => c.turned === forced);

    const put = (strip: Strip, rowIndex: number, c: (typeof all)[number]): void => {
      const row = strip.rows[rowIndex] as Row;
      const y = strip.rows.slice(0, rowIndex).reduce((n, x) => n + x.thick, 0);
      placed.push({
        index,
        x: strip.x + row.alongUsed,
        y,
        along: c.along,
        across: c.across,
        runOff: r,
        turned: c.turned,
      });
      row.alongUsed += c.along;
    };

    let done = false;
    // 1. Beside something already in a row of an earlier strip.
    for (const strip of strips) {
      for (const c of cands) {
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
    // 2. As a new row across an earlier strip.
    if (!done) {
      for (const strip of strips) {
        for (const c of cands) {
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

    // 3. A new strip, turned for the least length along the plot.
    const fitsAcross = cands.filter((c) => c.across <= frame.across + EPS);
    const size = `${fmt(s.w)} x ${fmt(s.d)}`;
    const what = `${ordinal(nth)} ${size} ${labelOf(s.kind, s.name)}`;
    if (fitsAcross.length === 0) {
      const narrowest = Math.min(...cands.map((c) => c.across));
      refused.push({
        index,
        message: `A ${what} needs ${fmt(narrowest)} m across; the plot is ${fmt(frame.across)} m across`,
      });
      continue;
    }
    const best = fitsAcross.reduce((a, b) => (b.along < a.along - EPS ? b : a));
    if (used + best.along > frame.along + EPS) {
      const need = used + best.along;
      refused.push({
        index,
        message: `A ${what} needs ${fmt(need)} m; the plot is ${fmt(frame.along)} m, so it is ${fmt(need - frame.along)} m short`,
      });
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

  return { placed, refused, usedLength: used, spare: frame.along - used };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  d: number;
}

const overlapArea = (a: Rect, b: Rect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const d = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
  return w > EPS && d > EPS ? w * d : 0;
};

const isPitch = (s: PlannedSpace): boolean => s.kind === "football" || s.kind === "futsal";

/** True when the bearing (degrees clockwise from north) points within 30 degrees of east or west. */
const runsEastWest = (bearing: number): boolean => {
  const b = ((bearing % 180) + 180) % 180;
  return Math.abs(b - 90) <= 30;
};

/** `x` and `y` given on every space means the person placed them; otherwise the packing rule places them. */
export const hasEveryPlace = (spaces: PositionedSpace[]): boolean =>
  spaces.length > 0 &&
  spaces.every(
    (s) =>
      typeof s.x === "number" &&
      typeof s.y === "number" &&
      Number.isFinite(s.x) &&
      Number.isFinite(s.y),
  );

/**
 * Fit checks for one option on a plot. Findings are plain words with the deciding figure and the source; nothing says approved,
 * certified or safe. Each output that shows them adds the concept line (see `withConceptLine`).
 */
export function fitOption(
  plot: PlanPlot,
  option: PositionedOption,
  rules: FitRules = {},
): PlanFinding[] {
  const sets = rules.sets ?? RULE_SETS;
  const runOffs = rules.runOffs ?? RUN_OFFS;
  const frame = plotFrame(plot);
  const out: PlanFinding[] = [];
  const optionName = `Option ${option.key}`;
  // A space with no usable size is refused and left out of every other check, so bad input never reads as "Yes".
  const spaces = option.spaces.filter((s) => {
    const usable = Number.isFinite(s.w) && Number.isFinite(s.d) && s.w > 0 && s.d > 0;
    if (!usable)
      out.push({
        level: "refuse",
        message: `${s.name}: its size is not a real length and width, so it cannot be checked.`,
        source: null,
        about: s.name,
      });
    return usable;
  });

  // 1. Every space is at least its rule size where a rule exists.
  for (const s of spaces) {
    const rule = ruleFor(s.kind, sets);
    if (!rule) {
      if (isSessionSpace(s)) {
        out.push({
          level: "ok",
          message: `${s.name}: size rule. ${SET_IN_YOUR_RULE_SET}.`,
          source: null,
          about: s.name,
        });
      }
      continue;
    }
    const long = Math.max(s.w, s.d);
    const short = Math.min(s.w, s.d);
    const ruleLong = Math.max(rule.w, rule.d);
    const ruleShort = Math.min(rule.w, rule.d);
    const hasWidth = rule.d > 0;
    const ruleText = hasWidth ? `${fmt(ruleLong)} x ${fmt(ruleShort)} m` : `${fmt(rule.w)} m long`;
    const haveText = hasWidth ? `${fmt(long)} x ${fmt(short)} m` : `${fmt(long)} m long`;
    const small = long < ruleLong - 0.005 || (hasWidth && short < ruleShort - 0.005);
    out.push(
      small
        ? {
            level: "warn",
            message: `${s.name} is ${haveText}; the ${rule.source} size is ${ruleText} (${rule.note}), read on ${rule.readOn}.`,
            source: rule.source,
            about: s.name,
          }
        : {
            level: "ok",
            message: `${s.name} is ${haveText}, at least the ${rule.source} size of ${ruleText}, read on ${rule.readOn}.`,
            source: rule.source,
            about: s.name,
          },
    );
  }

  // 2 and 3. Do the spaces fit the plot? 4 needs where each pitch ended up.
  const explicit = hasEveryPlace(spaces);
  let zones: { index: number; rect: Rect; body: Rect; runOff: number }[] = [];
  let turnedOf: (index: number) => boolean = () => false;

  if (explicit) {
    zones = spaces.map((s, index) => {
      const r = runOffOf(s.kind, runOffs);
      const body = { x: s.x as number, y: s.y as number, w: s.w, d: s.d };
      return {
        index,
        body,
        runOff: r,
        rect: { x: body.x - r, y: body.y - r, w: s.w + 2 * r, d: s.d + 2 * r },
      };
    });
    let bad = false;
    for (const z of zones) {
      const s = spaces[z.index] as PositionedSpace;
      const b = z.body;
      if (
        b.x < -EPS ||
        b.y < -EPS ||
        b.x + b.w > frame.along + EPS ||
        b.y + b.d > frame.across + EPS
      ) {
        bad = true;
        out.push({
          level: "refuse",
          message: `${s.name} sits outside the plot: it reaches ${fmt(b.x + b.w)} m along and ${fmt(b.y + b.d)} m across; the plot is ${fmt(frame.along)} x ${fmt(frame.across)} m.`,
          source: null,
          about: s.name,
        });
      }
    }
    for (let i = 0; i < zones.length; i++) {
      for (let j = i + 1; j < zones.length; j++) {
        const a = zones[i] as (typeof zones)[number];
        const b = zones[j] as (typeof zones)[number];
        if (overlapArea(a.body, b.body) > 0) {
          bad = true;
          const sa = spaces[a.index] as PositionedSpace;
          const sb = spaces[b.index] as PositionedSpace;
          out.push({
            level: "refuse",
            message: `${sa.name} and ${sb.name} overlap on the plan.`,
            source: null,
            about: `${sa.name}, ${sb.name}`,
          });
        }
      }
    }
    if (!bad) {
      out.push({
        level: "ok",
        message: "Yes, every space sits inside the plot.",
        source: null,
        about: optionName,
      });
    }
    turnedOf = () => false;
  } else {
    const packing = packOption(frame, spaces, runOffs);
    for (const r of packing.refused) {
      const s = spaces[r.index] as PositionedSpace;
      const ro = runOffFor(s.kind, runOffs);
      out.push({
        level: "refuse",
        message: ro ? `${r.message} (${ro.note} included).` : `${r.message}.`,
        source: ro ? ro.source : null,
        about: s.name,
      });
    }
    if (packing.refused.length === 0) {
      const spare = Math.max(0, packing.spare);
      out.push({
        level: "ok",
        message:
          spare > EPS
            ? `Yes, ${fmt(spare)} m spare on the long side.`
            : "Yes, with no spare on the long side.",
        source: null,
        about: optionName,
      });
    }
    zones = packing.placed.map((p) => {
      const rect = { x: p.x, y: p.y, w: p.along, d: p.across };
      return {
        index: p.index,
        rect,
        runOff: p.runOff,
        body: {
          x: p.x + p.runOff,
          y: p.y + p.runOff,
          w: p.along - 2 * p.runOff,
          d: p.across - 2 * p.runOff,
        },
      };
    });
    const turned = new Map(packing.placed.map((p) => [p.index, p.turned]));
    turnedOf = (index) => turned.get(index) ?? false;
  }

  // 4. Sun: guidance only, with the source null.
  const mainIndex = spaces.reduce(
    (best, s, i) =>
      isPitch(s) &&
      (best < 0 ||
        s.w * s.d > (spaces[best] as PositionedSpace).w * (spaces[best] as PositionedSpace).d)
        ? i
        : best,
    -1,
  );
  if (mainIndex >= 0 && Number.isFinite(plot.bearingDeg ?? NaN)) {
    const main = spaces[mainIndex] as PositionedSpace;
    const zone = zones.find((z) => z.index === mainIndex);
    const placedWide = zone ? zone.body.w >= zone.body.d : main.w >= main.d;
    const squareish = Math.abs(main.w - main.d) < EPS;
    if (zone && !squareish) {
      const bearing = (plot.bearingDeg as number) + (placedWide ? 0 : 90);
      if (runsEastWest(bearing)) {
        let turning = "";
        if (!explicit) {
          const turnedPack = packOption(
            frame,
            spaces,
            runOffs,
            new Map([[mainIndex, !turnedOf(mainIndex)]]),
          );
          turning =
            turnedPack.refused.length === 0
              ? ` Turning it fits the plot with ${fmt(Math.max(0, turnedPack.spare))} m spare.`
              : " Turning it does not fit the plot.";
        }
        out.push({
          level: "warn",
          message: `The long side of ${main.name} runs east to west on this plot, so evening sessions face a low sun in winter.${turning} ${SUN_GUIDANCE}`,
          source: null,
          about: main.name,
        });
      }
    }
  } else if (mainIndex >= 0) {
    out.push({
      level: "ok",
      message: "The plot's compass bearing is not set, so the sun check is not made.",
      source: null,
      about: optionName,
    });
  }

  // 5. A run-off must not cross another space or its run-off, nor leave the plot.
  const withRunOff = zones.filter((z) => z.runOff > 0);
  if (withRunOff.length > 0) {
    let crossed = false;
    for (const a of withRunOff) {
      const sa = spaces[a.index] as PositionedSpace;
      for (const b of zones) {
        if (b.index <= a.index && b.runOff > 0) continue;
        if (b.index === a.index) continue;
        const sb = spaces[b.index] as PositionedSpace;
        const area = overlapArea(a.rect, b.rect);
        if (area > 0) {
          crossed = true;
          const ro = runOffFor(sa.kind, runOffs);
          out.push({
            level: "warn",
            message: `The ${fmt(a.runOff)} m run-off of ${sa.name} crosses ${sb.name} (${fmt(area)} square metres).`,
            source: ro ? ro.source : null,
            about: `${sa.name}, ${sb.name}`,
          });
        }
      }
      if (
        explicit &&
        (a.rect.x < -EPS ||
          a.rect.y < -EPS ||
          a.rect.x + a.rect.w > frame.along + EPS ||
          a.rect.y + a.rect.d > frame.across + EPS)
      ) {
        crossed = true;
        const ro = runOffFor(sa.kind, runOffs);
        out.push({
          level: "warn",
          message: `The ${fmt(a.runOff)} m run-off of ${sa.name} reaches past the edge of the plot.`,
          source: ro ? ro.source : null,
          about: sa.name,
        });
      }
    }
    if (!crossed) {
      const ro = runOffFor(
        (spaces[(withRunOff[0] as (typeof zones)[number]).index] as PositionedSpace).kind,
        runOffs,
      );
      out.push({
        level: "ok",
        message: "No run-off crosses another space or the edge of the plot.",
        source: ro ? ro.source : null,
        about: optionName,
      });
    }
  }

  return out;
}

/** The concept line once, last (brief rule 1). Safe to call on lines that already carry it. */
export function withConceptLine(lines: string[]): string[] {
  return [...lines.filter((l) => l !== CONCEPT_LINE), CONCEPT_LINE];
}

export interface CapacityInput {
  /**
   * Places on one session of one unit of a space (a half of a split pitch is one unit), by kind ("padel": 4) or by kind and
   * size ("football:40x20": 12), which wins. Typed by the academy; the layout does not know it.
   */
  placesPerSession: Record<string, number>;
  /** Bookable hours a week for each space, and the share of them booked (percent), to count sessions. Both or neither. */
  hoursPerWeek?: number;
  bookedPercent?: number;
}

export interface CapacityLine {
  name: string;
  kind: string;
  /** Bookable units: its parts, or 1 for a space that is not split. */
  units: number;
  placesPerSession: number | null;
  sessionsPerWeek: number | null;
  placesPerWeek: number | null;
}

export interface Capacity {
  lines: CapacityLine[];
  units: number;
  sessionsPerWeek: number | null;
  placesPerWeek: number | null;
  /** The same figures by kind, so football sessions and padel hours stay two things. */
  byKind: Record<
    string,
    { units: number; sessionsPerWeek: number | null; placesPerWeek: number | null }
  >;
}

const sumOrNull = (values: (number | null)[]): number | null => {
  const some = values.filter((v): v is number => v !== null);
  return some.length === 0 ? null : some.reduce((a, b) => a + b, 0);
};

/**
 * What the layout can hold: units, sessions and places per week for each space where sessions run. Capacity is not demand
 * (brief rule 3); this is the capacity half only. A clubhouse, a car park or any space with no sessions has no line.
 * Sessions = units x hours x booked share, rounded down to whole sessions; places = sessions x places per session.
 */
export function capacityOf(option: PositionedOption, input: CapacityInput): Capacity {
  const counting = input.hoursPerWeek !== undefined && input.bookedPercent !== undefined;
  const lines: CapacityLine[] = option.spaces.filter(isSessionSpace).map((s) => {
    const units = Math.max(1, Math.floor(s.parts ?? 1));
    const bySize = `${s.kind}:${fmt(s.w)}x${fmt(s.d)}`;
    const per = input.placesPerSession;
    const places = Object.hasOwn(per, bySize)
      ? (per[bySize] as number)
      : Object.hasOwn(per, s.kind)
        ? (per[s.kind] as number)
        : null;
    const sessions = counting
      ? Math.floor(
          (units * (input.hoursPerWeek as number) * (input.bookedPercent as number)) / 100 + EPS,
        )
      : null;
    return {
      name: s.name,
      kind: s.kind,
      units,
      placesPerSession: places,
      sessionsPerWeek: sessions,
      placesPerWeek: sessions !== null && places !== null ? sessions * places : null,
    };
  });

  const byKind: Capacity["byKind"] = {};
  for (const l of lines) {
    const cur = byKind[l.kind] ?? { units: 0, sessionsPerWeek: null, placesPerWeek: null };
    byKind[l.kind] = {
      units: cur.units + l.units,
      sessionsPerWeek: sumOrNull([cur.sessionsPerWeek, l.sessionsPerWeek]),
      placesPerWeek: sumOrNull([cur.placesPerWeek, l.placesPerWeek]),
    };
  }
  return {
    lines,
    units: lines.reduce((n, l) => n + l.units, 0),
    sessionsPerWeek: sumOrNull(lines.map((l) => l.sessionsPerWeek)),
    placesPerWeek: sumOrNull(lines.map((l) => l.placesPerWeek)),
    byKind,
  };
}

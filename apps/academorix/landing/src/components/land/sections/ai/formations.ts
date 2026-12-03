/**
 * Where the bars go for each step of the journey. A formation gives every bar of the Field a place
 * (`./field.ts`); the interface pieces drawn over the stage (`./scenes.tsx`) read the same layout
 * constants below, so a lane's name sits on its lane and a check's post on its post.
 *
 * Coordinates are fractions of the square stage, written for left-to-right: the stage mirrors the
 * whole picture in right-to-left. Formations are pure and seeded, so a step looks the same on every
 * visit and on the server-rendered fallback.
 */
import type { AiSceneKey } from "@/src/constants/marketing/content/schema/land/ai.constant";

import { mulberry, type Formation, type PathFn, type Target, type Tone } from "./field";

/* ------------------------------------------------------------------------------- the layout */

export const L = {
  engine: {
    /** Sessions, attendance, assessments, balances and invoices, what was typed. */
    lanes: [0.22, 0.31, 0.4, 0.49, 0.58],
    /** Safeguarding, medical: never read. */
    locked: [0.73, 0.81],
    laneX: [0.07, 0.62] as const,
    intakeX: 0.7,
    window: { x0: 0.2, y0: 0.16, x1: 0.8, y1: 0.66 },
    tray: { x0: 0.84, y0: 0.24, x1: 0.96, y1: 0.6 },
    gate: { x: 0.47, y: 0.44, small: 0.33, main: 0.53 },
    checks: [0.3, 0.52, 0.74],
    checkY: 0.48,
    card: { x0: 0.12, y0: 0.2, x1: 0.88, y1: 0.8 },
  },
  assistant: {
    panel: { x0: 0.2, y0: 0.07, x1: 0.94, y1: 0.93 },
    /** The rows the stream points at: the brief, what needs you, the prepared action, the answer. */
    focus: { brief: 0.3, attention: 0.53, prepared: 0.76, blocks: 0.42 },
  },
  agents: {
    spineX: 0.12,
    rows: [0.25, 0.37, 0.49, 0.61, 0.73],
    axisY: 0.66,
    axis: [0.08, 0.92] as const,
    /** 08:00 and 19:00 on a 24-hour axis. */
    at: (hour: number) => 0.08 + (0.84 * hour) / 24,
    card: { x0: 0.42, y0: 0.12, x1: 0.94, y1: 0.44 },
  },
  vision: {
    /** The video frame, 3:2 like the photo. */
    frame: { x0: 0.04, y0: 0.06, x1: 0.96, y1: 0.06 + 0.92 / 1.505 },
    timelineY: 0.74,
    speeds: [0.26, 0.36, 0.46],
  },
  controls: {
    plans: [0.26, 0.36, 0.46, 0.56],
    planBar: [0.38, 0.92] as const,
    meterY: 0.78,
    switches: [0.2, 0.31, 0.41, 0.51, 0.61, 0.71, 0.81],
  },
  safety: {
    /** The world map: its left edge, top and width (a cell is `w / (columns - 1)` square). */
    map: { x0: 0.04, y0: 0.3, w: 0.92 },
    /** Where the names sit under the map: Milan's, and AI processing's under the US. */
    namesY: 0.69,
    never: [0.24, 0.36, 0.48, 0.6, 0.72],
    kept: [0.3, 0.44, 0.58, 0.72],
  },
} as const;

/* ----------------------------------------------------------------------------- the helpers */

/** The three bar lengths of the AI mark (9, 12, 7 on its 24 grid), as fractions of `base`. */
const MARK = [0.75, 1, 0.58];

type Opts = Partial<Pick<Target, "a" | "t" | "w">> & {
  vx?: number;
  vy?: number;
  path?: PathFn;
  jitter?: number;
};

/** `count` bars along a horizontal lane from `x0` to `x1`. */
function lane(
  r: () => number,
  count: number,
  y: number,
  x0: number,
  x1: number,
  o: Opts = {},
): Target[] {
  const out: Target[] = [];
  for (let i = 0; i < count; i++) {
    const x = x0 + ((i + 0.5 + (r() - 0.5) * 0.6) / count) * (x1 - x0);
    const w = (o.w ?? 0.032) * MARK[i % 3]!;
    const yy = y + (r() - 0.5) * (o.jitter ?? 0.012);
    out.push({
      x,
      y: o.path ? o.path(x) : yy,
      w,
      a: o.a ?? 0.9,
      t: o.t ?? 1,
      flow:
        o.vx || o.path
          ? { vx: o.vx, x0, x1, path: o.path ? (px) => o.path!(px) + (yy - y) : undefined }
          : undefined,
    });
  }
  return out;
}

/** Evenly spaced, still bars: a "closed" row. */
function hatch(count: number, y: number, x0: number, x1: number, o: Opts = {}): Target[] {
  return Array.from({ length: count }, (_, i) => ({
    x: x0 + ((i + 0.5) / count) * (x1 - x0),
    y,
    w: o.w ?? 0.02,
    a: o.a ?? 0.5,
    t: o.t ?? 3,
  }));
}

/** A column of short bars from `y0` to `y1` (a spine, a stack); `vy` makes it flow. */
function column(
  r: () => number,
  count: number,
  x: number,
  y0: number,
  y1: number,
  o: Opts = {},
): Target[] {
  return Array.from({ length: count }, (_, i) => ({
    x: x + (r() - 0.5) * (o.jitter ?? 0),
    y: y0 + ((i + 0.5) / count) * (y1 - y0),
    w: (o.w ?? 0.03) * MARK[i % 3]!,
    a: o.a ?? 1,
    t: o.t ?? 0,
    flow: o.vy ? { vy: o.vy, y0, y1 } : undefined,
  }));
}

/** Bars along the edge of a box: the long edges as rows, the short edges as stacks. */
function frame(
  r: () => number,
  count: number,
  b: { x0: number; y0: number; x1: number; y1: number },
  o: Opts = {},
): Target[] {
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const perim = 2 * (w + h);
  const nTop = Math.round((count * w) / perim);
  const nSide = Math.max(2, Math.round((count - 2 * nTop) / 2));
  return [
    ...hatch(nTop, b.y0, b.x0, b.x1, { w: 0.026, a: o.a ?? 0.9, t: o.t ?? 0 }),
    ...hatch(nTop, b.y1, b.x0, b.x1, { w: 0.026, a: o.a ?? 0.9, t: o.t ?? 0 }),
    ...column(r, nSide, b.x0, b.y0, b.y1, { w: 0.014, a: o.a ?? 0.9, t: o.t ?? 0 }),
    ...column(r, nSide, b.x1, b.y0, b.y1, { w: 0.014, a: o.a ?? 0.9, t: o.t ?? 0 }),
  ];
}

/** Rows of bars like lines of text; `last` shortens the final row. */
function lines(
  r: () => number,
  count: number,
  x0: number,
  y0: number,
  x1: number,
  rows: number,
  gap: number,
  o: Opts = {},
): Target[] {
  const out: Target[] = [];
  const per = Math.max(1, Math.floor(count / rows));
  for (let row = 0; row < rows; row++) {
    const end = row === rows - 1 ? x0 + (x1 - x0) * 0.55 : x1 - r() * 0.08;
    out.push(...lane(r, per, y0 + row * gap, x0, end, { w: 0.04, jitter: 0, a: o.a, t: o.t }));
  }
  return out;
}

/** A horizontal bar made of segments, from `x0`, `length` long: one row of a chart. */
function bar(y: number, x0: number, length: number, o: Opts = {}): Target[] {
  const seg = 0.028;
  const n = Math.max(1, Math.round(length / seg));
  return Array.from({ length: n }, (_, i) => ({
    x: x0 + (i + 0.5) * (length / n),
    y,
    w: (length / n) * 0.82,
    a: o.a ?? 1,
    t: o.t ?? 0,
  }));
}

/* ------------------------------------------------------------------------------- the map */

/**
 * Land on a 2° grid from 130°W to 150°E and 62°N to 36°S (equirectangular), drawn from Natural
 * Earth's 1:110m land (public domain) with no borders: only where people's data lives and where the
 * AI is run matter here, and borders in the region are not ours to draw. Each row is run lengths in
 * base 36, sea first, then land, then sea …
 */
const WORLD = [
  "0 j 7 3 2 1 9 3 o 6 2 1t",
  "0 i 8 5 c 1 o 7 2 1s",
  "0 j 8 7 t 1 5 1 1 3 3 1n 5",
  "0 n 4 8 s 2 4 4 3 1m 7",
  "0 p 1 b o 4 4 1v 5",
  "1 11 n 1 1 3 1 1y 4",
  "2 x 1 2 p 23 3",
  "3 u 3 3 o 20 1 1 4",
  "3 x t p 2 16 7",
  "3 s 1 1 s b 1 7 5 4 2 16 3 2 3",
  "3 r v 6 4 2 2 5 2 2 2 4 2 13 4 2 4",
  "3 q w 5 3 2 2 1 1 f 2 12 5 2 4",
  "4 o x 4 7 1 3 2 1 b 2 x 3 2 5 1 5",
  "5 n y 1 2 6 c 17 2 2 2 4 5",
  "5 m z 9 c 17 5 3 7",
  "7 i 10 c 2 4 4 17 4 1 a",
  "9 g z 1u f",
  "8 9 7 1 y v 1 z f",
  "9 1 1 6 8 2 v p 1 7 3 v g",
  "c 5 15 p 1 b 4 q 1 1 e",
  "d 4 4 1 1 1 1 2 u r 1 a 5 n i",
  "d 4 3 2 5 1 1 1 r r 2 9 7 7 3 7 1 1 k",
  "e 8 8 1 q s 1 8 8 5 5 7 7 1 e",
  "g 7 y s 2 5 a 4 7 7 5 2 e",
  "k 4 x t 1 3 d 3 8 6 5 2 e",
  "m 2 5 2 q u 3 1 c 3 9 1 1 3 l",
  "n 1 3 8 n x c 3 8 1 3 1 m",
  "o c n w e 1 9 1 b 2 c",
  "q d l u p 2 6 2 g",
  "r d t k p 1 1 2 4 3 g",
  "q e u i r 3 2 5 g",
  "p g t h s 2 3 7 2 1 b",
  "p j q g u 2 2 4 1 2 4 2 1 2 5",
  "p l p e w 2 6 2 5 6 3",
  "p n n e x 1 f 5 2",
  "q m o d y 4 1 1 1 1 1 1 5 6 1",
  "q m o e 15 1 b 1 1",
  "r k p e 19 3 2 1 4",
  "r j p f 3 2 13 4 2 2 3",
  "s i p f 2 3 10 7 2 2 3",
  "u g p d 3 3 10 d 2",
  "u g q b 4 3 z f 1",
  "u f r b 4 3 x i",
  "u d t b 4 2 x j",
  "u b w 9 14 j",
  "u b w 9 15 i",
  "t c x 7 16 i",
  "t b y 6 17 i",
  "t a 10 4 18 4 6 8",
  "t 8 2q 6",
];
const GEO = { lon0: -130, lat0: 62, step: 2, cols: 141 };

/** A place on the map, in stage fractions (left to right, as on any map). */
function geo(lon: number, lat: number) {
  const M = L.safety.map;
  const cell = M.w / (GEO.cols - 1);
  return {
    x: M.x0 + ((lon - GEO.lon0) / GEO.step) * cell,
    y: M.y0 + ((GEO.lat0 - lat) / GEO.step) * cell,
  };
}

/** Every land cell's centre, in stage fractions (drawn by the stage as a faint dot map). */
export function landDots(): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  WORLD.forEach((row, ry) => {
    let cx = 0;
    row.split(" ").forEach((run, i) => {
      const len = parseInt(run, 36);
      if (i % 2)
        for (let k = 0; k < len; k++)
          out.push(geo(GEO.lon0 + (cx + k) * GEO.step, GEO.lat0 - ry * GEO.step));
      cx += len;
    });
  });
  return out;
}

/**
 * The places the safety step names: data hosted on Amazon Web Services in Milan, Italy, for now
 * (legal v1.0.5 DPA §8, the owner-signed interim EU hosting of 3 Dec 2026, ACA-3137); AI processing
 * in the EU or the US. Pinned by scripts/__tests__/stored-point-milan.test.mjs.
 */
export const PLACES = {
  home: geo(9.19, 45.46),
  eu: geo(8.7, 50.1),
  us: geo(-77.5, 39),
};

/**
 * The arcs from Milan: how high each bows, out (requests) and back (drafts). The EU point is a short
 * hop north of Milan, so its arcs bow only a little.
 */
export const ARCS = { eu: { out: 0.02, back: 0.01 }, us: { out: 0.15, back: 0.1 } };

/** A bowed path from `a` to `b` (lifted by `lift` at its middle), as y for x. */
export function arc(
  a: { x: number; y: number },
  b: { x: number; y: number },
  lift: number,
): PathFn {
  return (x) => {
    const t = Math.min(1, Math.max(0, (x - a.x) / (b.x - a.x)));
    return a.y + (b.y - a.y) * t - lift * 4 * t * (1 - t);
  };
}

/** A faint, slowly drifting field: where spare bars wait. */
function ambient(r: () => number, count: number, o: Opts = {}): Target[] {
  return Array.from({ length: count }, (_, i) => ({
    x: r(),
    y: 0.04 + r() * 0.92,
    w: 0.022 * MARK[i % 3]!,
    a: o.a ?? 0.28,
    t: 3,
    flow: { vx: o.vx ?? 0.006, x0: 0, x1: 1 },
  }));
}

/** Scattered inside a box. */
function scatter(
  r: () => number,
  count: number,
  b: { x0: number; y0: number; x1: number; y1: number },
  o: Opts = {},
): Target[] {
  return Array.from({ length: count }, (_, i) => ({
    x: b.x0 + r() * (b.x1 - b.x0),
    y: b.y0 + r() * (b.y1 - b.y0),
    w: (o.w ?? 0.026) * MARK[i % 3]!,
    a: o.a ?? 0.6,
    t: o.t ?? 2,
  }));
}

/** Takes the first `n`, or pads with the ambient field. */
function fit(r: () => number, n: number, bars: Target[], o: Opts = {}): Formation {
  const head = bars.slice(0, n);
  return { bars: head.concat(ambient(r, Math.max(0, n - head.length), o)) };
}

const share = (n: number, f: number) => Math.max(1, Math.round(n * f));

/* ------------------------------------------------------------------------ what feeds them */

/** Brightness samples of a photo (0–1), row by row, for the frame that forms from bars. */
export interface PhotoGrid {
  cols: number;
  rows: number;
  lum: Float32Array;
}

/** Figures some formations draw to scale (from the price book, filled by the stage). */
export interface Figures {
  /** Sidekick credits a month per plan, smallest first. */
  credits: number[];
}

export interface FormationInput {
  n: number;
  photo?: PhotoGrid | null;
  figures: Figures;
  /**
   * Right to left: the stage mirrors the canvas, which suits every picture but the map, so the map
   * is drawn mirrored here and comes out the right way round.
   */
  mirror?: boolean;
}

/* ----------------------------------------------------------------------------- the scenes */

const E = L.engine;

/** A lane bending into the gate and out along one of two branches. */
const funnel =
  (from: number, branch: number): PathFn =>
  (x) => {
    if (x <= E.gate.x) {
      const k = Math.min(1, Math.max(0, (x - 0.04) / (E.gate.x - 0.04)));
      const e = k * k * (3 - 2 * k);
      return from + (E.gate.y - from) * e;
    }
    const k = Math.min(1, (x - E.gate.x) / 0.12);
    return E.gate.y + (branch - E.gate.y) * (k * k * (3 - 2 * k));
  };

type Make = (input: FormationInput, r: () => number) => Formation | Formation[];

const SCENES: Record<AiSceneKey, Make> = {
  "engine-in": ({ n }, r) => {
    const per = share(n, 0.065);
    const bars: Target[] = [];
    E.lanes.forEach((y, i) =>
      bars.push(
        ...lane(r, per, y, E.laneX[0], E.laneX[1], {
          vx: 0.045 + i * 0.004,
          t: (i === 4 ? 0 : 1) as Tone,
        }),
      ),
    );
    for (const y of E.locked) bars.push(...hatch(share(n, 0.05), y, E.laneX[0], 0.58, { a: 0.55 }));
    bars.push(...column(r, share(n, 0.05), E.intakeX, 0.19, 0.61, { w: 0.03, t: 0 }));
    return fit(r, n, bars);
  },

  "engine-asker": ({ n }, r) => {
    const w = E.window;
    const per = share(n, 0.055);
    const bars: Target[] = [];
    E.lanes.forEach((y, i) =>
      bars.push(...lane(r, per, y, w.x0 + 0.03, w.x1 - 0.03, { vx: 0.04 + i * 0.003 })),
    );
    // Other teams' records: there, but not this coach's to read.
    bars.push(
      ...scatter(r, share(n, 0.18), { x0: 0.03, y0: 0.7, x1: 0.97, y1: 0.95 }, { a: 0.3, t: 3 }),
    );
    bars.push(
      ...scatter(r, share(n, 0.08), { x0: 0.82, y0: 0.08, x1: 0.97, y1: 0.66 }, { a: 0.3, t: 3 }),
    );
    bars.push(...frame(r, share(n, 0.14), w, { a: 0.95, t: 0 }));
    return fit(r, n, bars, { a: 0.18 });
  },

  "engine-removed": ({ n }, r) => {
    const w = E.window;
    const per = share(n, 0.05);
    const bars: Target[] = [];
    E.lanes.forEach((y, i) =>
      bars.push(...lane(r, per, y, w.x0 + 0.03, w.x1 - 0.03, { vx: 0.04 + i * 0.003 })),
    );
    bars.push(...frame(r, share(n, 0.14), w, { a: 0.6, t: 2 }));
    // The tray: what was taken out, stacked and still.
    const t = E.tray;
    for (let i = 0; i < 9; i++)
      bars.push(
        ...hatch(3, t.y0 + i * ((t.y1 - t.y0) / 8), t.x0 + 0.01, t.x1 - 0.01, {
          a: 0.75,
          t: 2,
          w: 0.026,
        }),
      );
    return fit(r, n, bars, { a: 0.16 });
  },

  "engine-gate": ({ n }, r) => {
    const per = share(n, 0.07);
    const bars: Target[] = [];
    E.lanes.forEach((y, i) => {
      const branch = i === 0 ? E.gate.small : E.gate.main;
      bars.push(
        ...lane(r, per, y, 0.04, 0.96, {
          vx: 0.06,
          path: funnel(y, branch),
          jitter: 0.004,
          t: (i === 0 ? 2 : 1) as Tone,
        }),
      );
    });
    // The gate's posts.
    bars.push(...column(r, share(n, 0.04), E.gate.x - 0.02, 0.3, 0.4, { w: 0.012, t: 0 }));
    bars.push(...column(r, share(n, 0.04), E.gate.x - 0.02, 0.48, 0.58, { w: 0.012, t: 0 }));
    return fit(r, n, bars, { a: 0.16 });
  },

  "engine-checks": ({ n }, r) => {
    const bars: Target[] = [];
    bars.push(...lane(r, share(n, 0.24), E.checkY, 0.04, 0.96, { vx: 0.05, jitter: 0.03 }));
    // Held at the second post: written again once, then held back.
    bars.push(
      ...scatter(
        r,
        share(n, 0.05),
        { x0: E.checks[1]! - 0.07, y0: 0.55, x1: E.checks[1]! - 0.02, y1: 0.62 },
        { a: 0.7, t: 2 },
      ),
    );
    for (const x of E.checks)
      bars.push(...column(r, share(n, 0.035), x, 0.36, 0.6, { w: 0.01, t: 0, a: 0.9 }));
    return fit(r, n, bars, { a: 0.16 });
  },

  "engine-out": ({ n }, r) => {
    const c = E.card;
    const bars: Target[] = [];
    bars.push(...frame(r, share(n, 0.26), c, { a: 1, t: 0 }));
    bars.push(
      ...lines(r, share(n, 0.3), c.x0 + 0.06, c.y0 + 0.16, c.x1 - 0.06, 6, 0.07, { t: 1, a: 0.9 }),
    );
    return fit(r, n, bars, { a: 0.16 });
  },

  "assistant-brief": (input, r) => assistant(input, r, L.assistant.focus.brief),
  "assistant-attention": (input, r) => assistant(input, r, L.assistant.focus.attention),
  "assistant-prepared": (input, r) => assistant(input, r, L.assistant.focus.prepared),
  "assistant-blocks": (input, r) => assistant(input, r, L.assistant.focus.blocks),

  "agents-steps": ({ n }, r) => {
    const A = L.agents;
    const bars: Target[] = [];
    // The spine runs down to the step in progress.
    bars.push(...column(r, share(n, 0.16), A.spineX, 0.18, A.rows[3]!, { vy: 0.05, w: 0.026 }));
    A.rows
      .slice(0, 4)
      .forEach((y) => bars.push(...lane(r, 3, y, A.spineX + 0.02, A.spineX + 0.07, { t: 1 })));
    bars.push(...hatch(3, A.rows[4]!, A.spineX + 0.02, A.spineX + 0.07, { a: 0.4 }));
    return fit(r, n, bars, { a: 0.16 });
  },

  "agents-schedule": ({ n }, r) => {
    const A = L.agents;
    const bars: Target[] = [];
    bars.push(...hatch(25, A.axisY, A.axis[0], A.axis[1], { w: 0.012, a: 0.75, t: 2 }));
    bars.push(...column(r, 9, A.at(8), A.axisY - 0.27, A.axisY - 0.03, { w: 0.04 }));
    bars.push(...column(r, 6, A.at(19), A.axisY - 0.18, A.axisY - 0.03, { w: 0.04, t: 1 }));
    // A night of quiet: the rest of the day, faint.
    bars.push(
      ...lane(r, share(n, 0.2), A.axisY + 0.08, A.axis[0], A.axis[1], { a: 0.35, t: 3, vx: 0.012 }),
    );
    return fit(r, n, bars, { a: 0.14 });
  },

  "agents-decision": ({ n }, r) => {
    const A = L.agents;
    const bars: Target[] = [];
    // A request runs up to the card and waits there.
    bars.push(...lane(r, share(n, 0.16), 0.28, 0.03, A.card.x0 - 0.06, { vx: 0.05 }));
    bars.push(...column(r, 7, A.card.x0 - 0.03, 0.22, 0.34, { w: 0.03, t: 1 }));
    // Records written as it goes.
    bars.push(...column(r, share(n, 0.08), 0.06, 0.74, 0.94, { vy: 0.03, w: 0.024, t: 2 }));
    return fit(r, n, bars, { a: 0.14 });
  },

  "vision-detect": ({ n, photo }, r) => {
    const f = L.vision.frame;
    const formed = photoBars(r, n, photo, f);
    const after: Target[] = [];
    after.push(...timeline(r, share(n, 0.3)));
    return [formed, fit(r, n, after, { a: 0.12 })];
  },

  "vision-metrics": ({ n }, r) => {
    const f = L.vision.frame;
    const bars: Target[] = [...timeline(r, share(n, 0.24))];
    // Under the photo the tracks would be hidden: the stage draws them on the frame
    // (`TRACKS`, scenes.tsx); here the bars gather along the bottom edge of the frame.
    bars.push(...lane(r, share(n, 0.12), f.y1 + 0.02, f.x0, f.x1, { t: 2, a: 0.6, jitter: 0.004 }));
    return fit(r, n, bars, { a: 0.1 });
  },

  "vision-highlights": ({ n }, r) => {
    const bars: Target[] = [...timeline(r, share(n, 0.3), [0.14, 0.38, 0.55, 0.81])];
    return fit(r, n, bars, { a: 0.1 });
  },

  "vision-suggest": ({ n }, r) => {
    const V = L.vision;
    const bars: Target[] = [];
    // Top speed in three matches: 18.9, 19.4, 19.6 km/h, drawn to scale from 15 km/h.
    [18.9, 19.4, 19.6].forEach((v, i) =>
      bars.push(...bar(V.speeds[i]!, 0.08, ((v - 15) / 5) * 0.8, { t: (i === 2 ? 0 : 1) as Tone })),
    );
    return fit(r, n, bars, { a: 0.14 });
  },

  "controls-credits": ({ n, figures }, r) => {
    const C = L.controls;
    const bars: Target[] = [];
    const max = Math.max(...figures.credits, 1);
    const span = C.planBar[1] - C.planBar[0];
    figures.credits.slice(0, 4).forEach((v, i) =>
      bars.push(
        ...bar(C.plans[i]!, C.planBar[0], Math.max(0.02, (v / max) * span), {
          t: (i === 1 ? 0 : 1) as Tone,
          a: i === 1 ? 1 : 0.8,
        }),
      ),
    );
    // This month on Pro: 612 of the allowance used, in the meter.
    bars.push(...bar(C.meterY, 0.08, 0.84 * 0.612, { t: 0 }));
    bars.push(...bar(C.meterY, 0.08 + 0.84 * 0.612, 0.84 * 0.388, { t: 3, a: 0.7 }));
    return fit(r, n, bars, { a: 0.12 });
  },

  "controls-switches": ({ n }, r) => {
    const C = L.controls;
    const bars: Target[] = [];
    C.switches.forEach((y, i) => {
      const off = i === 4; // one part switched off, to show the switches are separate
      bars.push(
        ...lane(r, 6, y, 0.03, 0.16, {
          vx: off ? 0 : 0.03,
          a: off ? 0.3 : i === 0 ? 1 : 0.85,
          t: (off ? 3 : i === 0 ? 0 : 1) as Tone,
          jitter: 0,
        }),
      );
    });
    return fit(r, n, bars, { a: 0.12 });
  },

  "controls-people": ({ n }, r) => {
    const bars: Target[] = [];
    [0.44, 0.54, 0.64, 0.74, 0.84].forEach((y, i) =>
      bars.push(
        ...hatch(2, y, 0.06, 0.1, { a: i === 0 ? 1 : 0.6, t: (i === 0 ? 0 : 2) as Tone, w: 0.018 }),
      ),
    );
    bars.push(...column(r, share(n, 0.06), 0.04, 0.4, 0.9, { vy: 0.02, w: 0.016, t: 3, a: 0.6 }));
    return fit(r, n, bars, { a: 0.12 });
  },

  "safety-where": ({ n, mirror }, r) => {
    // Written as on any map, then flipped for the mirrored canvas (`FormationInput.mirror`). The
    // land itself is the stage's faint dot map; the bars are what matters on it.
    const mx = (x: number) => (mirror ? 1 - x : x);
    const k = n / 340;
    const { home } = PLACES;
    const ring = (c: { x: number; y: number }, count: number, rad: number, o: Partial<Target>) =>
      Array.from({ length: count }, (_, i): Target => {
        const ang = (i / count) * Math.PI * 2;
        return {
          x: c.x + Math.cos(ang) * rad,
          y: c.y + Math.sin(ang) * rad * 0.75,
          w: 0.012,
          a: 1,
          t: 0,
          ...o,
        };
      });
    // Milan, Italy, where academy data is hosted for now: lit, ringed, with a pin down to its name.
    const centre: Target = { x: home.x, y: home.y, w: 0.022, a: 1, t: 0 };
    const placed: Target[] = [
      centre,
      ...ring(home, 10, 0.02, {}),
      ...ring(home, 16, 0.038, { a: 0.55, t: 1, w: 0.01 }),
      ...column(r, 7, home.x, home.y + 0.045, L.safety.namesY - 0.03, { w: 0.012, t: 0, a: 0.9 }),
      ...ring(PLACES.eu, 6, 0.012, { t: 1, w: 0.01, a: 0.95 }),
      ...ring(PLACES.us, 6, 0.012, { t: 1, w: 0.01, a: 0.95 }),
    ].map((b): Target => ({ ...b, x: mx(b.x) }));
    // The one exception, AI processing in the EU or the US: requests out, drafts back. These
    // streams are laid out on the canvas as it faces; their path reads the map.
    const streams: Target[] = [];
    for (const [to, lift, count] of [
      [PLACES.eu, ARCS.eu, 24],
      [PLACES.us, ARCS.us, 40],
    ] as const) {
      const from = mx(home.x);
      const end = mx(to.x);
      const [x0, x1] = from < end ? [from, end] : [end, from];
      const outward = Math.sign(end - from);
      const onMap = (path: PathFn) => (x: number) => path(mx(x));
      streams.push(
        ...lane(r, Math.round(count * k), 0, x0, x1, {
          path: onMap(arc(home, to, lift.out)),
          vx: 0.06 * outward,
          jitter: 0.003,
          t: 1,
          w: 0.022,
          a: 1,
        }),
        ...lane(r, Math.round(count * 0.75 * k), 0, x0, x1, {
          path: onMap(arc(home, to, lift.back)),
          vx: -0.05 * outward,
          jitter: 0.003,
          t: 2,
          w: 0.018,
          a: 0.85,
        }),
      );
    }
    return fit(r, n, [...placed, ...streams], { a: 0.05 });
  },

  "safety-never": ({ n }, r) => {
    const bars: Target[] = [];
    for (const y of L.safety.never) bars.push(...hatch(12, y, 0.07, 0.66, { a: 0.55 }));
    return fit(r, n, bars, { a: 0.12 });
  },

  "safety-kept": ({ n }, r) => {
    const S = L.safety;
    const bars: Target[] = [];
    // Days kept, to scale: drafts 90, conversations 90, raw video 30, usage counts about 395.
    [90, 90, 30, 395].forEach((days, i) =>
      bars.push(
        ...bar(S.kept[i]!, 0.08, Math.max(0.03, (days / 395) * 0.84), {
          t: (i === 3 ? 1 : 0) as Tone,
        }),
      ),
    );
    return fit(r, n, bars, { a: 0.12 });
  },
};

/** The morning panel: a stream from the reading-start edge into the row that needs a person. */
function assistant({ n }: FormationInput, r: () => number, focusY: number): Formation {
  const P = L.assistant.panel;
  const bars: Target[] = [];
  bars.push(...lane(r, share(n, 0.14), focusY, 0.01, P.x0 - 0.015, { vx: 0.04, jitter: 0.03 }));
  bars.push(
    ...column(r, share(n, 0.06), P.x0 - 0.035, P.y0 + 0.02, P.y1 - 0.02, {
      w: 0.014,
      t: 2,
      a: 0.7,
    }),
  );
  return fit(r, n, bars, { a: 0.14 });
}

/**
 * Where three players ran, as points in the photo (0–1 of the frame): drawn on the frame as small
 * slanted marks (positions only, never a picture of a player).
 */
export const TRACKS: readonly (readonly [number, number])[][] = [
  // From the players of the frame (scenes.tsx `PLAYERS` b1, b3, b5) across the open pitch.
  [
    [0.18, 0.58],
    [0.24, 0.64],
    [0.32, 0.68],
    [0.4, 0.66],
    [0.46, 0.6],
  ],
  [
    [0.27, 0.55],
    [0.29, 0.62],
    [0.33, 0.7],
    [0.38, 0.78],
    [0.36, 0.88],
  ],
  [
    [0.44, 0.56],
    [0.5, 0.6],
    [0.53, 0.66],
    [0.5, 0.73],
    [0.44, 0.8],
  ],
];

/** The match on a line: event marks along the timeline under the frame; `clips` lights four spans. */
function timeline(r: () => number, count: number, clips?: number[]): Target[] {
  const y = L.vision.timelineY;
  const out: Target[] = [];
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const lit = clips ? clips.some((c) => u >= c && u <= c + 0.07) : r() > 0.7;
    out.push({
      x: 0.04 + u * 0.92,
      y: y + (lit ? 0 : (r() - 0.5) * 0.012),
      w: lit ? 0.028 : 0.014,
      a: lit ? 1 : 0.45,
      t: (lit ? 0 : 3) as Tone,
    });
  }
  return out;
}

/** The video frame drawn by bars: brighter parts of the photo get longer, brighter bars. */
function photoBars(
  r: () => number,
  n: number,
  photo: PhotoGrid | null | undefined,
  f: { x0: number; y0: number; x1: number; y1: number },
): Formation {
  if (!photo) return fit(r, n, scatter(r, n, f, { a: 0.7, t: 1 }));
  const bars: Target[] = [];
  const cells = photo.cols * photo.rows;
  const step = Math.max(1, Math.floor(cells / n));
  for (let c = 0; c < cells && bars.length < n; c += step) {
    const col = c % photo.cols;
    const row = Math.floor(c / photo.cols);
    const lum = photo.lum[c] ?? 0;
    bars.push({
      x: f.x0 + ((col + 0.5) / photo.cols) * (f.x1 - f.x0),
      y: f.y0 + ((row + 0.5) / photo.rows) * (f.y1 - f.y0),
      w: 0.008 + lum * 0.03,
      a: 0.35 + lum * 0.65,
      t: (lum > 0.66 ? 0 : lum > 0.4 ? 1 : lum > 0.2 ? 2 : 3) as Tone,
    });
  }
  return fit(r, n, bars);
}

/**
 * The formation(s) of a scene. Most scenes have one; a scene with two (the video frame) shows the
 * first, then settles into the second.
 */
export function formationsFor(scene: AiSceneKey, input: FormationInput): Formation[] {
  const seed = [...scene].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 17);
  const out = SCENES[scene](input, mulberry(seed));
  return Array.isArray(out) ? out : [out];
}

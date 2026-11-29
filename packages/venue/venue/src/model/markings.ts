import { flag, num, nums, specOf } from "./kinds";
import {
  BAY,
  digitOps,
  carParkLayout,
  gymLayout,
  HANDBALL,
  handballCourt,
  LANE,
  multiUseSets,
  ovalLoop,
  standLayout,
  trackLayout,
  VOLLEYBALL,
  volleyballCourt,
  type Box,
  type CourtSet,
} from "./layouts";
import type { Space, Vec2 } from "./model";

/*
 * Markings of each kind of space as plain drawing operations in metres, origin at the space's top-left
 * corner before its rotation. One description feeds the painted floor in 3D and the plan's lines, so the
 * two can never disagree. From the design lab (labs/venue-3d/src/markings.js), moved to metres.
 */

export type MarkOp =
  | { t: "line"; pts: Vec2[]; closed?: boolean; w: number; c?: string }
  | { t: "circle"; c: Vec2; r: number; w: number }
  | { t: "arc"; c: Vec2; r: number; a0: number; a1: number; w: number }
  | { t: "dot"; c: Vec2; r: number }
  | { t: "fill"; rect: [number, number, number, number]; c: string }
  | { t: "goal"; rect: [number, number, number, number] }
  | { t: "net"; pts: Vec2[] }
  | { t: "wall"; pts: Vec2[] }
  | { t: "arrow"; from: Vec2; to: Vec2 };

export interface Markings {
  ops: MarkOp[];
  /** Width and depth of the space, metres. */
  w: number;
  d: number;
  /** The outer box of the lines (the playing area), metres from the space's top-left; null = none. */
  lines: [number, number, number, number] | null;
}

const LINE = 0.12;
/** ITF singles and doubles court. */
export const TENNIS = {
  length: 23.77,
  width: 10.97,
  singlesInset: 1.37,
  service: 6.4,
  netOut: 0.914,
};

export function markingsOf(space: Pick<Space, "kind" | "spec" | "rect">): Markings {
  const w = space.rect[2];
  const d = space.rect[3];
  const cx = w / 2;
  const cy = d / 2;
  const sp = specOf(space);
  const ops: MarkOp[] = [];
  let lines: Markings["lines"] = null;
  const rect = (
    x: number,
    y: number,
    rw: number,
    rh: number,
    extra: { c?: string; w?: number } = {},
  ) =>
    ops.push({
      t: "line",
      pts: [
        [x, y],
        [x + rw, y],
        [x + rw, y + rh],
        [x, y + rh],
      ],
      closed: true,
      w: extra.w ?? LINE,
      ...(extra.c ? { c: extra.c } : {}),
    });

  switch (space.kind) {
    case "football":
    case "futsal": {
      const i = num(sp, "inset", 1.4);
      lines = [i, i, w - 2 * i, d - 2 * i];
      rect(i, i, w - 2 * i, d - 2 * i);
      ops.push({
        t: "line",
        pts: [
          [cx, i],
          [cx, d - i],
        ],
        w: LINE,
      });
      ops.push({ t: "circle", c: [cx, cy], r: num(sp, "circle", 4.5), w: LINE });
      ops.push({ t: "dot", c: [cx, cy], r: 0.22 });
      const [bd = 9, bh = 18] = nums(sp, "box");
      ops.push({
        t: "line",
        pts: [
          [i, cy - bh / 2],
          [i + bd, cy - bh / 2],
          [i + bd, cy + bh / 2],
          [i, cy + bh / 2],
        ],
        w: LINE,
      });
      ops.push({
        t: "line",
        pts: [
          [w - i, cy - bh / 2],
          [w - i - bd, cy - bh / 2],
          [w - i - bd, cy + bh / 2],
          [w - i, cy + bh / 2],
        ],
        w: LINE,
      });
      const [gd = 0.8, gw = 5] = nums(sp, "goal");
      ops.push({ t: "goal", rect: [i - gd, cy - gw / 2, gd, gw] });
      ops.push({ t: "goal", rect: [w - i, cy - gw / 2, gd, gw] });
      break;
    }
    case "padel": {
      const i = num(sp, "inset", 0);
      lines = [i, i, w - 2 * i, d - 2 * i];
      const half = (w - 2 * i) / 2;
      const svc = half * 0.695; // the service line, 6.95 m from the net on a 20 m court
      rect(i, i, w - 2 * i, d - 2 * i);
      ops.push({
        t: "line",
        pts: [
          [cx - svc, i],
          [cx - svc, d - i],
        ],
        w: LINE,
      });
      ops.push({
        t: "line",
        pts: [
          [cx + svc, i],
          [cx + svc, d - i],
        ],
        w: LINE,
      });
      ops.push({
        t: "line",
        pts: [
          [cx - svc, cy],
          [cx + svc, cy],
        ],
        w: LINE,
      });
      ops.push({
        t: "net",
        pts: [
          [cx, i],
          [cx, d - i],
        ],
      });
      break;
    }
    case "tennis": {
      const { length: L, width: W, singlesInset: s, service } = TENNIS;
      const x0 = cx - L / 2;
      const y0 = cy - W / 2;
      lines = [x0, y0, L, W];
      rect(x0, y0, L, W);
      ops.push({
        t: "line",
        pts: [
          [x0, y0 + s],
          [x0 + L, y0 + s],
        ],
        w: LINE,
      });
      ops.push({
        t: "line",
        pts: [
          [x0, y0 + W - s],
          [x0 + L, y0 + W - s],
        ],
        w: LINE,
      });
      ops.push({
        t: "line",
        pts: [
          [cx - service, y0 + s],
          [cx - service, y0 + W - s],
        ],
        w: LINE,
      });
      ops.push({
        t: "line",
        pts: [
          [cx + service, y0 + s],
          [cx + service, y0 + W - s],
        ],
        w: LINE,
      });
      ops.push({
        t: "line",
        pts: [
          [cx - service, cy],
          [cx + service, cy],
        ],
        w: LINE,
      });
      ops.push({
        t: "net",
        pts: [
          [cx, y0 - TENNIS.netOut],
          [cx, y0 + W + TENNIS.netOut],
        ],
      });
      break;
    }
    case "basketball": {
      const i = num(sp, "inset", 2);
      const cw = w - 2 * i;
      const ch = d - 2 * i;
      lines = [i, i, cw, ch];
      const [kd = 5.8, kw = 4.9] = nums(sp, "key");
      const circle = num(sp, "circle", 1.8);
      ops.push({ t: "fill", rect: [i, cy - kw / 2, kd, kw], c: "key" });
      ops.push({ t: "fill", rect: [w - i - kd, cy - kw / 2, kd, kw], c: "key" });
      rect(i, i, cw, ch);
      ops.push({
        t: "line",
        pts: [
          [cx, i],
          [cx, d - i],
        ],
        w: LINE,
      });
      ops.push({ t: "circle", c: [cx, cy], r: circle, w: LINE });
      for (const s of [1, -1]) {
        const bx = s === 1 ? i : w - i;
        ops.push({
          t: "line",
          pts: [
            [bx, cy - kw / 2],
            [bx + s * kd, cy - kw / 2],
            [bx + s * kd, cy + kw / 2],
            [bx, cy + kw / 2],
          ],
          w: LINE,
        });
        ops.push({
          t: "arc",
          c: [bx + s * kd, cy],
          r: circle,
          a0: s === 1 ? -Math.PI / 2 : Math.PI / 2,
          a1: s === 1 ? Math.PI / 2 : (3 * Math.PI) / 2,
          w: LINE,
        });
        const hx = bx + s * num(sp, "hoop", 1.575);
        const arc = num(sp, "arc", 6.75);
        const dy = ch / 2 - num(sp, "corner", 0.9);
        const dx = Math.sqrt(Math.max(0, arc * arc - dy * dy));
        ops.push({
          t: "line",
          pts: [
            [bx, cy - dy],
            [hx + s * dx, cy - dy],
          ],
          w: LINE,
        });
        ops.push({
          t: "line",
          pts: [
            [bx, cy + dy],
            [hx + s * dx, cy + dy],
          ],
          w: LINE,
        });
        const a = Math.atan2(dy, dx);
        ops.push({
          t: "arc",
          c: [hx, cy],
          r: arc,
          a0: s === 1 ? -a : Math.PI - a,
          a1: s === 1 ? a : Math.PI + a,
          w: LINE,
        });
        ops.push({ t: "dot", c: [hx, cy], r: 0.12 });
      }
      break;
    }
    case "mat-hall": {
      const [mx = 1.5, my = 1.5, mw = w - 3, mh = d - 3] = nums(sp, "mat");
      lines = [mx, my, mw, mh];
      ops.push({ t: "fill", rect: [mx, my, mw, mh], c: "mat" });
      for (let x = mx + 2; x < mx + mw - 0.1; x += 2)
        ops.push({
          t: "line",
          pts: [
            [x, my],
            [x, my + mh],
          ],
          w: 0.04,
          c: "seam",
        });
      for (let y = my + 1.8; y < my + mh - 0.1; y += 1.8)
        ops.push({
          t: "line",
          pts: [
            [mx, y],
            [mx + mw, y],
          ],
          w: 0.04,
          c: "seam",
        });
      break;
    }
    case "pool-hall": {
      const [px = 2.5, py = 2.7, pw = 25, ph = 12.5] = nums(sp, "pool");
      lines = [px, py, pw, ph];
      ops.push({ t: "fill", rect: [px, py, pw, ph], c: "water" });
      ops.push(...poolMarkings(pw, ph, num(sp, "lanes", 6)).map((o) => shift(o, px, py)));
      break;
    }
    case "pickup": {
      const bays = num(sp, "bays", 8);
      const from = num(sp, "bayFrom", 5);
      const step = num(sp, "bayStep", 5);
      for (let b = 0; b < bays; b++) {
        const x = from + b * step;
        if (x > w) break;
        ops.push({
          t: "line",
          pts: [
            [x, d * 0.13],
            [x, d * 0.62],
          ],
          w: 0.1,
          c: "bay",
        });
      }
      ops.push({ t: "arrow", from: [2.4, d * 0.8], to: [w - 3.6, d * 0.8] });
      break;
    }
    case "reception": {
      const bands = nums(sp, "bands");
      if (bands.length === 2) {
        const [y1 = 0, y2 = 0] = bands;
        ops.push({
          t: "wall",
          pts: [
            [cx, 0],
            [cx, y1],
          ],
        });
        ops.push({
          t: "wall",
          pts: [
            [0, y1],
            [w, y1],
          ],
        });
        ops.push({
          t: "wall",
          pts: [
            [0, y2],
            [w, y2],
          ],
        });
      }
      break;
    }
    case "studio": {
      if (flag(sp, "mats"))
        for (let i = 0; i < 6; i++)
          for (let j = 0; j < 2; j++)
            ops.push({
              t: "fill",
              rect: [3 + i * 1.7 - 0.33, d / 2 - 1.4 + j * 3.1 - 0.95, 0.65, 1.9],
              c: "mat",
            });
      break;
    }
    case "volleyball": {
      const [x0, y0, cw, ch] = volleyballCourt(w, d);
      lines = [x0, y0, cw, ch];
      volleyLines(ops, x0, y0, cw, ch, "");
      break;
    }
    case "handball": {
      const [x0, y0, cw, ch] = handballCourt(w, d);
      lines = [x0, y0, cw, ch];
      handballLines(ops, x0, y0, cw, ch);
      break;
    }
    case "gymnastics": {
      const g = gymLayout(w, d);
      const [fx, fy, fw, fh] = g.floor;
      lines = g.floor;
      rect(fx, fy, fw, fh);
      ops.push({
        t: "line",
        pts: [
          [fx, fy],
          [fx + fw, fy + fh],
        ],
        w: 0.05,
      });
      ops.push({
        t: "line",
        pts: [
          [fx + fw, fy],
          [fx, fy + fh],
        ],
        w: 0.05,
      });
      for (const it of g.items) rect(it.rect[0], it.rect[1], it.rect[2], it.rect[3], { w: 0.06 });
      break;
    }
    case "multi-use": {
      const sets = multiUseSets(w, d);
      for (const s of sets) setLines(ops, s);
      if (sets[0]) lines = sets[0].rect;
      break;
    }
    case "track": {
      const t = trackLayout(w, d, num(sp, "lanes", 0));
      lines = t.box;
      if (t.mode === "straight") {
        const [bx, by, bl, bw] = t.box;
        for (let k = 0; k <= t.lanes; k++)
          ops.push({
            t: "line",
            pts: [
              [bx, by + k * LANE],
              [bx + bl, by + k * LANE],
            ],
            w: 0.05,
          });
        // start and finish lines across the lanes, the numbers just after the start
        for (const x of [bx + 0.5, bx + bl - 0.5])
          ops.push({
            t: "line",
            pts: [
              [x, by],
              [x, by + bw],
            ],
            w: 0.1,
          });
        for (let k = 0; k < t.lanes; k++)
          ops.push(...digitOps(k + 1, bx + 2.2, by + (k + 0.5) * LANE, Math.min(0.7, LANE * 0.6)));
      } else {
        for (let k = 0; k <= t.lanes; k++)
          ops.push({
            t: "line",
            pts: ovalLoop(t, t.rIn + k * LANE),
            closed: true,
            w: k === 0 ? 0.08 : 0.05,
          });
        const fx = t.cx + t.straight / 2 - 2;
        ops.push({
          t: "line",
          pts: [
            [fx, t.cy + t.rIn],
            [fx, t.cy + t.rIn + t.lanes * LANE],
          ],
          w: 0.1,
        });
        for (let k = 0; k < t.lanes; k++)
          ops.push(
            ...digitOps(
              k + 1,
              fx - 1.4,
              t.cy + t.rIn + (k + 0.5) * LANE,
              Math.min(0.7, LANE * 0.6),
            ),
          );
      }
      break;
    }
    case "car-park": {
      const c = carParkLayout(w, d);
      for (const r of c.rows) {
        const back = r.open === 1 ? r.y : r.y + BAY.d;
        ops.push({
          t: "line",
          pts: [
            [c.x0, back],
            [c.x0 + c.cols * BAY.w, back],
          ],
          w: 0.1,
          c: "bay",
        });
        for (let i = 0; i <= c.cols; i++)
          ops.push({
            t: "line",
            pts: [
              [c.x0 + i * BAY.w, r.y],
              [c.x0 + i * BAY.w, r.y + BAY.d],
            ],
            w: 0.1,
            c: "bay",
          });
      }
      for (const a of c.aisles)
        ops.push({
          t: "arrow",
          from: [c.x0 + 2, a.y + a.h / 2],
          to: [c.x0 + c.cols * BAY.w - 2, a.y + a.h / 2],
        });
      break;
    }
    case "stand": {
      const st = standLayout(w, d, num(sp, "tiers", 0), num(sp, "facing", 0));
      const vertical = st.facing <= 1;
      for (let i = 1; i < st.tiers; i++) {
        const at = i * st.tread;
        ops.push({
          t: "line",
          pts: vertical
            ? [
                [0, at],
                [w, at],
              ]
            : [
                [at, 0],
                [at, d],
              ],
          w: 0.06,
        });
      }
      break;
    }
    case "canopy": {
      const posts = canopyPosts(w, d);
      for (const [px, py] of posts) ops.push({ t: "dot", c: [px, py], r: 0.18 });
      break;
    }
    case "store": {
      for (const s of shelfRuns(w, d)) rect(s[0], s[1], s[2], s[3], { w: 0.05 });
      break;
    }
    default:
      break;
  }
  return { ops, w, d, lines };
}

/** Pool lane lines with a T at each end, in metres from the basin's top-left. */
export function poolMarkings(pw: number, ph: number, lanes: number): MarkOp[] {
  const ops: MarkOp[] = [];
  const lw = ph / lanes;
  for (let i = 0; i < lanes; i++) {
    const y = lw * (i + 0.5);
    ops.push({
      t: "line",
      pts: [
        [1.2, y],
        [pw - 1.2, y],
      ],
      w: 0.22,
      c: "lane",
    });
    for (const x of [0.35, 2.0, pw - 2.0, pw - 0.35])
      ops.push({
        t: "line",
        pts: [
          [x, y - 0.6],
          [x, y + 0.6],
        ],
        w: 0.22,
        c: "lane",
      });
  }
  return ops;
}

function shift(o: MarkOp, dx: number, dy: number): MarkOp {
  const p = (v: Vec2): Vec2 => [v[0] + dx, v[1] + dy];
  switch (o.t) {
    case "line":
      return { ...o, pts: o.pts.map(p) };
    case "net":
    case "wall":
      return { ...o, pts: o.pts.map(p) };
    case "circle":
    case "arc":
    case "dot":
      return { ...o, c: p(o.c) };
    case "fill":
    case "goal":
      return { ...o, rect: [o.rect[0] + dx, o.rect[1] + dy, o.rect[2], o.rect[3]] };
    case "arrow":
      return { ...o, from: p(o.from), to: p(o.to) };
  }
}

// ---- court line sets (volleyball, handball, the sets of a multi-use hall) ------------------------------

/** FIVB court: boundary, centre line, attack lines 3 m each side of it, the net across the centre. */
function volleyLines(ops: MarkOp[], x0: number, y0: number, w: number, h: number, c: string) {
  const cx = x0 + w / 2;
  const line = (pts: Vec2[], closed = false, lw = LINE_W) =>
    ops.push({ t: "line", pts, closed, w: lw, ...(c ? { c } : {}) });
  line(
    [
      [x0, y0],
      [x0 + w, y0],
      [x0 + w, y0 + h],
      [x0, y0 + h],
    ],
    true,
  );
  line([
    [cx, y0],
    [cx, y0 + h],
  ]);
  for (const s of [-1, 1])
    line([
      [cx + s * VOLLEYBALL.attack, y0],
      [cx + s * VOLLEYBALL.attack, y0 + h],
    ]);
  ops.push({
    t: "net",
    pts: [
      [cx, y0 - VOLLEYBALL.post],
      [cx, y0 + h + VOLLEYBALL.post],
    ],
  });
}

const LINE_W = 0.05;

/** A dashed arc: the 9 m free-throw line is broken. */
function dashedArc(ops: MarkOp[], c: Vec2, r: number, a0: number, a1: number) {
  const step = 0.4 / r;
  for (let a = a0; a < a1 - 1e-6; a += step * 2)
    ops.push({ t: "arc", c, r, a0: a, a1: Math.min(a1, a + step), w: 0.05 });
}

/** IHF court: boundary, centre line, goal areas (6 m), broken free-throw lines (9 m), 7 m and 4 m marks, two goals. */
function handballLines(ops: MarkOp[], x0: number, y0: number, w: number, h: number) {
  const cy = y0 + h / 2;
  const cx = x0 + w / 2;
  const g = HANDBALL.goal / 2;
  const line = (pts: Vec2[], closed = false, lw = 0.05) =>
    ops.push({ t: "line", pts, closed, w: lw });
  line(
    [
      [x0, y0],
      [x0 + w, y0],
      [x0 + w, y0 + h],
      [x0, y0 + h],
    ],
    true,
    0.08,
  );
  line([
    [cx, y0],
    [cx, y0 + h],
  ]);
  for (const s of [1, -1]) {
    const gx = s === 1 ? x0 : x0 + w;
    const up: Vec2 = [gx, cy - g];
    const down: Vec2 = [gx, cy + g];
    const sa =
      s === 1
        ? [-Math.PI / 2, 0, 0, Math.PI / 2]
        : [Math.PI, (3 * Math.PI) / 2, Math.PI / 2, Math.PI];
    ops.push({ t: "arc", c: up, r: HANDBALL.area, a0: sa[0]!, a1: sa[1]!, w: 0.05 });
    ops.push({ t: "arc", c: down, r: HANDBALL.area, a0: sa[2]!, a1: sa[3]!, w: 0.05 });
    line([
      [gx + s * HANDBALL.area, cy - g],
      [gx + s * HANDBALL.area, cy + g],
    ]);
    dashedArc(ops, up, HANDBALL.free, sa[0]!, sa[1]!);
    dashedArc(ops, down, HANDBALL.free, sa[2]!, sa[3]!);
    // the dashed straight part of the free-throw line, in front of the goal
    for (let y = cy - g; y < cy + g - 1e-6; y += 0.8)
      line([
        [gx + s * HANDBALL.free, y],
        [gx + s * HANDBALL.free, Math.min(cy + g, y + 0.4)],
      ]);
    line([
      [gx + s * HANDBALL.penalty, cy - 0.5],
      [gx + s * HANDBALL.penalty, cy + 0.5],
    ]);
    line([
      [gx + s * HANDBALL.keeper, cy - 0.075],
      [gx + s * HANDBALL.keeper, cy + 0.075],
    ]);
    ops.push({
      t: "goal",
      rect: [s === 1 ? gx - HANDBALL.goalDepth : gx, cy - g, HANDBALL.goalDepth, HANDBALL.goal],
    });
  }
}

/** One of the hall's coloured sets: its boundary and centre line, and what is particular to the sport. */
function setLines(ops: MarkOp[], s: CourtSet) {
  const [x0, y0, w, h] = s.rect;
  const cx = x0 + w / 2;
  const cy = y0 + h / 2;
  const line = (pts: Vec2[], closed = false, lw = 0.05) =>
    ops.push({ t: "line", pts, closed, w: lw, c: s.c });
  const box = (b: Box) =>
    line(
      [
        [b[0], b[1]],
        [b[0] + b[2], b[1]],
        [b[0] + b[2], b[1] + b[3]],
        [b[0], b[1] + b[3]],
      ],
      true,
    );
  box(s.rect);
  switch (s.key) {
    case "futsal":
    case "basketball": {
      line([
        [cx, y0],
        [cx, y0 + h],
      ]);
      ops.push({ t: "circle", c: [cx, cy], r: s.key === "futsal" ? 3 : 1.8, w: 0.05 });
      const [kd, kw] = s.key === "futsal" ? [6, 10] : [5.8, 4.9];
      box([x0, cy - kw / 2, kd, kw]);
      box([x0 + w - kd, cy - kw / 2, kd, kw]);
      break;
    }
    case "volleyball":
      volleyLines(ops, x0, y0, w, h, s.c);
      break;
    case "badminton": {
      // across the hall: net along the middle, short service lines 1.98 m each side, singles sidelines 0.46 m in
      line([
        [x0, cy],
        [x0 + w, cy],
      ]);
      for (const k of [-1, 1])
        line([
          [x0, cy + k * 1.98],
          [x0 + w, cy + k * 1.98],
        ]);
      for (const k of [0.46, w - 0.46])
        line([
          [x0 + k, y0],
          [x0 + k, y0 + h],
        ]);
      line([
        [cx, cy - 1.98],
        [cx, y0],
      ]);
      line([
        [cx, cy + 1.98],
        [cx, y0 + h],
      ]);
      break;
    }
  }
}

/** Posts of a shade canopy: the four corners and one every 5 m along a long side. */
export function canopyPosts(w: number, d: number): Vec2[] {
  const ix = Math.min(0.5, w / 4);
  const iy = Math.min(0.5, d / 4);
  const nx = Math.max(1, Math.round((w - 2 * ix) / 5));
  const out: Vec2[] = [];
  for (let i = 0; i <= nx; i++) {
    const x = ix + ((w - 2 * ix) * i) / nx;
    out.push([x, iy], [x, d - iy]);
  }
  return out;
}

/** Shelf units of a store: along the back (top) wall and the left wall, 0.5 m deep. */
export function shelfRuns(w: number, d: number): Box[] {
  const out: Box[] = [];
  const dep = 0.5;
  if (w >= 3) out.push([0.3, 0.3, w - 0.6, dep]);
  if (d >= 3) out.push([0.3, 0.3 + dep, dep, Math.max(0.5, d - 0.9 - dep)]);
  if (w >= 6 && d >= 5) out.push([w - 0.3 - dep, 0.3 + dep, dep, Math.max(0.5, d - 0.9 - dep)]);
  return out;
}

import { flag, num, nums, specOf } from "./kinds";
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

/**
 * The bars take a shape: a brand illustration (`@academorix/brand/illustrations`, the football, the
 * Sidekick mark, the shield …) drawn once on a small hidden canvas, then sampled, so every bar of the
 * Field gets a place inside the drawing. Data from many places swarms in and locks into the shape of
 * the case, before it becomes the case's picture.
 *
 * The drawing keeps the illustration grammar: solid forms, cut-outs left empty, the whole object on
 * the brand's lean (`ILLUSTRATION_LEAN`), tones mapped to the Field's tones.
 */
import type { IllustrationShape } from "@academorix/brand/illustrations";

import { mulberry, type Formation, type Target, type Tone } from "./field";

const W = 280;
const H = 240;
/** Raster scale: 140 × 120 cells is plenty for a few hundred bars. */
const S = 0.5;

const TONE_CODE: Record<string, number> = {
  primary: 40,
  "shade-1": 90,
  "shade-2": 140,
  backdrop: 190,
};
const CODE_TONE = (r: number): Tone => (r < 65 ? 0 : r < 115 ? 1 : r < 165 ? 2 : 3);

function applyTransform(g: CanvasRenderingContext2D, transform: string | number | undefined) {
  if (typeof transform !== "string") return;
  for (const m of transform.matchAll(/(rotate|translate|scale|skewX)\(([^)]*)\)/g)) {
    const v = m[2]!
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (m[1] === "rotate") {
      const [a = 0, cx = 0, cy = 0] = v;
      g.translate(cx, cy);
      g.rotate((a * Math.PI) / 180);
      g.translate(-cx, -cy);
    } else if (m[1] === "translate") g.translate(v[0] ?? 0, v[1] ?? 0);
    else if (m[1] === "scale") g.scale(v[0] ?? 1, v[1] ?? v[0] ?? 1);
    else g.transform(1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0);
  }
}

function pathOf(s: IllustrationShape): Path2D {
  const a = s.attrs as Record<string, number | string>;
  const n = (k: string) => Number(a[k] ?? 0);
  const p = new Path2D();
  switch (s.tag) {
    case "rect": {
      const rx = n("rx");
      if (rx && "roundRect" in p) p.roundRect(n("x"), n("y"), n("width"), n("height"), rx);
      else p.rect(n("x"), n("y"), n("width"), n("height"));
      return p;
    }
    case "circle":
      p.arc(n("cx"), n("cy"), n("r"), 0, Math.PI * 2);
      return p;
    case "ellipse":
      p.ellipse(n("cx"), n("cy"), n("rx"), n("ry"), 0, 0, Math.PI * 2);
      return p;
    case "polyline": {
      const pts = String(a.points ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      for (let i = 0; i + 1 < pts.length; i += 2) {
        if (i === 0) p.moveTo(pts[0]!, pts[1]!);
        else p.lineTo(pts[i]!, pts[i + 1]!);
      }
      return p;
    }
    default:
      return new Path2D(String(a.d ?? ""));
  }
}

/** Cells of the drawing: where it is solid, and in which tone. */
function raster(shapes: readonly IllustrationShape[]): { x: number; y: number; t: Tone }[] {
  const cw = Math.round(W * S);
  const ch = Math.round(H * S);
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return [];
  g.scale(S, S);
  // The object leans like the logo: translate(21.16 0) skewX(-10).
  g.translate(21.16, 0);
  g.transform(1, 0, Math.tan((-10 * Math.PI) / 180), 1, 0, 0);
  for (const s of shapes) {
    g.save();
    applyTransform(g, s.attrs.transform);
    const p = pathOf(s);
    if (s.tone === "cutout") {
      g.globalCompositeOperation = "destination-out";
      if (s.cut) {
        g.lineWidth = s.cut;
        g.lineJoin = "miter";
        g.lineCap = "butt";
        g.stroke(p);
      } else g.fill(p);
    } else {
      g.globalCompositeOperation = "source-over";
      const code = TONE_CODE[s.tone] ?? 40;
      g.fillStyle = `rgb(${code}, 0, 0)`;
      if (s.cut) {
        g.lineWidth = s.cut;
        g.strokeStyle = g.fillStyle;
        g.stroke(p);
      } else g.fill(p);
    }
    g.restore();
  }
  const data = g.getImageData(0, 0, cw, ch).data;
  const cells: { x: number; y: number; t: Tone }[] = [];
  for (let y = 0; y < ch; y += 2) {
    for (let x = 0; x < cw; x += 3) {
      const i = (y * cw + x) * 4;
      if (data[i + 3]! < 160) continue;
      cells.push({ x: x / cw, y: y / ch, t: CODE_TONE(data[i]!) });
    }
  }
  return cells;
}

const cache = new WeakMap<readonly IllustrationShape[], { x: number; y: number; t: Tone }[]>();

/**
 * Every bar inside the illustration, centred on the stage at `scale` of its width; bars left over
 * wait faintly around it.
 */
export function shapeFormation(
  shapes: readonly IllustrationShape[],
  n: number,
  scale = 0.78,
): Formation {
  let cells = cache.get(shapes);
  if (!cells) {
    cells = raster(shapes);
    cache.set(shapes, cells);
  }
  const r = mulberry(cells.length + 3);
  const bw = scale;
  const bh = scale * (H / W);
  const x0 = (1 - bw) / 2;
  const y0 = (1 - bh) / 2;
  const bars: Target[] = [];
  const use = Math.min(n, cells.length);
  const step = cells.length / Math.max(1, use);
  for (let k = 0; k < use; k++) {
    const cell = cells[Math.floor(k * step)]!;
    bars.push({
      x: x0 + cell.x * bw + (r() - 0.5) * 0.006,
      y: y0 + cell.y * bh,
      w: 0.016 + r() * 0.012,
      a: cell.t === 3 ? 0.55 : 1,
      t: cell.t,
    });
  }
  for (let k = bars.length; k < n; k++)
    bars.push({
      x: r(),
      y: r(),
      w: 0.014,
      a: 0.18,
      t: 3,
      flow: { vx: 0.008, x0: 0, x1: 1 },
    });
  return { bars };
}

/** Data from many places: the bars scattered across the stage, before they take a shape. */
export function swarm(n: number, seed: number): Formation {
  const r = mulberry(seed);
  return {
    bars: Array.from({ length: n }, (_, i) => ({
      x: r(),
      y: 0.04 + r() * 0.92,
      w: 0.012 + r() * 0.03,
      a: 0.3 + r() * 0.6,
      t: (i % 4) as Tone,
      flow: { vx: 0.03 + r() * 0.05, x0: 0, x1: 1 },
    })),
  };
}

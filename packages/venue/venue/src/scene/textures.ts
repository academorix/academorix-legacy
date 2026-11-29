// Every texture is painted here, in code, on canvases. No image file is loaded (G1).
// The canvas comes from an injected painter: a browser canvas in the console, none in tests (then the
// materials are plain colours and the geometry is unchanged).
import { rng } from "../model/geometry";
import { num, specOf } from "../model/kinds";
import { gymLayout, LANE, ovalDistance, trackLayout } from "../model/layouts";
import { markingsOf, poolMarkings, type MarkOp } from "../model/markings";
import type { Space } from "../model/model";
import { THREE } from "./three";

export interface Canvas2D {
  width: number;
  height: number;
  getContext(kind: "2d"): CanvasRenderingContext2D | null;
}
export interface Painter {
  canvas(w: number, h: number): Canvas2D;
}

/** The browser painter: a detached canvas element. */
export const browserPainter = (): Painter => ({
  canvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  },
});

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

let maxAniso = 8;
export const setAnisotropy = (n: number) => {
  maxAniso = n;
};

export function toTexture(
  canvas: Canvas2D,
  { srgb = true, repeat = null as [number, number] | null, wrap = true, aniso = true } = {},
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas as unknown as HTMLCanvasElement);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  if (aniso) t.anisotropy = maxAniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  // A canvas keeps its pixel buffer until it is resized: free it with the texture (a disposed texture is not reused).
  t.addEventListener("dispose", () => releaseCanvas(canvas));
  return t;
}

/** Drops a canvas's pixel buffer (a zero-size canvas holds none). */
export function releaseCanvas(c: Canvas2D) {
  c.width = 0;
  c.height = 0;
}

const ctx2d = (c: Canvas2D) => {
  const x = c.getContext("2d");
  if (!x) throw new Error("no 2d context");
  return x;
};

// Tileable value noise with smooth interpolation; fbm sums octaves. Seeded: the same everywhere.
const noiseCache = new Map<string, Float32Array>();
export function fbm(
  size: number,
  seed: number,
  octs: [number, number][] = [
    [4, 0.5],
    [8, 0.27],
    [16, 0.15],
    [32, 0.08],
  ],
) {
  const key = `${size}:${seed}:${octs.map((o) => o.join("/")).join(",")}`;
  const hit = noiseCache.get(key);
  if (hit) return hit;
  const out = new Float32Array(size * size);
  let tot = 0;
  octs.forEach(([cells, amp], oi) => {
    const r = rng(seed * 131 + oi * 17 + 3);
    const lat = new Float32Array(cells * cells);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    const sc = cells / size;
    for (let y = 0; y < size; y++) {
      const fy = y * sc;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const ya = (y0 % cells) * cells;
      const yb = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const fx = x * sc;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % cells;
        const xb = (x0 + 1) % cells;
        const a = lat[ya + xa]!;
        const b = lat[ya + xb]!;
        const c = lat[yb + xa]!;
        const d = lat[yb + xb]!;
        out[y * size + x]! += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    tot += amp;
  });
  for (let i = 0; i < out.length; i++) out[i]! /= tot;
  noiseCache.set(key, out);
  return out;
}

/** Paint markings ops (metres) on a 2D context at `ppm` pixels per metre. */
export function paintOps(
  ctx: CanvasRenderingContext2D,
  ops: MarkOp[],
  ppm: number,
  col: Record<string, string>,
) {
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  const line = col.line ?? "#fff";
  for (const op of ops) {
    if (op.t === "line") {
      ctx.strokeStyle = (op.c && col[op.c]) || line;
      ctx.lineWidth = Math.max(1, op.w * ppm);
      ctx.beginPath();
      op.pts.forEach((p, i) =>
        i ? ctx.lineTo(p[0] * ppm, p[1] * ppm) : ctx.moveTo(p[0] * ppm, p[1] * ppm),
      );
      if (op.closed) ctx.closePath();
      ctx.stroke();
    } else if (op.t === "circle" || op.t === "arc") {
      ctx.strokeStyle = line;
      ctx.lineWidth = Math.max(1, op.w * ppm);
      ctx.beginPath();
      ctx.arc(
        op.c[0] * ppm,
        op.c[1] * ppm,
        op.r * ppm,
        op.t === "arc" ? op.a0 : 0,
        op.t === "arc" ? op.a1 : Math.PI * 2,
      );
      ctx.stroke();
    } else if (op.t === "dot") {
      ctx.fillStyle = line;
      ctx.beginPath();
      ctx.arc(op.c[0] * ppm, op.c[1] * ppm, op.r * ppm, 0, Math.PI * 2);
      ctx.fill();
    } else if (op.t === "fill") {
      const c = col[op.c];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(op.rect[0] * ppm, op.rect[1] * ppm, op.rect[2] * ppm, op.rect[3] * ppm);
    } else if (op.t === "arrow") {
      const [a, b] = [op.from, op.to];
      ctx.strokeStyle = line;
      ctx.lineWidth = 0.25 * ppm;
      ctx.beginPath();
      ctx.moveTo(a[0] * ppm, a[1] * ppm);
      ctx.lineTo((b[0] - 1.6) * ppm, b[1] * ppm);
      ctx.stroke();
      ctx.fillStyle = line;
      ctx.beginPath();
      ctx.moveTo(b[0] * ppm, b[1] * ppm);
      ctx.lineTo((b[0] - 2.4) * ppm, (b[1] - 1.1) * ppm);
      ctx.lineTo((b[0] - 2.4) * ppm, (b[1] + 1.1) * ppm);
      ctx.closePath();
      ctx.fill();
    }
  }
}

const pickPpm = (w: number, h: number, max = 2048, want = 30) =>
  Math.min(want, max / Math.max(w, h));

type Px = (x: number, y: number) => [number, number, number];
function fillPixels(P: Painter, W: number, H: number, fn: Px): Canvas2D {
  const cv = P.canvas(W, H);
  const ctx = ctx2d(cv);
  const img = ctx.createImageData(W, H);
  const d = img.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const c = fn(x, y);
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
      d[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ---- Surfaces painted per space (UV 0..1 over the space's rectangle) ---------------------------------

function grassSurface(P: Painter, space: Space) {
  const { ops, w, d: h } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 34);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const mask = P.canvas(W, H);
  const mctx = ctx2d(mask);
  paintOps(mctx, ops, ppm, { line: "#fff" });
  const md = mctx.getImageData(0, 0, W, H).data;
  const n1 = fbm(1024, 11);
  const n2 = fbm(1024, 23, [
    [3, 0.6],
    [6, 0.4],
  ]);
  const n3 = fbm(1024, 37, [
    [64, 0.5],
    [128, 0.5],
  ]);
  const r = rng(99);
  const nStr = Math.max(8, Math.round(w / 5));
  const cA = [74, 124, 52];
  const cB = [58, 104, 42];
  const inset = num(specOf(space), "inset", 1.4);
  const goalsX = [inset, w - inset];
  const gy = h / 2;
  return fillPixels(P, W, H, (x, y) => {
    const i = (y * W + x) * 4;
    const u = (x / W) * nStr;
    const st = Math.floor(u);
    const odd = st & 1;
    const s = u - st;
    const sheen = (odd ? 1 : -1) * 0.05 * (s * 2 - 1);
    const k = (y & 1023) * 1024 + (x & 1023);
    const m1 = n1[k]!;
    const m2 = n2[k]!;
    const m3 = n3[k]!;
    const micro = 0.84 + 0.3 * (m3 * 0.6 + r() * 0.4);
    const macro = 0.86 + 0.26 * m1;
    const c = odd ? cB : cA;
    let R = c[0]! * macro * micro * (1 + sheen);
    let G = c[1]! * macro * micro * (1 + sheen);
    let B = c[2]! * macro * micro * (1 + sheen);
    const dry = sstep(0.58, 0.8, m2) * 0.4;
    R = mix(R, 158, dry);
    G = mix(G, 142, dry);
    B = mix(B, 72, dry);
    const mx = x / ppm;
    const my = y / ppm;
    let worn = 0;
    for (const gx of goalsX) {
      const dx = mx - gx;
      const dy = (my - gy) * 0.7;
      worn = Math.max(worn, Math.exp(-(dx * dx + dy * dy) / 7));
    }
    const dcx = mx - w / 2;
    const dcy = my - h / 2;
    worn = Math.max(worn, 0.7 * Math.exp(-(dcx * dcx + dcy * dcy) / 3));
    worn *= 0.55 * (0.6 + 0.4 * m3);
    R = mix(R, 122, worn);
    G = mix(G, 100, worn);
    B = mix(B, 62, worn);
    const a = md[i + 3]! / 255;
    if (a > 0) {
      const kk = a * (0.78 + 0.22 * m3);
      R = mix(R, 236, kk);
      G = mix(G, 240, kk);
      B = mix(B, 232, kk);
    }
    return [R, G, B];
  });
}

function hardSurface(
  P: Painter,
  space: Space,
  base: number[],
  dark: number[],
  lineCol: string,
  ring: number,
) {
  const { ops, w, d: h, lines } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 40);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const n1 = fbm(1024, 5);
  const n3 = fbm(1024, 41, [
    [96, 0.5],
    [192, 0.5],
  ]);
  const r = rng(5);
  const cv = fillPixels(P, W, H, (x, y) => {
    const k = (y & 1023) * 1024 + (x & 1023);
    const m1 = n1[k]!;
    const m3 = n3[k]!;
    const kk = 0.9 + 0.2 * m1 + 0.06 * (m3 - 0.5) + 0.04 * (r() - 0.5);
    const mx = x / ppm;
    const my = y / ppm;
    // run-off a little darker than the playing area
    const inLines = lines
      ? mx >= lines[0] && my >= lines[1] && mx <= lines[0] + lines[2] && my <= lines[1] + lines[3]
      : true;
    const t = ring > 0 && !inLines ? 0 : 1;
    return [
      mix(dark[0]!, base[0]!, t) * kk,
      mix(dark[1]!, base[1]!, t) * kk,
      mix(dark[2]!, base[2]!, t) * kk,
    ];
  });
  paintOps(ctx2d(cv), ops, ppm, { line: lineCol, key: "rgba(40,70,140,0.9)" });
  return cv;
}

function woodSurface(P: Painter, space: Space) {
  const { ops, w, d: h, lines } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 40);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const n3 = fbm(1024, 63, [
    [128, 0.6],
    [256, 0.4],
  ]);
  const n1 = fbm(1024, 17);
  const plank = Math.max(3, Math.round(0.09 * ppm));
  const r = rng(8);
  const rows = Math.ceil(H / plank);
  const rowTone: number[] = [];
  const joints: number[] = [];
  for (let k = 0; k < rows; k++) {
    rowTone.push(0.9 + 0.2 * r());
    joints.push(r() * 2.4 * ppm);
  }
  const base = [214, 168, 104];
  const cv = fillPixels(P, W, H, (x, y) => {
    const row = Math.floor(y / plank);
    const py = y - row * plank;
    const seg = Math.floor((x + joints[row]!) / (2.4 * ppm));
    const tone = rowTone[row]! * (0.94 + (0.12 * ((seg * 7 + row * 3) % 5)) / 5);
    const gr =
      n3[((row * 17) & 1023) * 1024 + ((x * 0.35) & 1023)]! * 0.14 +
      n1[(y & 1023) * 1024 + (x & 1023)]! * 0.12;
    let k = tone * (0.9 + gr);
    if (py === 0) k *= 0.78;
    if (Math.abs((x + joints[row]!) % (2.4 * ppm)) < 1.2) k *= 0.8;
    return [base[0]! * k, base[1]! * k, base[2]! * k];
  });
  const ctx = ctx2d(cv);
  if (lines) {
    ctx.fillStyle = "rgba(40,60,100,0.26)";
    const [lx, ly, lw, lh] = lines.map((v) => v * ppm) as [number, number, number, number];
    ctx.fillRect(0, 0, W, ly);
    ctx.fillRect(0, ly + lh, W, H - ly - lh);
    ctx.fillRect(0, ly, lx, lh);
    ctx.fillRect(lx + lw, ly, W - lx - lw, lh);
  }
  paintOps(ctx, ops, ppm, { line: "rgba(250,250,245,0.96)", key: "rgba(36,74,150,0.78)" });
  return cv;
}

function matSurface(P: Painter, space: Space) {
  const { ops, w, d: h } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 50);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const n = fbm(512, 3, [
    [64, 0.5],
    [128, 0.5],
  ]);
  const r = rng(4);
  const mat = ops.find((o) => o.t === "fill");
  const [mx, my, mw, mh] = (mat && mat.t === "fill" ? mat.rect : [0, 0, w, h]).map(
    (v) => v * ppm,
  ) as [number, number, number, number];
  const cv = fillPixels(P, W, H, (x, y) => {
    const m = n[(y & 511) * 512 + (x & 511)]!;
    const inside = x >= mx && x < mx + mw && y >= my && y < my + mh;
    if (inside) {
      const tile = Math.floor((x - mx) / (2 * ppm)) + Math.floor((y - my) / (1.8 * ppm)) * 7;
      const t = 0.92 + (0.12 * ((tile * 37) % 7)) / 7;
      const weave =
        0.88 + 0.12 * Math.sin((y - my) * 0.9) * 0.5 + 0.06 * (m - 0.5) + 0.03 * (r() - 0.5);
      return [128 * t * weave, 146 * t * weave, 92 * t * weave];
    }
    const k = 0.9 + 0.2 * m + 0.03 * (r() - 0.5);
    return [201 * k, 183 * k, 147 * k];
  });
  const ctx = ctx2d(cv);
  paintOps(
    ctx,
    ops.filter((o) => o.t === "line"),
    ppm,
    { line: "rgba(34,52,28,0.8)", seam: "rgba(34,52,28,0.8)" },
  );
  ctx.strokeStyle = "rgba(245,240,230,0.9)";
  ctx.lineWidth = 0.08 * ppm;
  ctx.strokeRect(mx + 1.8 * ppm, my + 1.4 * ppm, mw - 3.6 * ppm, mh - 2.8 * ppm);
  return cv;
}

function asphaltSurface(P: Painter, space: Space) {
  const { ops, w, d: h } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 40);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const n1 = fbm(1024, 71);
  const n3 = fbm(1024, 73, [
    [128, 0.5],
    [256, 0.5],
  ]);
  const r = rng(9);
  const cv = fillPixels(P, W, H, (x, y) => {
    const k0 = (y & 1023) * 1024 + (x & 1023);
    const k = 0.82 + 0.3 * n1[k0]! + 0.12 * (n3[k0]! - 0.5) + 0.08 * (r() - 0.5);
    return [66 * k, 68 * k, 72 * k];
  });
  paintOps(ctx2d(cv), ops, ppm, { line: "rgba(238,238,230,0.92)", bay: "rgba(238,238,230,0.9)" });
  return cv;
}

/** The painted floor of a space, or null when the kind has none (then a tiled material is used). */
export function surfaceCanvas(P: Painter, space: Space): Canvas2D | null {
  switch (space.kind) {
    case "football":
    case "futsal":
      return grassSurface(P, space);
    case "padel":
      return hardSurface(P, space, [44, 104, 168], [32, 82, 138], "rgba(244,246,248,0.95)", 0);
    case "tennis":
      return hardSurface(P, space, [176, 94, 62], [160, 82, 54], "rgba(244,240,232,0.95)", 1);
    case "basketball":
      return woodSurface(P, space);
    case "mat-hall":
      return matSurface(P, space);
    case "pickup":
    case "car-park":
      return asphaltSurface(P, space);
    case "volleyball":
      return space.buildingId
        ? hardSurface(P, space, [196, 148, 92], [58, 108, 168], "rgba(248,248,244,0.96)", 1)
        : hardSurface(P, space, [228, 208, 162], [216, 194, 148], "rgba(36,70,150,0.95)", 1);
    case "handball":
      return hardSurface(P, space, [190, 140, 88], [62, 120, 100], "rgba(248,248,244,0.96)", 1);
    case "gymnastics":
      return gymSurface(P, space);
    case "multi-use":
      return multiUseSurface(P, space);
    case "track":
      return trackSurface(P, space);
    default:
      return null;
  }
}

function gymSurface(P: Painter, space: Space) {
  const { ops, w, d: h } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 40);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const n = fbm(512, 19, [
    [48, 0.5],
    [96, 0.5],
  ]);
  const g = gymLayout(w, h);
  const [fx, fy, fw, fh] = g.floor;
  const inBox = (mx: number, my: number, b: number[]) =>
    mx >= b[0]! && my >= b[1]! && mx <= b[0]! + b[2]! && my <= b[1]! + b[3]!;
  const cv = fillPixels(P, W, H, (x, y) => {
    const mx = x / ppm;
    const my = y / ppm;
    const k = 0.92 + 0.16 * n[(y & 511) * 512 + (x & 511)]!;
    if (mx >= fx && my >= fy && mx <= fx + fw && my <= fy + fh) return [212 * k, 176 * k, 122 * k];
    for (const it of g.items) {
      const r = it.rect;
      const pad: number[] = [r[0] - 0.8, r[1] - 0.8, r[2] + 1.6, r[3] + 1.6];
      if (inBox(mx, my, pad)) return [58 * k, 96 * k, 156 * k];
    }
    return [162 * k, 146 * k, 124 * k];
  });
  paintOps(ctx2d(cv), ops, ppm, { line: "rgba(250,250,245,0.96)" });
  return cv;
}

const SET_COLOURS = {
  set1: "rgba(250,250,245,0.96)",
  set2: "rgba(238,200,52,0.96)",
  set3: "rgba(66,128,222,0.96)",
  set4: "rgba(214,70,60,0.96)",
  line: "rgba(250,250,245,0.96)",
};
function multiUseSurface(P: Painter, space: Space) {
  const { ops, w, d: h } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 40);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const n = fbm(1024, 29, [
    [128, 0.6],
    [256, 0.4],
  ]);
  const plank = Math.max(3, Math.round(0.1 * ppm));
  const r = rng(12);
  const tones: number[] = [];
  for (let k = 0; k < Math.ceil(H / plank); k++) tones.push(0.92 + 0.16 * r());
  const cv = fillPixels(P, W, H, (x, y) => {
    const row = Math.floor(y / plank);
    let k = tones[row]! * (0.92 + 0.14 * n[(y & 1023) * 1024 + (x & 1023)]!);
    if (y - row * plank === 0) k *= 0.82;
    return [206 * k, 160 * k, 100 * k];
  });
  paintOps(ctx2d(cv), ops, ppm, SET_COLOURS);
  return cv;
}

function trackSurface(P: Painter, space: Space) {
  const { ops, w, d: h } = markingsOf(space);
  const ppm = pickPpm(w, h, 2048, 20);
  const W = Math.round(w * ppm);
  const H = Math.round(h * ppm);
  const t = trackLayout(w, h, num(specOf(space), "lanes", 0));
  const n = fbm(512, 23, [
    [32, 0.5],
    [64, 0.5],
  ]);
  const cv = fillPixels(P, W, H, (x, y) => {
    const mx = x / ppm;
    const my = y / ppm;
    const k = 0.9 + 0.2 * n[(y & 511) * 512 + (x & 511)]!;
    let on: boolean;
    let infield = false;
    if (t.mode === "straight") {
      on = my >= t.box[1] && my <= t.box[1] + t.box[3];
    } else {
      const r = ovalDistance(t, mx, my);
      on = r >= t.rIn && r <= t.rIn + t.lanes * LANE;
      infield = r < t.rIn;
    }
    if (on) return [170 * k, 80 * k, 58 * k];
    if (infield) return [76 * k, 128 * k, 54 * k];
    return t.mode === "straight" ? [150 * k, 148 * k, 140 * k] : [112 * k, 150 * k, 86 * k];
  });
  paintOps(ctx2d(cv), ops, ppm, { line: "rgba(246,244,236,0.95)", num: "rgba(246,244,236,0.95)" });
  return cv;
}

export function poolFloorCanvas(P: Painter, pw: number, ph: number, lanes: number) {
  const ppm = 40;
  const W = Math.round(pw * ppm);
  const H = Math.round(ph * ppm);
  const cv = P.canvas(W, H);
  const ctx = ctx2d(cv);
  const r = rng(21);
  const tile = Math.round(0.25 * ppm);
  for (let y = 0; y < H; y += tile)
    for (let x = 0; x < W; x += tile) {
      const v = 0.92 + 0.12 * r();
      ctx.fillStyle = `rgb(${Math.round(150 * v)},${Math.round(212 * v)},${Math.round(224 * v)})`;
      ctx.fillRect(x, y, tile, tile);
    }
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += tile) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }
  for (let y = 0; y <= H; y += tile) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(W, y + 0.5);
    ctx.stroke();
  }
  paintOps(ctx, poolMarkings(pw, ph, lanes), ppm, {
    line: "rgba(20,40,70,0.95)",
    lane: "rgba(20,40,70,0.95)",
  });
  return cv;
}

// ---- Tiled materials (UV in metres; m = how many metres one tile covers) -----------------------------

export const TILE: Record<string, { m: number; make: (P: Painter) => Canvas2D }> = {
  concrete: {
    m: 2,
    make: (P) => {
      const n = fbm(512, 2);
      const n3 = fbm(512, 4, [
        [64, 0.5],
        [128, 0.5],
      ]);
      const r = rng(3);
      return fillPixels(P, 512, 512, (x, y) => {
        const k =
          0.82 + 0.3 * n[y * 512 + x]! + 0.08 * (n3[y * 512 + x]! - 0.5) + 0.04 * (r() - 0.5);
        const joint = x < 3 || y < 3 ? 0.78 : 1;
        return [178 * k * joint, 176 * k * joint, 170 * k * joint];
      });
    },
  },
  plaster: {
    m: 2,
    make: (P) => {
      const n = fbm(512, 6);
      const n3 = fbm(512, 8, [
        [128, 0.5],
        [256, 0.5],
      ]);
      return fillPixels(P, 512, 512, (x, y) => {
        const k = 0.92 + 0.12 * n[y * 512 + x]! + 0.05 * (n3[y * 512 + x]! - 0.5);
        return [236 * k, 230 * k, 218 * k];
      });
    },
  },
  asphalt: {
    m: 3,
    make: (P) => {
      const n = fbm(512, 12);
      const n3 = fbm(512, 14, [
        [128, 0.5],
        [256, 0.5],
      ]);
      const r = rng(5);
      return fillPixels(P, 512, 512, (x, y) => {
        const k = 0.8 + 0.3 * n[y * 512 + x]! + 0.1 * (n3[y * 512 + x]! - 0.5) + 0.07 * (r() - 0.5);
        return [64 * k, 66 * k, 70 * k];
      });
    },
  },
  pavers: {
    m: 1.6,
    make: (P) => {
      const n = fbm(512, 16);
      const r = rng(6);
      const tone = new Map<number, number>();
      return fillPixels(P, 512, 512, (x, y) => {
        const row = Math.floor(y / 64);
        const off = (row & 1) * 64;
        const col = Math.floor((x + off) / 128);
        const key = row * 9 + col;
        if (!tone.has(key)) tone.set(key, 0.9 + 0.2 * r());
        const edge = (x + off) % 128 < 2 || y % 64 < 2 ? 0.7 : 1;
        const k = tone.get(key)! * (0.92 + 0.1 * n[y * 512 + x]!) * edge;
        return [206 * k, 190 * k, 166 * k];
      });
    },
  },
  deck: {
    m: 2.4,
    make: (P) => {
      const n = fbm(512, 18);
      const r = rng(7);
      const tone = new Map<number, number>();
      return fillPixels(P, 512, 512, (x, y) => {
        const key = Math.floor(y / 128) * 5 + Math.floor(x / 128);
        if (!tone.has(key)) tone.set(key, 0.93 + 0.1 * r());
        const e = x % 128 < 2 || y % 128 < 2 ? 0.74 : 1;
        const k = tone.get(key)! * (0.94 + 0.08 * n[y * 512 + x]!) * e;
        return [230 * k, 222 * k, 204 * k];
      });
    },
  },
  poolwall: {
    m: 1.2,
    make: (P) => {
      const t = 24;
      return fillPixels(P, 512, 512, (x, y) => {
        const key = Math.floor(x / t) * 31 + Math.floor(y / t);
        const v = 0.92 + 0.05 * ((((Math.sin(key * 12.9898) * 43758.5453) % 1) + 1) % 1);
        const e = x % t < 1 || y % t < 1 ? 0.8 : 1;
        return [128 * v * e, 196 * v * e, 214 * v * e];
      });
    },
  },
  roofMetal: {
    m: 2,
    make: (P) => {
      const n = fbm(512, 20);
      return fillPixels(P, 512, 512, (x, y) => {
        const seam = x % 128;
        const k = 0.92 + 0.1 * n[y * 512 + x]!;
        const s = seam < 3 ? 0.65 : seam < 8 ? 1.08 : 1;
        return [158 * k * s, 168 * k * s, 178 * k * s];
      });
    },
  },
  sand: {
    m: 24,
    make: (P) => {
      const n = fbm(512, 22, [
        [3, 0.35],
        [6, 0.25],
        [24, 0.2],
        [128, 0.2],
      ]);
      const r = rng(11);
      return fillPixels(P, 512, 512, (x, y) => {
        const k = 0.95 + 0.1 * n[y * 512 + x]! + 0.05 * (r() - 0.5);
        return [236 * k, 214 * k, 174 * k];
      });
    },
  },
  lawn: {
    m: 5,
    make: (P) => {
      const n = fbm(512, 24);
      const n3 = fbm(512, 26, [
        [128, 0.5],
        [256, 0.5],
      ]);
      const r = rng(13);
      return fillPixels(P, 512, 512, (x, y) => {
        const k = 0.8 + 0.34 * n[y * 512 + x]! + 0.2 * (n3[y * 512 + x]! - 0.5) + 0.1 * (r() - 0.5);
        return [66 * k, 116 * k, 48 * k];
      });
    },
  },
  mulch: {
    m: 2,
    make: (P) => {
      const n = fbm(512, 28, [
        [32, 0.5],
        [128, 0.5],
      ]);
      const r = rng(15);
      return fillPixels(P, 512, 512, (x, y) => {
        const k = 0.7 + 0.5 * n[y * 512 + x]! + 0.2 * (r() - 0.5);
        return [112 * k, 82 * k, 58 * k];
      });
    },
  },
  rubber: {
    m: 2,
    make: (P) => {
      const r = rng(17);
      const n = fbm(512, 30);
      return fillPixels(P, 512, 512, (x, y) => {
        const sp = r() > 0.94 ? 1.5 : 1;
        const k = (0.8 + 0.2 * n[y * 512 + x]!) * sp;
        return [48 * k, 50 * k, 54 * k];
      });
    },
  },
  floorWood: {
    m: 2,
    make: (P) => {
      const n = fbm(512, 32, [
        [64, 0.5],
        [128, 0.5],
      ]);
      const r = rng(19);
      const rows = 12;
      const tone: number[] = [];
      for (let i = 0; i < rows; i++) tone.push(0.88 + 0.22 * r());
      return fillPixels(P, 512, 512, (x, y) => {
        const row = Math.floor(y / (512 / rows));
        const e = y % (512 / rows) < 1.5 ? 0.78 : 1;
        const j = (x + row * 97) % 256 < 1.5 ? 0.82 : 1;
        const k =
          tone[row]! * (0.9 + 0.2 * n[((row * 29) & 511) * 512 + ((x * 0.4) & 511)]!) * e * j;
        return [196 * k, 150 * k, 98 * k];
      });
    },
  },
  floorTile: {
    m: 3.6,
    make: (P) => {
      const n = fbm(512, 34);
      const r = rng(23);
      const tone = new Map<number, number>();
      return fillPixels(P, 512, 512, (x, y) => {
        const key = Math.floor(y / 128) * 5 + Math.floor(x / 128);
        if (!tone.has(key)) tone.set(key, 0.94 + 0.08 * r());
        const e = x % 128 < 2 || y % 128 < 2 ? 0.7 : 1;
        const k = tone.get(key)! * (0.95 + 0.06 * n[y * 512 + x]!) * e;
        return [214 * k, 214 * k, 210 * k];
      });
    },
  },
};

export function bumpFrom(P: Painter, name: string) {
  const n = fbm(
    512,
    name === "lawn" ? 40 : 41,
    name === "sand"
      ? [
          [96, 0.4],
          [192, 0.35],
          [256, 0.25],
        ]
      : [
          [16, 0.3],
          [64, 0.4],
          [256, 0.3],
        ],
  );
  return fillPixels(P, 512, 512, (x, y) => {
    const v = Math.round(255 * n[y * 512 + x]!);
    return [v, v, v];
  });
}

// ---- Alpha and small textures -------------------------------------------------------------------------

export function chainCanvas(P: Painter) {
  const c = P.canvas(64, 64);
  const x = ctx2d(c);
  x.strokeStyle = "#d4d8dc";
  x.lineWidth = 3.4;
  x.lineCap = "round";
  x.beginPath();
  x.moveTo(-4, 32);
  x.lineTo(32, -4);
  x.moveTo(32, 68);
  x.lineTo(68, 32);
  x.moveTo(0, 0);
  x.lineTo(64, 64);
  x.moveTo(64, 0);
  x.lineTo(0, 64);
  x.stroke();
  return c;
}
export function netCanvas(P: Painter) {
  const c = P.canvas(64, 64);
  const x = ctx2d(c);
  x.strokeStyle = "#f4f4f0";
  x.lineWidth = 3.2;
  x.beginPath();
  x.moveTo(0, 32);
  x.lineTo(64, 32);
  x.moveTo(32, 0);
  x.lineTo(32, 64);
  x.stroke();
  return c;
}
/** A whole padel net (not tiled), 10 m x 0.92 m. */
export function padelNetCanvas(P: Painter) {
  const W = 1024;
  const H = 128;
  const c = P.canvas(W, H);
  const x = ctx2d(c);
  x.strokeStyle = "#eef0f0";
  x.lineWidth = 2.6;
  x.beginPath();
  for (let i = 0; i <= W; i += 12) {
    x.moveTo(i, 0);
    x.lineTo(i, H);
  }
  for (let j = 0; j <= H; j += 12) {
    x.moveTo(0, j);
    x.lineTo(W, j);
  }
  x.stroke();
  x.fillStyle = "#f6f6f2";
  x.fillRect(0, 0, W, 9);
  return c;
}
export function dashCanvas(P: Painter, dashes = true) {
  const c = P.canvas(64, 8);
  const x = ctx2d(c);
  x.fillStyle = "#fff";
  x.fillRect(0, 0, dashes ? 38 : 64, 8);
  return c;
}
export function glowCanvas(P: Painter) {
  const c = P.canvas(8, 64);
  const x = ctx2d(c);
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.5, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 64);
  return c;
}
export function radialCanvas(P: Painter, stops: [number, string][]) {
  const c = P.canvas(128, 128);
  const x = ctx2d(c);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return c;
}
export function flagCanvas(P: Painter) {
  const c = P.canvas(256, 32);
  const x = ctx2d(c);
  const cols = ["#d33a3a", "#f4f4f4", "#2d62c4"];
  for (let i = 0; i < 16; i++) {
    x.fillStyle = cols[i % 3]!;
    x.beginPath();
    x.moveTo(i * 16, 0);
    x.lineTo(i * 16 + 16, 0);
    x.lineTo(i * 16 + 8, 30);
    x.closePath();
    x.fill();
  }
  return c;
}
export function signCanvas(
  P: Painter,
  text: string,
  sub: string | undefined,
  w = 512,
  h = 128,
  /** The academy's accent (hex); the product's lime when none. */
  accent = "#c8f23a",
) {
  const c = P.canvas(w, h);
  const x = ctx2d(c);
  x.fillStyle = "#f2f0e8";
  x.fillRect(0, 0, w, h);
  x.fillStyle = accent;
  x.fillRect(0, 0, 14, h);
  x.fillStyle = "#16181a";
  x.textBaseline = "middle";
  x.font = `italic 800 ${Math.round(h * 0.52)}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
  x.fillText(text.toUpperCase(), 36, sub ? h * 0.38 : h * 0.52);
  if (sub) {
    x.font = `600 ${Math.round(h * 0.2)}px "Barlow", Arial, sans-serif`;
    x.fillStyle = "#4a4e52";
    x.fillText(sub, 38, h * 0.78);
  }
  return c;
}
export function numberCanvas(P: Painter, n: number) {
  const c = P.canvas(64, 64);
  const x = ctx2d(c);
  x.fillStyle = "#f2f2ee";
  x.fillRect(0, 0, 64, 64);
  x.fillStyle = "#16181a";
  x.font = '800 44px "Barlow Condensed", Arial, sans-serif';
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(String(n), 32, 36);
  return c;
}
/** Pool-water caustics: a tiled bright web. */
export function causticCanvas(P: Painter) {
  const S = 256;
  const pts: [number, number][] = [];
  const r = rng(31);
  for (let i = 0; i < 26; i++) pts.push([r() * S, r() * S]);
  return fillPixels(P, S, S, (x, y) => {
    let d1 = 1e9;
    let d2 = 1e9;
    for (const p of pts)
      for (const ox of [-S, 0, S])
        for (const oy of [-S, 0, S]) {
          const dx = x - p[0] - ox;
          const dy = y - p[1] - oy;
          const dd = dx * dx + dy * dy;
          if (dd < d1) {
            d2 = d1;
            d1 = dd;
          } else if (dd < d2) d2 = dd;
        }
    const e = Math.sqrt(d2) - Math.sqrt(d1);
    const v = Math.round(255 * Math.pow(1 - clamp(e / 9, 0, 1), 3));
    return [v, v, v];
  });
}
export function edgeCanvas(P: Painter) {
  const c = P.canvas(8, 64);
  const x = ctx2d(c);
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "rgb(255,255,255)");
  g.addColorStop(0.35, "rgb(120,120,120)");
  g.addColorStop(1, "rgb(0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 64);
  return c;
}

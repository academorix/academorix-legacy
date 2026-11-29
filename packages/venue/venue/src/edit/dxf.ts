/*
 * A small reader for ASCII DXF, enough to put an architect's drawing under the plan as a tracing underlay (E3).
 * It reads the ENTITIES section only: LINE, LWPOLYLINE (closed flag), POLYLINE with its VERTEX rows, CIRCLE and
 * ARC (drawn as short straight segments); INSERT (blocks), text, hatches and dimensions are ignored; a bulge on
 * a polyline segment is drawn straight. The header's $INSUNITS says what one drawing unit is (to metres when
 * set). DWG (the binary format) is not read: the person exports DXF or an image from their CAD program.
 * Pure and deterministic: the same text gives the same segments.
 */

/** [x1, y1, x2, y2]. */
export type Segment = [number, number, number, number];

export interface DxfExtent {
  min: [number, number];
  max: [number, number];
}

export interface DxfDrawing {
  /** In drawing units, y up (as in the file). */
  segments: Segment[];
  extent: DxfExtent | null;
  /** The raw $INSUNITS code, or null when the header has none. */
  insUnits: number | null;
  /** Metres in one drawing unit, when $INSUNITS says (1 inch, 2 feet, 4 mm, 5 cm, 6 m); else null. */
  metresPerUnit: number | null;
  /** Entities read, by type; `ignored` counts the ones skipped (INSERT, text, ...). */
  counts: { line: number; polyline: number; circle: number; arc: number; ignored: number };
  /** The file held more than `MAX_SEGMENTS` and the rest was left out. */
  truncated: boolean;
}

export const MAX_SEGMENTS = 200_000;
const CIRCLE_STEPS = 48;
const ARC_STEP_DEG = 7.5;

/** Metres in one unit for the DXF $INSUNITS codes we trust. */
export const DXF_UNIT_METRES: Record<number, number> = {
  1: 0.0254, // inches
  2: 0.3048, // feet
  4: 0.001, // millimetres
  5: 0.01, // centimetres
  6: 1, // metres
};

interface Pair {
  code: number;
  value: string;
}

function pairs(text: string): Pair[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i]!.trim(), 10);
    if (Number.isNaN(code)) continue;
    out.push({ code, value: lines[i + 1]!.trim() });
  }
  return out;
}

const num = (v: string | undefined): number | null => {
  if (v === undefined) return null;
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

interface Entity {
  type: string;
  pairs: Pair[];
}

/** The ENTITIES section as a list of entities (each starts at a group code 0). */
function entities(all: Pair[]): Entity[] {
  const out: Entity[] = [];
  let inSection = false;
  let cur: Entity | null = null;
  for (let i = 0; i < all.length; i++) {
    const p = all[i]!;
    if (p.code === 0 && p.value === "SECTION") {
      const name = all[i + 1];
      inSection = name?.code === 2 && name.value === "ENTITIES";
      cur = null;
      continue;
    }
    if (p.code === 0 && p.value === "ENDSEC") {
      inSection = false;
      cur = null;
      continue;
    }
    if (!inSection) continue;
    if (p.code === 0) {
      cur = { type: p.value.toUpperCase(), pairs: [] };
      out.push(cur);
    } else cur?.pairs.push(p);
  }
  return out;
}

const first = (e: Entity, code: number) => e.pairs.find((p) => p.code === code)?.value;

/** Straight segments through points, closed back to the first when `closed`. */
function chain(points: [number, number][], closed: boolean): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i++)
    out.push([points[i]![0], points[i]![1], points[i + 1]![0], points[i + 1]![1]]);
  if (closed && points.length > 2) {
    const a = points[points.length - 1]!;
    const b = points[0]!;
    out.push([a[0], a[1], b[0], b[1]]);
  }
  return out;
}

function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number): [number, number][] {
  let end = a1;
  while (end <= a0) end += 360;
  const steps = Math.max(2, Math.ceil((end - a0) / ARC_STEP_DEG));
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((a0 + ((end - a0) * i) / steps) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function parseDxf(text: string): DxfDrawing {
  const ps = pairs(text);
  // header: 9 / $INSUNITS then 70 / code
  let insUnits: number | null = null;
  for (let i = 0; i < ps.length - 1; i++)
    if (ps[i]!.code === 9 && ps[i]!.value === "$INSUNITS" && ps[i + 1]!.code === 70) {
      insUnits = Number.parseInt(ps[i + 1]!.value, 10);
      if (Number.isNaN(insUnits)) insUnits = null;
      break;
    }
  const counts = { line: 0, polyline: 0, circle: 0, arc: 0, ignored: 0 };
  const segments: Segment[] = [];
  let truncated = false;
  const add = (more: Segment[]) => {
    for (const s of more) {
      if (segments.length >= MAX_SEGMENTS) {
        truncated = true;
        return;
      }
      if (s.every(Number.isFinite)) segments.push(s);
    }
  };
  const list = entities(ps);
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!;
    switch (e.type) {
      case "LINE": {
        const x1 = num(first(e, 10));
        const y1 = num(first(e, 20));
        const x2 = num(first(e, 11));
        const y2 = num(first(e, 21));
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          counts.line++;
          add([[x1, y1, x2, y2]]);
        }
        break;
      }
      case "LWPOLYLINE": {
        const flags = Number.parseInt(first(e, 70) ?? "0", 10) || 0;
        const pts: [number, number][] = [];
        let x: number | null = null;
        for (const p of e.pairs) {
          if (p.code === 10) x = num(p.value);
          else if (p.code === 20 && x !== null) {
            const y = num(p.value);
            if (y !== null) pts.push([x, y]);
            x = null;
          }
        }
        counts.polyline++;
        add(chain(pts, (flags & 1) === 1));
        break;
      }
      case "POLYLINE": {
        const flags = Number.parseInt(first(e, 70) ?? "0", 10) || 0;
        const pts: [number, number][] = [];
        let j = i + 1;
        for (; j < list.length && list[j]!.type === "VERTEX"; j++) {
          const x = num(first(list[j]!, 10));
          const y = num(first(list[j]!, 20));
          if (x !== null && y !== null) pts.push([x, y]);
        }
        if (list[j]?.type === "SEQEND") j++;
        i = j - 1;
        counts.polyline++;
        add(chain(pts, (flags & 1) === 1));
        break;
      }
      case "CIRCLE": {
        const cx = num(first(e, 10));
        const cy = num(first(e, 20));
        const r = num(first(e, 40));
        if (cx !== null && cy !== null && r !== null && r > 0) {
          counts.circle++;
          const pts: [number, number][] = [];
          for (let k = 0; k < CIRCLE_STEPS; k++) {
            const a = (2 * Math.PI * k) / CIRCLE_STEPS;
            pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
          }
          add(chain(pts, true));
        }
        break;
      }
      case "ARC": {
        const cx = num(first(e, 10));
        const cy = num(first(e, 20));
        const r = num(first(e, 40));
        const a0 = num(first(e, 50));
        const a1 = num(first(e, 51));
        if (cx !== null && cy !== null && r !== null && r > 0 && a0 !== null && a1 !== null) {
          counts.arc++;
          add(chain(arcPoints(cx, cy, r, a0, a1), false));
        }
        break;
      }
      case "VERTEX":
      case "SEQEND":
        break;
      default:
        counts.ignored++;
    }
    if (truncated) break;
  }
  let extent: DxfExtent | null = null;
  if (segments.length) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const s of segments) {
      x0 = Math.min(x0, s[0], s[2]);
      x1 = Math.max(x1, s[0], s[2]);
      y0 = Math.min(y0, s[1], s[3]);
      y1 = Math.max(y1, s[1], s[3]);
    }
    extent = { min: [x0, y0], max: [x1, y1] };
  }
  return {
    segments,
    extent,
    insUnits,
    metresPerUnit: insUnits !== null ? (DXF_UNIT_METRES[insUnits] ?? null) : null,
    counts,
    truncated,
  };
}

export interface DxfUnderlay {
  /**
   * In the plan's frame: the drawing's top-left corner is the origin and y grows downward, in metres when the
   * file names its unit, else in drawing units (scale it with `scaleSegments` once the person gives a length).
   */
  segments: Segment[];
  /** Width and depth in drawing units; null for an empty drawing. */
  sizeUnits: [number, number] | null;
  /** Width and depth in metres, when the file names its unit; else null (ask for a scale). */
  extentMetres: [number, number] | null;
  metresPerUnit: number | null;
  truncated: boolean;
}

/** A drawing read from DXF text, moved to the plan's frame (y down, origin at its top-left). */
export function underlayFromDxf(text: string): DxfUnderlay {
  const d = parseDxf(text);
  if (!d.extent)
    return {
      segments: [],
      sizeUnits: null,
      extentMetres: null,
      metresPerUnit: d.metresPerUnit,
      truncated: d.truncated,
    };
  const { min, max } = d.extent;
  const k = d.metresPerUnit ?? 1;
  const segments = d.segments.map((s): Segment => [
    (s[0] - min[0]) * k,
    (max[1] - s[1]) * k,
    (s[2] - min[0]) * k,
    (max[1] - s[3]) * k,
  ]);
  const w = max[0] - min[0];
  const h = max[1] - min[1];
  return {
    segments,
    sizeUnits: [w, h],
    extentMetres: d.metresPerUnit !== null ? [w * d.metresPerUnit, h * d.metresPerUnit] : null,
    metresPerUnit: d.metresPerUnit,
    truncated: d.truncated,
  };
}

/** Multiply every segment by `factor` (metres per unit, once the person has said one length). */
export const scaleSegments = (segments: Segment[], factor: number): Segment[] =>
  segments.map((s) => [s[0] * factor, s[1] * factor, s[2] * factor, s[3] * factor]);

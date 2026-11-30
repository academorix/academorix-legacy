/**
 * Pure helpers for Coach Studio drawing — stroke simplification, distance measurement,
 * and marker label generation.
 */
import type { Point } from "./surfaces";
import type { BoardContent } from "./schema";
import { distance } from "./snap";

/**
 * Ramer-Douglas-Peucker simplification: reduces a polyline by recursively removing
 * points that are within `tolerance` metres of the line segment.
 */
function rdpSimplify(points: readonly Point[], tolerance: number): Point[] {
  if (points.length <= 2) return [...points];

  // Find the point with maximum distance from the line segment
  let maxDist = 0;
  let maxIdx = 0;
  const start = points[0]!;
  const end = points[points.length - 1]!;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const d = perpendicularDist(p, start, end);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }

  // If max distance is less than tolerance, simplify to just start and end
  if (maxDist <= tolerance) {
    return [start, end];
  }

  // Recursively simplify both halves
  const left = rdpSimplify(points.slice(0, maxIdx + 1), tolerance);
  const right = rdpSimplify(points.slice(maxIdx), tolerance);

  // Merge (avoid duplicating the midpoint)
  return [...left.slice(0, -1), ...right];
}

/**
 * Perpendicular distance from point `p` to line segment `a → b`.
 */
function perpendicularDist(p: Point, a: Point, b: Point): number {
  const ab = { x: b.x - a.x, y: b.y - a.y };
  const ap = { x: p.x - a.x, y: p.y - a.y };
  const abLen = Math.hypot(ab.x, ab.y);

  if (abLen === 0) return distance(p, a);

  // Project point onto line, clamped to segment
  const t = Math.max(0, Math.min(1, (ap.x * ab.x + ap.y * ab.y) / (abLen * abLen)));
  const proj = { x: a.x + t * ab.x, y: a.y + t * ab.y };

  return distance(p, proj);
}

/**
 * Simplifies a stroke to at most `maxPoints` using Ramer-Douglas-Peucker.
 * Starts with a tolerance of 0.2 m and doubles it until the result fits.
 * First and last points are always kept.
 * Fewer than 2 input points are returned unchanged.
 */
export function simplifyStroke(points: readonly Point[], maxPoints = 20): Point[] {
  if (points.length <= 2) return [...points];
  if (points.length <= maxPoints) return [...points];

  let tolerance = 0.2;
  let simplified = rdpSimplify(points, tolerance);

  while (simplified.length > maxPoints && tolerance < 100) {
    tolerance *= 2;
    simplified = rdpSimplify(points, tolerance);
  }

  return simplified;
}

/**
 * Converts a stroke to arrow points: simplify, flatten to [x0, y0, x1, y1, ...].
 * Guarantees at least 4 numbers by duplicating a lone point offset by 0.1 m.
 */
export function strokeToArrowPoints(points: readonly Point[]): number[] {
  if (points.length === 0) return [0, 0, 0.1, 0];
  if (points.length === 1) {
    const p = points[0]!;
    return [p.x, p.y, p.x + 0.1, p.y];
  }

  const simplified = simplifyStroke(points, 20);
  const flat: number[] = [];
  for (const p of simplified) {
    flat.push(p.x, p.y);
  }

  // Guarantee at least 4 numbers (minimum for arrow schema)
  if (flat.length < 4) {
    flat.push(flat[0]! + 0.1, flat[1]!);
  }

  return flat;
}

/**
 * Euclidean distance in metres between two points on the surface.
 * Coordinates are already in metres, so this is a direct calculation.
 * Result is rounded to 2 decimal places.
 */
export function measureMetres(a: Point, b: Point): number {
  const d = distance(a, b);
  return Math.round(d * 100) / 100;
}

/**
 * Formats a distance in metres with one decimal place: "12.3 m".
 */
export function formatMetres(m: number): string {
  return `${m.toFixed(1)} m`;
}

/**
 * Finds the smallest unused positive integer marker label, or the smallest
 * unused letter (A-Z, then AA-ZZ, then AAA-ZZZ). Numbers wrap to the smallest
 * unused after 99.
 */
export function nextMarkerLabel(b: BoardContent, kind: "number" | "letter"): string {
  const markers = b.notes.filter((n) => n.style === "marker").map((n) => n.text);
  const used = new Set(markers);

  if (kind === "number") {
    // Smallest unused positive integer, up to 99, then wrap
    for (let i = 1; i <= 99; i++) {
      const label = String(i);
      if (!used.has(label)) return label;
    }
    // All 1-99 are used, find the smallest unused again (wrap)
    for (let i = 1; i <= 99; i++) {
      const label = String(i);
      if (!used.has(label)) return label;
    }
    return "1"; // Fallback if all are taken
  } else {
    // Letters: A-Z, then AA-ZZ, then AAA-ZZZ (max 3 chars)
    for (let len = 1; len <= 3; len++) {
      for (let i = 0; i < Math.pow(26, len); i++) {
        const label = numberToLetters(i, len);
        if (!used.has(label)) return label;
      }
    }
    return "A"; // Fallback
  }
}

/**
 * Converts a zero-based index to letter(s): 0 → A, 1 → B, ..., 25 → Z, 26 → AA, etc.
 */
function numberToLetters(n: number, len: number): string {
  let result = "";
  for (let i = 0; i < len; i++) {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26);
  }
  return result;
}

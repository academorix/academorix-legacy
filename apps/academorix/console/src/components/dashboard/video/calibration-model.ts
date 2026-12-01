// Academorix file contract:
// Purpose: the pure rules of the pitch calibration screen: which landmarks are marked and still to mark, whether enough are marked, and whether they all lie on one line (which no pitch calibration can use).
// Boundary: no React, no network; landmarks are positions on the pitch in metres (from the server), marks are shares of the video picture; only the pitch positions are checked here, the server judges the save.
// Runtime: browser
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

/** The shared rule's words for marks that cannot fix the pitch (`checkVideoCalibration`). */
export const NOT_ON_ONE_LINE = "Pick landmarks that are not on one line";

export interface PitchLandmark {
  key: string;
  xM: number;
  yM: number;
}

export interface Mark {
  landmark: string;
}

/** True when every point lies on one straight line (within `tolerance` metres) or there are fewer than three. */
export function allOnOneLine(
  points: readonly { x: number; y: number }[],
  tolerance = 0.01,
): boolean {
  if (points.length < 3) return true;
  const a = points[0]!;
  // The farthest point from the first gives the line's direction.
  let b = points[1]!;
  let far = 0;
  for (const p of points.slice(1)) {
    const d = Math.hypot(p.x - a.x, p.y - a.y);
    if (d > far) {
      far = d;
      b = p;
    }
  }
  if (far === 0) return true;
  for (const p of points) {
    // Distance of p from the line a-b.
    const dist = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / far;
    if (dist > tolerance) return false;
  }
  return true;
}

export interface CalibrationStatus {
  /** How many landmarks the pitch has, and how many are marked. */
  total: number;
  marked: number;
  /** How many more are needed to reach the minimum (0 once there). */
  needed: number;
  /** The marked landmarks all lie on one line: they cannot fix the pitch. */
  onOneLine: boolean;
  /** Enough landmarks and not on one line: the calibration can be saved. */
  enough: boolean;
}

/** Where the coach stands: marked against the minimum, and the "not on one line" check. */
export function calibrationStatus(
  marks: readonly Mark[],
  landmarks: readonly PitchLandmark[],
  minPoints: number,
  /** The shared rule's answer (`checkVideoCalibration`), the server's own: null = usable. */
  serverReason?: string | null,
): CalibrationStatus {
  const byKey = new Map(landmarks.map((l) => [l.key, l]));
  const pitchPoints = marks
    .map((m) => byKey.get(m.landmark))
    .filter((l): l is PitchLandmark => !!l)
    .map((l) => ({ x: l.xM, y: l.yM }));
  const marked = pitchPoints.length;
  // With the shared rule's answer the screen is exactly as strict as the server (no three of four
  // on one line, in the picture or on the pitch); without it only the simple pitch check runs.
  const onOneLine =
    serverReason !== undefined
      ? serverReason === NOT_ON_ONE_LINE
      : marked >= 3 && allOnOneLine(pitchPoints);
  const usable = serverReason !== undefined ? serverReason === null : !onOneLine;
  return {
    total: landmarks.length,
    marked,
    needed: Math.max(0, minPoints - marked),
    onOneLine,
    enough: marked >= minPoints && usable,
  };
}

/** The landmark list in pitch order for the screen: marked ones first (in the order marked), then the rest. */
export function splitLandmarks<T extends PitchLandmark>(
  landmarks: readonly T[],
  marks: readonly Mark[],
): { marked: { landmark: T; number: number }[]; free: T[] } {
  const byKey = new Map(landmarks.map((l) => [l.key, l]));
  const marked = marks
    .map((m, i) => ({ landmark: byKey.get(m.landmark), number: i + 1 }))
    .filter((x): x is { landmark: T; number: number } => !!x.landmark);
  const taken = new Set(marks.map((m) => m.landmark));
  return { marked, free: landmarks.filter((l) => !taken.has(l.key)) };
}

export interface MarkPoint extends Mark {
  /** Where the mark is in the picture, as shares of the frame (0..1). */
  u: number;
  v: number;
}

export interface MarkFit {
  /** How far each mark lands from its landmark when the marks are fitted together, in metres. */
  gaps: { landmark: string; metres: number }[];
  biggestM: number;
  typicalM: number;
  /** Straight pitch lines (every `gridM` metres) as pairs of points in the picture, as shares of the frame. */
  grid: { from: [number, number]; to: [number, number] }[];
  /** Every gap is under `FIT_OK_M`: distances and speeds can be shared. */
  fits: boolean;
}

/** A gap under this many metres is fine; a bigger one means a mark was placed a little off. */
export const FIT_OK_M = 1;

type M3 = [number, number, number, number, number, number, number, number, number];

/** The plane map taking `from` points to `to` points (DLT, least squares), or null when it is not defined. */
function homography(
  from: readonly (readonly [number, number])[],
  to: readonly (readonly [number, number])[],
): M3 | null {
  // Normal equations of the eight unknowns (h33 = 1), solved by Gaussian elimination.
  const A = Array.from({ length: 8 }, () => Array.from({ length: 9 }, () => 0));
  const add = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) A[i]![j]! += row[i]! * row[j]!;
      A[i]![8]! += row[i]! * rhs;
    }
  };
  from.forEach(([x, y], i) => {
    const [u, v] = to[i]!;
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u);
    add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    if (Math.abs(A[p]![c]!) < 1e-12) return null;
    [A[c], A[p]] = [A[p]!, A[c]!];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r]![c]! / A[c]![c]!;
      for (let k = c; k < 9; k++) A[r]![k]! -= f * A[c]![k]!;
    }
  }
  const h = A.map((row, i) => row[8]! / row[i]!);
  return [...h, 1] as M3;
}

function apply(h: M3, x: number, y: number): [number, number] | null {
  const w = h[6] * x + h[7] * y + h[8];
  if (Math.abs(w) < 1e-9) return null;
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/**
 * The check tab's numbers: the marks fitted to the pitch, the gap of each mark in metres, and the
 * pitch's grid drawn into the picture. Pure geometry on what is on the screen; nothing is stored.
 * Null with fewer than four marks or marks that cannot fix the pitch.
 */
export function fitMarks(
  marks: readonly MarkPoint[],
  landmarks: readonly PitchLandmark[],
  pitch: { lengthM: number; widthM: number },
  gridM = 10,
): MarkFit | null {
  const byKey = new Map(landmarks.map((l) => [l.key, l]));
  const used = marks.filter((m) => byKey.has(m.landmark));
  if (used.length < 4) return null;
  const image = used.map((m) => [m.u, m.v] as const);
  const onPitch = used.map((m) => [byKey.get(m.landmark)!.xM, byKey.get(m.landmark)!.yM] as const);
  const toPitch = homography(image, onPitch);
  const toImage = homography(onPitch, image);
  if (!toPitch || !toImage) return null;
  const gaps = used.map((m, i) => {
    const at = apply(toPitch, m.u, m.v);
    const [px, py] = onPitch[i]!;
    return { landmark: m.landmark, metres: at ? Math.hypot(at[0] - px, at[1] - py) : Infinity };
  });
  const metres = gaps.map((g) => g.metres);
  const biggestM = Math.max(...metres);
  const typicalM = metres.reduce((a, b) => a + b, 0) / metres.length;
  const grid: MarkFit["grid"] = [];
  const line = (a: [number, number], b: [number, number]) => {
    const from = apply(toImage, ...a);
    const to = apply(toImage, ...b);
    if (from && to) grid.push({ from, to });
  };
  // Every `gridM` metres, and the far edge of the pitch when it is not a multiple.
  const steps = (max: number) => {
    const at: number[] = [];
    for (let v = 0; v <= max + 1e-9; v += gridM) at.push(v);
    if (max - at[at.length - 1]! > 1e-9) at.push(max);
    return at;
  };
  for (const x of steps(pitch.lengthM)) line([x, 0], [x, pitch.widthM]);
  for (const y of steps(pitch.widthM)) line([0, y], [pitch.lengthM, y]);
  return { gaps, biggestM, typicalM, grid, fits: Number.isFinite(biggestM) && biggestM < FIT_OK_M };
}

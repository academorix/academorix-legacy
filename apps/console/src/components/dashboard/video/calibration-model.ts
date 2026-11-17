// Academorix file contract:
// Purpose: the pure rules of the pitch calibration screen: which landmarks are marked and still to mark, whether enough are marked, and whether they all lie on one line (which no pitch calibration can use).
// Boundary: no React, no network; landmarks are positions on the pitch in metres (from the server), marks are shares of the video picture; only the pitch positions are checked here, the server judges the save.
// Runtime: browser
// Governing contract: docs/adr/0041-video-analysis-pipeline.md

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

import type { CheckResult, CheckTopic } from "./checks";
import type { VenueModel } from "./model";

/*
 * Pins on the plan (row 9 of the venue requirements: "an issue pinned to its spot"): a failed or doubtful check pins itself
 * to the space it is about, at the middle of the space. Pure: the console draws them over the Plan and the 3D scene, the
 * engine never stores them. Only places and fixed words: a pin carries the check's own message (about a space, never about a
 * person) and no field for anyone. A pin from a reported issue (the operations work, a later piece) uses the same shape with
 * `source: "issue"`.
 */

export type PinLevel = "warn" | "fail";

export interface VenuePin {
  /** Stable for the same check on the same space, so a screen keeps its selection between redraws. */
  id: string;
  source: "check" | "issue";
  topic: CheckTopic | "issue";
  level: PinLevel;
  spaceId: string;
  /** The middle of the space on the plan (metres, the model's own frame, rotation ignored: a pin sits at the centre). */
  x: number;
  y: number;
  /** The building level it is on (null outdoors). */
  levelIndex: number | null;
  /** The check's own words (about a place, never a person). */
  message: string;
}

/**
 * The pins for a set of check results: one for each `warn` or `fail` that names a space the model has. A result with no
 * space (a whole-venue check) or a space that is not in the model gets no pin (it stays in the checks list); `pass` and
 * `info` never pin. A fail comes before a warn, then by space and topic, so the order is the same every time.
 */
export function checkPins(model: VenueModel, results: readonly CheckResult[]): VenuePin[] {
  const spaces = new Map(model.spaces.map((s) => [s.id, s]));
  const pins: VenuePin[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    if (r.level !== "warn" && r.level !== "fail") continue;
    if (!r.spaceId) continue;
    const s = spaces.get(r.spaceId);
    if (!s) continue;
    const id = `check:${r.topic}:${s.id}`;
    // two results of one topic on one space (two overlaps) make ONE pin: the worse level, the first message
    const prior = seen.has(id) ? pins.find((p) => p.id === id) : undefined;
    if (prior) {
      if (r.level === "fail") prior.level = "fail";
      continue;
    }
    seen.add(id);
    const [x, y, w, d] = s.rect;
    pins.push({
      id,
      source: "check",
      topic: r.topic,
      level: r.level,
      spaceId: s.id,
      x: x + w / 2,
      y: y + d / 2,
      levelIndex: s.level,
      message: r.message,
    });
  }
  return pins.sort(
    (a, b) =>
      Number(b.level === "fail") - Number(a.level === "fail") ||
      a.spaceId.localeCompare(b.spaceId) ||
      a.topic.localeCompare(b.topic),
  );
}

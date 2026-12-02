import type { Space, Vec2, VenueModel } from "./model";
import { holdsContact } from "../planning/privacy";

/*
 * Camera planning on the venue plan (LV13, ACA-1499): where a camera would go, which way it would look, how wide it
 * would see and which space of the plan (a pitch, a court, a pool) it is meant for. Planning only: nothing records,
 * nothing connects and no picture is ever taken. Pure, no clock, no network.
 *
 * Geometry, in the venue model's plan frame (metres; x grows to the right, y grows down the page). A camera stands at
 * `at`, `heightM` above the ground, turned `headingDeg` clockwise from the plan's up and tilted `tiltDeg` down from
 * level; `lensDeg` is the lens's horizontal angle of view. The picture is taken as 16:9, so the vertical angle follows
 * from the horizontal one. A point on the ground is in view when it falls inside that pinhole view and is no farther
 * than `CAMERA_REACH_M`. Walls, buildings, trees and people in the way are not modelled: the figure is the most a
 * camera there could see, a planning aid, never a promise.
 *
 * A planned camera holds places and numbers only: a name the academy gives it ("Pitch 1 north"), the space id, the
 * placement, how its picture would travel once it is real (`feed`) and an optional note on what it is mounted on. Both
 * texts refuse an email address or a phone number, as every place name does (D7).
 */

/** The figures and texts a planned camera may hold. */
export const CAMERA_LIMITS: {
  readonly perVenue: number;
  readonly name: number;
  readonly mountedOn: number;
  readonly heightM: { readonly min: number; readonly max: number };
  readonly tiltDeg: { readonly min: number; readonly max: number };
  readonly lensDeg: { readonly min: number; readonly max: number };
} = {
  perVenue: 60,
  name: 60,
  mountedOn: 160,
  heightM: { min: 0.5, max: 40 },
  tiltDeg: { min: 0, max: 90 },
  lensDeg: { min: 20, max: 170 },
};

/** The farthest ground a planned camera is counted as seeing, metres. */
export const CAMERA_REACH_M = 150;

/** Sample points per side of a space when its coverage is measured (24 x 24 = 576 points). */
export const COVERAGE_GRID = 24;

/** The picture's height over its width (16:9). */
const ASPECT = 9 / 16;

/** How the picture would travel once the camera is real: to the venue's recorder, its own stream, or a phone. */
export type CameraFeed = "recorder" | "own_stream" | "phone";
export const CAMERA_FEEDS: readonly CameraFeed[] = ["recorder", "own_stream", "phone"];
export const isCameraFeed = (v: string): v is CameraFeed => CAMERA_FEEDS.some((f) => f === v);

/** Where a planned camera stands and how it looks. */
export interface CameraPlacement {
  /** Plan metres: [from the plan's left edge, from its top edge]. */
  at: Vec2;
  heightM: number;
  tiltDeg: number;
  /** Degrees clockwise from the plan's up, 0 or more and below 360. */
  headingDeg: number;
  /** The lens's horizontal angle of view, degrees. */
  lensDeg: number;
}

/** A planned camera as a person enters it. */
export interface PlannedCameraInput extends CameraPlacement {
  name: string;
  /** The plan's space id the camera is meant for. */
  spaceId: string;
  feed: string;
  /** What it is mounted on ("North fence post"), or null. */
  mountedOn: string | null;
}

/** A planned camera with its id, as the coverage figures take it. */
export interface PlannedCamera extends CameraPlacement {
  id: string;
  spaceId: string;
}

export type CameraProblem =
  | "name_empty"
  | "name_too_long"
  | "name_has_contact"
  | "note_too_long"
  | "note_has_contact"
  | "feed_unknown"
  | "number_invalid"
  | "outside_plot"
  | "space_unknown";

export type CompassPoint = "N" | "NE" | "E" | "SE" | "S" | "SW" | "W" | "NW";
const COMPASS: readonly CompassPoint[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

const rad = (d: number) => (d * Math.PI) / 180;
const within = (v: number, r: { readonly min: number; readonly max: number }) =>
  Number.isFinite(v) && v >= r.min && v <= r.max;
const round = (v: number, step: number) => Math.round(v / step) * step;
/** Rounding to a step leaves float noise (0.30000000000000004): keep the decimals the step has. */
const tidy = (v: number, decimals: number) => Number(v.toFixed(decimals));

/** The placement's figures are numbers in their ranges (the heading 0 or more and below 360). */
export function placementValid(c: CameraPlacement): boolean {
  return (
    Number.isFinite(c.at[0]) &&
    Number.isFinite(c.at[1]) &&
    within(c.heightM, CAMERA_LIMITS.heightM) &&
    within(c.tiltDeg, CAMERA_LIMITS.tiltDeg) &&
    within(c.lensDeg, CAMERA_LIMITS.lensDeg) &&
    Number.isFinite(c.headingDeg) &&
    c.headingDeg >= 0 &&
    c.headingDeg < 360
  );
}

/** The spot is on the plan's drawing (the plot's size; a camera on a boundary fence counts). */
export function placementOnPlot(model: Pick<VenueModel, "plot">, at: Vec2): boolean {
  const [w, d] = model.plot.size;
  return at[0] >= 0 && at[0] <= w && at[1] >= 0 && at[1] <= d;
}

/**
 * The problem with a planned camera against the published model, or null when it is fine: a name (1 to 60 characters,
 * no email address or phone number), an optional note on what it is mounted on (at most 160, the same rule), a known
 * feed, the figures in their ranges, a spot on the plan and a space the plan has.
 */
export function cameraProblem(model: VenueModel, c: PlannedCameraInput): CameraProblem | null {
  const name = c.name.trim();
  if (!name) return "name_empty";
  if (name.length > CAMERA_LIMITS.name) return "name_too_long";
  if (holdsContact(name)) return "name_has_contact";
  if (c.mountedOn !== null) {
    const note = c.mountedOn.trim();
    if (note.length > CAMERA_LIMITS.mountedOn) return "note_too_long";
    if (holdsContact(note)) return "note_has_contact";
  }
  if (!isCameraFeed(c.feed)) return "feed_unknown";
  if (!placementValid(c)) return "number_invalid";
  if (!placementOnPlot(model, c.at)) return "outside_plot";
  if (!model.spaces.some((s) => s.id === c.spaceId)) return "space_unknown";
  return null;
}

/**
 * The placement as it is kept: metres to the centimetre, degrees to a tenth (a heading that rounds up to 360 is 0).
 * Rounding moves a figure by at most half a step, so a valid placement stays valid, except a spot on the plot's very
 * edge, which the caller checks again.
 */
export function roundPlacement(c: CameraPlacement): CameraPlacement {
  const heading = tidy(round(c.headingDeg, 0.1), 1);
  return {
    at: [tidy(round(c.at[0], 0.01), 2), tidy(round(c.at[1], 0.01), 2)],
    heightM: tidy(round(c.heightM, 0.01), 2),
    tiltDeg: tidy(round(c.tiltDeg, 0.1), 1),
    headingDeg: heading >= 360 ? 0 : heading,
    lensDeg: tidy(round(c.lensDeg, 0.1), 1),
  };
}

/** The tangent of half the vertical angle of view (16:9 picture). */
const halfVerticalTan = (lensDeg: number) => Math.tan(rad(lensDeg / 2)) * ASPECT;

/** Whether a ground point (plan metres) is in the camera's view. */
export function cameraSees(c: CameraPlacement, p: Vec2): boolean {
  const dx = p[0] - c.at[0];
  const dy = p[1] - c.at[1];
  if (Math.hypot(dx, dy) > CAMERA_REACH_M) return false;
  const h = rad(c.headingDeg);
  // Heading 0 looks up the page (-y), 90 to the right (+x): the frame turns clockwise as the plan's y grows down.
  const ahead = dx * Math.sin(h) - dy * Math.cos(h);
  const side = dx * Math.cos(h) + dy * Math.sin(h);
  const t = rad(c.tiltDeg);
  // The point seen from the camera, in the camera's own axes: forward (along its centre line), right and up.
  const forward = ahead * Math.cos(t) + c.heightM * Math.sin(t);
  if (forward <= 0) return false;
  const up = ahead * Math.sin(t) - c.heightM * Math.cos(t);
  const halfH = Math.tan(rad(c.lensDeg / 2));
  const halfV = halfVerticalTan(c.lensDeg);
  const slack = 1e-9;
  return Math.abs(side) <= forward * halfH + slack && Math.abs(up) <= forward * halfV + slack;
}

/**
 * How far along its centre line the camera sees the ground: from `nearM` (the foot of the picture) to `farM` (its top
 * edge, or `CAMERA_REACH_M` when the top edge looks at or above the horizon). Metres to the centimetre.
 */
export function cameraReach(c: CameraPlacement): { nearM: number; farM: number } {
  const t = rad(c.tiltDeg);
  const v = Math.atan(halfVerticalTan(c.lensDeg));
  const steepest = t + v;
  const shallowest = t - v;
  const near = steepest >= Math.PI / 2 ? 0 : c.heightM / Math.tan(steepest);
  const far =
    shallowest <= 0 ? CAMERA_REACH_M : Math.min(CAMERA_REACH_M, c.heightM / Math.tan(shallowest));
  return {
    nearM: tidy(round(Math.min(near, CAMERA_REACH_M), 0.01), 2),
    farM: tidy(round(far, 0.01), 2),
  };
}

/** The compass bearing the camera looks at (the plan's own north applied), to a tenth, and its 8-point word. */
export function cameraBearing(
  model: Pick<VenueModel, "plot">,
  headingDeg: number,
): { bearingDeg: number; point: CompassPoint } {
  const turned = (((headingDeg + model.plot.bearingDeg) % 360) + 360) % 360;
  const bearing = tidy(round(turned, 0.1), 1);
  const bearingDeg = bearing >= 360 ? 0 : bearing;
  return { bearingDeg, point: COMPASS[Math.round(bearingDeg / 45) % 8] ?? "N" };
}

/** The sample points of a space: the centres of a `COVERAGE_GRID` x `COVERAGE_GRID` grid, turned with the space. */
export function coverageSamples(s: Pick<Space, "rect" | "rotation">): Vec2[] {
  const [x, y, w, d] = s.rect;
  const cx = x + w / 2;
  const cy = y + d / 2;
  const a = rad(s.rotation);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const out: Vec2[] = [];
  for (let i = 0; i < COVERAGE_GRID; i++) {
    for (let j = 0; j < COVERAGE_GRID; j++) {
      const lx = -w / 2 + ((i + 0.5) * w) / COVERAGE_GRID;
      const ly = -d / 2 + ((j + 0.5) * d) / COVERAGE_GRID;
      out.push([cx + lx * cos - ly * sin, cy + lx * sin + ly * cos]);
    }
  }
  return out;
}

/**
 * The share of a space in view of at least one of the cameras, in whole percent rounded down: 100 only when every
 * sample point is seen, 0 with no camera.
 */
export function spaceCoverage(
  s: Pick<Space, "rect" | "rotation">,
  cameras: readonly CameraPlacement[],
): number {
  if (!cameras.length) return 0;
  const points = coverageSamples(s);
  let seen = 0;
  for (const p of points) if (cameras.some((c) => cameraSees(c, p))) seen++;
  return Math.floor((seen * 100) / points.length);
}

/** One space of the plan with the planned cameras meant for it and what they would see of it together. */
export interface SpaceCameraCoverage {
  spaceId: string;
  cameraIds: string[];
  /** Percent of the space in view of at least one of them (0 with none). */
  coverage: number;
}

/**
 * Every space of the model, in the model's order, with the planned cameras meant for it and their joint coverage. A
 * camera whose space the model no longer has is in no entry.
 */
export function planCoverage(
  model: VenueModel,
  cameras: readonly PlannedCamera[],
): SpaceCameraCoverage[] {
  return model.spaces.map((s) => {
    const mine = cameras.filter((c) => c.spaceId === s.id);
    return { spaceId: s.id, cameraIds: mine.map((c) => c.id), coverage: spaceCoverage(s, mine) };
  });
}

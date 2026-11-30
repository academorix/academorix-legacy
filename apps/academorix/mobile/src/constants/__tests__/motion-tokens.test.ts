import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  DIGIT_STAGGER_MS,
  EASE,
  KIT_MS,
  MOTION_MS,
  motionMs,
  PRESS_SCALE,
  RISE,
  SPRINGS,
} from "../motion-tokens.constant";

/* The brand motion values on native are the brand package's, pinned to tokens.css. */

const css = readFileSync(
  join(
    __dirname,
    "..",
    "..",
    "..",
    "..",
    "..",
    "..",
    "packages",
    "academorix",
    "brand",
    "assets",
    "css",
    "tokens.css",
  ),
  "utf8",
);
const token = (name: string): string => {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m?.[1]) throw new Error(`tokens.css has no --${name}`);
  return m[1].trim();
};
const ms = (name: string) => Number.parseInt(token(name), 10);
const bezier = (name: string) =>
  token(name)
    .replace(/^cubic-bezier\(|\)$/g, "")
    .split(",")
    .map((n) => Number.parseFloat(n));

describe("motion tokens", () => {
  it("durations match tokens.css", () => {
    expect(MOTION_MS.instant).toBe(ms("motion-instant"));
    expect(MOTION_MS.quick).toBe(ms("motion-quick"));
    expect(MOTION_MS.snap).toBe(ms("motion-snap"));
    expect(MOTION_MS.sprint).toBe(ms("motion-sprint"));
    expect(MOTION_MS.sweep).toBe(ms("motion-sweep"));
    expect([MOTION_MS.quick, MOTION_MS.snap, MOTION_MS.sprint, MOTION_MS.sweep]).toEqual([
      140, 200, 280, 420,
    ]);
  });

  it("easings match tokens.css", () => {
    expect([...EASE.burst]).toEqual(bezier("ease-burst"));
    expect([...EASE.drive]).toEqual(bezier("ease-drive"));
    expect([...EASE.sweep]).toEqual(bezier("ease-sweep"));
    expect([...EASE.press]).toEqual(bezier("ease-press"));
  });

  it("press scale matches tokens.css", () => {
    expect(PRESS_SCALE).toBe(Number.parseFloat(token("press-scale")));
    expect(PRESS_SCALE).toBe(0.97);
  });

  it("digits arrive 90 ms apart", () => {
    expect(DIGIT_STAGGER_MS).toBe(90);
  });

  it("names the three springs", () => {
    expect(Object.keys(SPRINGS).sort()).toEqual(["arrive", "fill", "pop"]);
    for (const s of Object.values(SPRINGS)) {
      expect(s.damping).toBeGreaterThan(0);
      expect(s.stiffness).toBeGreaterThan(0);
    }
  });

  it("keeps a screen's total stagger near 400 ms", () => {
    expect(RISE.maxStaggerMs).toBeLessThanOrEqual(420);
    expect(KIT_MS.count).toBeGreaterThan(0);
  });

  it("shows the settled state at once under reduced motion", () => {
    expect(motionMs(KIT_MS.ring, true)).toBe(0);
    expect(motionMs(KIT_MS.ring, false)).toBe(KIT_MS.ring);
  });
});

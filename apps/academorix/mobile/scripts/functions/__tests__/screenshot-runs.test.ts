import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { collectShots, hasBaselines, planRuns } from "../screenshot-runs.function.mjs";

const scratch = () => mkdtempSync(join(tmpdir(), "screenshot-runs-"));
const touch = (path: string) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "png");
};

describe("collectShots", () => {
  it("finds journey shots at any depth and leaves out Maestro's own captures", () => {
    const dir = scratch();
    touch(join(dir, "j1-02-rsvp-going.png"));
    touch(join(dir, "2026-11-30_120000", "j1-01-home.png"));
    touch(join(dir, "screenshot-❌-1732960000-(J1).png"));
    touch(join(dir, "screenshot-failed.png"));
    touch(join(dir, "report.xml"));
    touch(join(dir, "Shot With Spaces.png"));
    expect(collectShots(dir).map((s) => s.name)).toEqual(["j1-01-home", "j1-02-rsvp-going"]);
  });

  it("is empty for a run folder that does not exist", () => {
    expect(collectShots(join(scratch(), "missing"))).toEqual([]);
  });

  it("refuses two screenshots with the same name", () => {
    const dir = scratch();
    touch(join(dir, "a", "j2-01-safety-hub.png"));
    touch(join(dir, "b", "j2-01-safety-hub.png"));
    expect(() => collectShots(dir)).toThrow(/two screenshots named j2-01-safety-hub/);
  });
});

describe("hasBaselines", () => {
  it("needs at least one PNG in the folder", () => {
    const dir = scratch();
    expect(hasBaselines(join(dir, "phone-s"))).toBe(false);
    touch(join(dir, "phone-s", "masks.json"));
    expect(hasBaselines(join(dir, "phone-s"))).toBe(false);
    touch(join(dir, "phone-s", "j1-01-home.png"));
    expect(hasBaselines(join(dir, "phone-s"))).toBe(true);
  });
});

describe("planRuns", () => {
  it("plans each locale × device that ran, with its baseline folder", () => {
    const out = scratch();
    const baselinesRoot = scratch();
    touch(join(out, "en", "PHONE", "j1-01-home.png"));
    touch(join(out, "ar", "PHONE", "j6-01-home-ar.png"));
    touch(join(baselinesRoot, "phone-s", "en", "light", "j1-01-home.png"));
    const plan = planRuns({
      out,
      baselinesRoot,
      locales: ["en", "ar"],
      theme: "light",
      udids: { "phone-s": "PHONE", "tablet-l": "TABLET" },
    });
    expect(plan.map((p) => [p.device, p.locale, p.shots.length, p.hasBaselines])).toEqual([
      ["phone-s", "en", 1, true],
      ["tablet-l", "en", 0, false],
      ["phone-s", "ar", 1, false],
      ["tablet-l", "ar", 0, false],
    ]);
    expect(plan[2]?.baselines).toBe(join(baselinesRoot, "phone-s", "ar", "light"));
    expect(plan[0]?.runDir).toBe(join(out, "en", "PHONE"));
  });

  it("leaves out a device class with no simulator", () => {
    const plan = planRuns({
      out: scratch(),
      baselinesRoot: scratch(),
      locales: ["en"],
      theme: "dark",
      udids: { "phone-s": "PHONE" },
    });
    expect(plan.map((p) => `${p.device}/${p.locale}/${p.theme}`)).toEqual(["phone-s/en/dark"]);
  });
});

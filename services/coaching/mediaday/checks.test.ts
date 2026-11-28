import { describe, expect, it } from "vitest";

import {
  ageOnDay,
  checkPortrait,
  fakePortraitAnalyser,
  isAllowedAnalyser,
  PORTRAIT_CHECK_DEFAULTS,
  PORTRAIT_CHECK_SETTING_KEYS,
  portraitCheckRecord,
  portraitLimits,
} from "./checks";

/* MD-4 (ACA-1099): the likeness, age and kit checks are pure and fail closed. */

const good = { likeness: 0.95, looksYears: 10, kitMatch: 0.9 };

describe("checkPortrait", () => {
  it("passes a clean portrait with no flags", () => {
    expect(checkPortrait(good, 10)).toEqual({ verdict: "pass", flags: [] });
  });

  it("refuses a face that is no longer the athlete's", () => {
    expect(checkPortrait({ ...good, likeness: 0.6 }, 10)).toEqual({
      verdict: "refuse",
      reasons: ["likeness_low"],
      failed: ["likeness"],
    });
  });

  it("refuses a portrait that looks the wrong age", () => {
    expect(checkPortrait({ ...good, looksYears: 14 }, 10)).toEqual({
      verdict: "refuse",
      reasons: ["age_off"],
      failed: ["age"],
    });
  });

  it("refuses a minor who looks an adult, even inside the tolerance", () => {
    const r = checkPortrait({ ...good, looksYears: 18 }, 17, {
      ...PORTRAIT_CHECK_DEFAULTS,
      ageToleranceYears: 5,
    });
    expect(r).toEqual({ verdict: "refuse", reasons: ["looks_adult"], failed: ["age"] });
  });

  it("lets an adult look an adult", () => {
    expect(checkPortrait({ ...good, looksYears: 21 }, 20).verdict).toBe("pass");
  });

  it("refuses a kit that is not the real kit", () => {
    expect(checkPortrait({ ...good, kitMatch: 0.3 }, 10)).toEqual({
      verdict: "refuse",
      reasons: ["kit_mismatch"],
      failed: ["kit"],
    });
  });

  it("collects every failed check once", () => {
    const r = checkPortrait({ likeness: 0.1, looksYears: 30, kitMatch: 0.1 }, 10);
    expect(r).toEqual({
      verdict: "refuse",
      reasons: ["likeness_low", "looks_adult", "age_off", "kit_mismatch"],
      failed: ["likeness", "age", "kit"],
    });
  });

  it("fails closed: a missing, NaN or out-of-range measure is unmeasured, never a pass", () => {
    for (const bad of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -0.1, 1.5]) {
      expect(checkPortrait({ ...good, likeness: bad }, 10)).toEqual({
        verdict: "refuse",
        reasons: ["unmeasured"],
        failed: ["likeness"],
      });
      expect(checkPortrait({ ...good, kitMatch: bad }, 10).verdict).toBe("refuse");
    }
    expect(checkPortrait({ ...good, looksYears: null }, 10)).toEqual({
      verdict: "refuse",
      reasons: ["unmeasured"],
      failed: ["age"],
    });
    expect(checkPortrait(good, Number.NaN).verdict).toBe("refuse");
    expect(checkPortrait(good, null).verdict).toBe("refuse");
  });

  it("a score just above its limit passes but is flagged for the reviewer", () => {
    const r = checkPortrait({ ...good, likeness: 0.82, kitMatch: 0.72 }, 10);
    expect(r).toEqual({ verdict: "pass", flags: ["likeness_borderline", "kit_borderline"] });
  });

  it("an age near the tolerance edge passes flagged", () => {
    expect(checkPortrait({ ...good, looksYears: 11.8 }, 10)).toEqual({
      verdict: "pass",
      flags: ["age_borderline"],
    });
  });

  it("an out-of-bounds limit can never loosen a check", () => {
    const r = checkPortrait({ ...good, likeness: 0.2 }, 10, { likenessMin: 0.1 });
    expect(r.verdict).toBe("refuse");
    const k = checkPortrait({ ...good, kitMatch: 0.5 }, 10, { kitMatchMin: 0 });
    expect(k.verdict).toBe("refuse");
  });
});

describe("portraitLimits", () => {
  it("falls back to the defaults for a bad number, never to no limit", () => {
    expect(portraitLimits({ likenessMin: 0 })).toEqual(PORTRAIT_CHECK_DEFAULTS);
    expect(portraitLimits({ likenessMin: Number.NaN, kitMatchMin: 2 })).toEqual(
      PORTRAIT_CHECK_DEFAULTS,
    );
    expect(portraitLimits({ ageToleranceYears: -1 }).ageToleranceYears).toBe(2);
    expect(portraitLimits({ ageToleranceYears: 11 }).ageToleranceYears).toBe(2);
    expect(portraitLimits({ reviewMargin: 0.5 }).reviewMargin).toBe(0.05);
  });

  it("uses a stored value inside its bounds", () => {
    expect(portraitLimits({ likenessMin: 0.9, ageToleranceYears: 3 })).toEqual({
      ...PORTRAIT_CHECK_DEFAULTS,
      likenessMin: 0.9,
      ageToleranceYears: 3,
    });
  });

  it("names the setting keys of its four limits", () => {
    expect(Object.values(PORTRAIT_CHECK_SETTING_KEYS).sort()).toEqual([
      "mediaday.checks.ageToleranceYears",
      "mediaday.checks.kitMatchMin",
      "mediaday.checks.likenessMin",
      "mediaday.checks.reviewMargin",
    ]);
  });
});

describe("ageOnDay", () => {
  const day = new Date("2026-11-28T09:00:00Z");
  it("counts whole years and the birthday itself", () => {
    expect(ageOnDay("2016-11-28", day)).toBe(10);
    expect(ageOnDay("2016-11-29", day)).toBe(9);
    expect(ageOnDay("2008-11-28", day)).toBe(18);
  });
  it("gives null for a missing, malformed, impossible or future date", () => {
    for (const bad of [null, undefined, "", "28/11/2016", "2016-02-30", "2027-01-01"]) {
      expect(ageOnDay(bad, day)).toBeNull();
    }
  });
});

describe("fakePortraitAnalyser", () => {
  const asset = (s: string) => ({ mime: "image/png", bytes: new TextEncoder().encode(s) });
  const ref = asset("ref");

  it("measures a normal fake portrait as a clean pass at the athlete's age", async () => {
    const m = await fakePortraitAnalyser().measure({
      portrait: asset("png:fake-portrait-3-1"),
      reference: ref,
      kit: [ref],
      fakeAthleteYears: 15,
    });
    expect(m).toEqual({ likeness: 0.95, looksYears: 15, kitMatch: 0.9 });
    expect(checkPortrait(m, 15).verdict).toBe("pass");
  });

  it("fails closed when it is not told the age", async () => {
    const m = await fakePortraitAnalyser().measure({
      portrait: asset("png:fake"),
      reference: ref,
      kit: [ref],
    });
    expect(checkPortrait(m, 15)).toMatchObject({ verdict: "refuse", failed: ["age"] });
  });

  it("measures a portrait that says it mismatches as written, and it is refused", async () => {
    const m = await fakePortraitAnalyser().measure({
      portrait: asset("mismatch:0.5:25:0.2"),
      reference: ref,
      kit: [ref],
      fakeAthleteYears: 10,
    });
    expect(m).toEqual({ likeness: 0.5, looksYears: 25, kitMatch: 0.2 });
    expect(checkPortrait(m, 10).verdict).toBe("refuse");
  });

  it("only the fake analyser is allowed", () => {
    expect(isAllowedAnalyser("fake")).toBe(true);
    expect(isAllowedAnalyser("vendor-x")).toBe(false);
  });
});

describe("portraitCheckRecord", () => {
  it("keeps words only: check names and reasons, or the flags of a pass", () => {
    expect(portraitCheckRecord({ verdict: "pass", flags: [] })).toEqual({
      verdict: "pass",
      words: [],
    });
    expect(
      portraitCheckRecord({ verdict: "refuse", reasons: ["kit_mismatch"], failed: ["kit"] }),
    ).toEqual({ verdict: "refuse", words: ["check:kit", "kit_mismatch"] });
  });
});

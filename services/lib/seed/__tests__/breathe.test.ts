import { describe, expect, it } from "vitest";

import { breathe, breatheSkipped, SKIP_BREATHE_VARIABLE } from "../breathe";

describe("the CI switch that skips breathe()", () => {
  it("is off when the variable is absent or anything but 1, in every environment", () => {
    for (const cloud of ["local", "aws", "gcp", "azure", "encore"]) {
      expect(breatheSkipped({}, cloud)).toBe(false);
      expect(breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "0" }, cloud)).toBe(false);
      expect(breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "true" }, cloud)).toBe(false);
      expect(breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "" }, cloud)).toBe(false);
    }
  });

  it("is on with the variable set to 1 in a local environment", () => {
    expect(breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "1" }, "local")).toBe(true);
  });

  it("is REFUSED (throws) when the variable is set to 1 and Encore reports a cloud environment: fail closed", () => {
    for (const cloud of ["aws", "gcp", "azure", "encore"]) {
      expect(() => breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "1" }, cloud)).toThrow(/refused/);
      expect(() => breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "1" }, cloud)).toThrow(cloud);
    }
  });

  it("an unknown or empty cloud name is not local, so it is refused too", () => {
    expect(() => breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "1" }, "")).toThrow(/refused/);
    expect(() => breatheSkipped({ [SKIP_BREATHE_VARIABLE]: "1" }, "somewhere")).toThrow(/refused/);
  });

  it("breathe() keeps its pause and its garbage collection when the switch is off (the default here)", async () => {
    const saved = process.env[SKIP_BREATHE_VARIABLE];
    delete process.env[SKIP_BREATHE_VARIABLE];
    try {
      const t0 = Date.now();
      await breathe(60);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(50);
    } finally {
      if (saved !== undefined) process.env[SKIP_BREATHE_VARIABLE] = saved;
    }
  });
});

import { describe, expect, it } from "vitest";

import {
  assertPortraitMarked,
  isPortraitMarked,
  PORTRAIT_MARK_LABEL_KEY,
  portraitProvenance,
} from "./mediaday-mark";

/* MD-6: every portrait carries the AI-made mark; the provenance holds no personal data. */

const job = {
  method: "studio-v1",
  provider: "fake",
  status: "succeeded",
  finishedAt: new Date("2026-11-20T12:00:00.000Z"),
};

describe("portraitProvenance", () => {
  it("always says AI-made, with the method, the provider and when it was made", () => {
    expect(portraitProvenance(job)).toEqual({
      aiMade: true,
      labelKey: PORTRAIT_MARK_LABEL_KEY,
      method: "studio-v1",
      provider: "fake",
      madeAt: "2026-11-20T12:00:00.000Z",
    });
  });

  it("takes an ISO string for when it finished", () => {
    expect(portraitProvenance({ ...job, finishedAt: "2026-11-20T12:00:00.000Z" }).madeAt).toBe(
      "2026-11-20T12:00:00.000Z",
    );
  });

  it("a portrait that does not exist yet still carries the mark, with no time", () => {
    for (const status of ["queued", "running", "failed", "cancelled"])
      expect(portraitProvenance({ ...job, status, finishedAt: null })).toMatchObject({
        aiMade: true,
        labelKey: PORTRAIT_MARK_LABEL_KEY,
        madeAt: null,
      });
    expect(portraitProvenance({ ...job, status: "failed" }).madeAt).toBeNull();
  });

  it("holds only the method, the provider and a time: no name, file or id", () => {
    expect(Object.keys(portraitProvenance(job)).sort()).toEqual([
      "aiMade",
      "labelKey",
      "madeAt",
      "method",
      "provider",
    ]);
  });
});

describe("isPortraitMarked / assertPortraitMarked", () => {
  it("passes a view with the mark", () => {
    const view = { mark: portraitProvenance(job) };
    expect(isPortraitMarked(view)).toBe(true);
    expect(() => assertPortraitMarked(view)).not.toThrow();
  });

  it("refuses a view with no mark, a false one or another label", () => {
    const bad = [
      {},
      { mark: null },
      { mark: { aiMade: false as never, labelKey: PORTRAIT_MARK_LABEL_KEY } },
      { mark: { aiMade: true as const, labelKey: "other" as never } },
    ];
    for (const view of bad) {
      expect(isPortraitMarked(view)).toBe(false);
      expect(() => assertPortraitMarked(view)).toThrow();
    }
  });
});

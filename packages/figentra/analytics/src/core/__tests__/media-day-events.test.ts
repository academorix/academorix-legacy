import { describe, expect, it } from "vitest";

import { ACADEMORIX_EVENTS, MEDIA_DAY_PORTRAIT_STEPS } from "../events";

const MEDIA_DAY_EVENTS = Object.entries(ACADEMORIX_EVENTS).filter(([name]) =>
  name.startsWith("media_day_"),
);

describe("Media day analytics events (MD-14)", () => {
  it("declares the portrait, page and mark events", () => {
    expect(MEDIA_DAY_EVENTS.map(([name]) => name).sort()).toEqual([
      "media_day_mark_opened",
      "media_day_opened",
      "media_day_portrait",
    ]);
  });

  it("lists every portrait step once", () => {
    expect(new Set(MEDIA_DAY_PORTRAIT_STEPS).size).toBe(MEDIA_DAY_PORTRAIT_STEPS.length);
    expect(ACADEMORIX_EVENTS.media_day_portrait.step.values).toEqual(MEDIA_DAY_PORTRAIT_STEPS);
  });

  it("carries coded values only: no id, label or path that could point at a child", () => {
    for (const [, spec] of MEDIA_DAY_EVENTS)
      for (const prop of Object.values(spec)) expect(prop.type).toBe("enum");
  });
});

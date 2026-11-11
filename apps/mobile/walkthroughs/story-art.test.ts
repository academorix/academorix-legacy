import { ILLUSTRATION_NAMES } from "@academorix/brand/illustrations";
import { describe, expect, it } from "vitest";

import { STORY_ART_IDS, illustrationFor } from "./story-art";

describe("story illustrations", () => {
  it("every slide resolves to a set drawing or a stand-in icon", () => {
    for (const id of STORY_ART_IDS)
      for (let n = 1; n <= 4; n++) {
        const a = illustrationFor(`${id}.${n}`);
        if (a.kind === "art") expect(ILLUSTRATION_NAMES).toContain(a.name);
        else expect(a.icon).toBeTruthy();
      }
  });

  it("most slides use the bold set", () => {
    const all = STORY_ART_IDS.flatMap((id) => [1, 2, 3].map((n) => illustrationFor(`${id}.${n}`)));
    const art = all.filter((a) => a.kind === "art").length;
    expect(art / all.length).toBeGreaterThan(0.8);
  });

  it("an unknown story falls back to a set drawing", () => {
    expect(illustrationFor("nope.1")).toEqual({ kind: "art", name: "welcome-family" });
  });
});

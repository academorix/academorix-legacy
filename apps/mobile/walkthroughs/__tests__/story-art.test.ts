import { ILLUSTRATION_NAMES } from "@academorix/brand/illustrations";
import { describe, expect, it } from "vitest";

import { STORY_ART_IDS, illustrationFor } from "../story-art";

describe("story illustrations", () => {
  it("every slide resolves to a drawing of the brand set", () => {
    const names = STORY_ART_IDS.flatMap((id) =>
      [1, 2, 3, 4].map((n) => illustrationFor(`${id}.${n}`)),
    );
    expect(names.filter((n) => !ILLUSTRATION_NAMES.includes(n))).toEqual([]);
  });

  it("the subjects that were stand-in icons are drawings now", () => {
    expect(illustrationFor("mobile.coach.today.2")).toBe("venue");
    expect(illustrationFor("mobile.family.progress.3")).toBe("goal");
    expect(illustrationFor("mobile.family.family.2")).toBe("signed-document");
    expect(illustrationFor("mobile.family.family.3")).toBe("access-log");
    expect(illustrationFor("mobile.athlete.home.2")).toBe("news-feed");
  });

  it("an unknown story falls back to a set drawing", () => {
    expect(illustrationFor("nope.1")).toBe("welcome-family");
  });
});

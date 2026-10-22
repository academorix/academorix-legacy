import { describe, expect, it } from "vitest";

import {
  latestRelease,
  RELEASE_NOTES,
  WHATS_NEW_ID,
  whatsNewDue,
  type ReleaseNote,
} from "./whats-new";

const note = (release: number, console = 1, mobile = 1): ReleaseNote => ({
  release,
  version: `1.${release}.0`,
  date: "2026-10-19",
  items: {
    console: Array.from({ length: console }, () => ({ title: "t", body: "b" })),
    mobile: Array.from({ length: mobile }, () => ({ title: "t", body: "b" })),
  },
});
const at = "2026-10-19T00:00:00.000Z";

describe("what's new", () => {
  it("picks the newest release that has notes for the surface", () => {
    const notes = [note(1), note(3, 0, 1), note(2)];
    expect(latestRelease("mobile", notes)?.release).toBe(3);
    expect(latestRelease("console", notes)?.release).toBe(2);
    expect(latestRelease("console", [])).toBeNull();
  });

  it("is due once per release", () => {
    const notes = [note(1), note(2)];
    expect(whatsNewDue("console", {}, notes)?.release).toBe(2);
    expect(
      whatsNewDue("console", { [WHATS_NEW_ID]: { version: 1, outcome: "completed", at } }, notes)
        ?.release,
    ).toBe(2);
    expect(
      whatsNewDue("console", { [WHATS_NEW_ID]: { version: 2, outcome: "skipped", at } }, notes),
    ).toBeNull();
  });

  it("has unique, increasing releases", () => {
    const releases = RELEASE_NOTES.map((n) => n.release);
    expect(releases).toEqual([...releases].sort((a, b) => a - b));
    expect(new Set(releases).size).toBe(releases.length);
  });
});

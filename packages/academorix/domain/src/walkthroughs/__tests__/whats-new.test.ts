import { describe, expect, it } from "vitest";

import {
  latestRelease,
  RELEASE_NOTES,
  WHATS_NEW_ID,
  whatsNewDue,
  type ReleaseNote,
} from "../whats-new";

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
    expect(whatsNewDue("console", {}, null, notes)?.release).toBe(2);
    expect(
      whatsNewDue(
        "console",
        { [WHATS_NEW_ID]: { version: 1, outcome: "completed", at } },
        null,
        notes,
      )?.release,
    ).toBe(2);
    expect(
      whatsNewDue(
        "console",
        { [WHATS_NEW_ID]: { version: 2, outcome: "skipped", at } },
        null,
        notes,
      ),
    ).toBeNull();
  });

  describe("an account made after the latest release (ACA-2229)", () => {
    const dated = (release: number, date: string): ReleaseNote => ({ ...note(release), date });
    const notes = [dated(1, "2026-10-19"), dated(2, "2026-11-20")];

    it("is not shown the release to a brand-new account", () => {
      expect(whatsNewDue("console", {}, "2026-11-26T09:30:00.000Z", notes)).toBeNull();
      expect(whatsNewDue("mobile", {}, "2026-11-26T09:30:00.000Z", notes)).toBeNull();
      // Made on the release day itself: the release was already live.
      expect(whatsNewDue("console", {}, "2026-11-20T00:00:00.000Z", notes)).toBeNull();
    });

    it("still shows it to an older account with no Seen Record", () => {
      expect(whatsNewDue("console", {}, "2026-11-01T08:00:00.000Z", notes)?.release).toBe(2);
      expect(whatsNewDue("console", {}, "2026-11-19T23:59:59.000Z", notes)?.release).toBe(2);
    });

    it("shows the next release, shipped after the account was made", () => {
      const later = [...notes, dated(3, "2026-12-10")];
      expect(whatsNewDue("console", {}, "2026-11-26T09:30:00.000Z", later)?.release).toBe(3);
    });

    it("lets a Seen Record decide when there is one", () => {
      const seenOld = { [WHATS_NEW_ID]: { version: 1, outcome: "completed" as const, at } };
      const seenNew = { [WHATS_NEW_ID]: { version: 2, outcome: "completed" as const, at } };
      expect(whatsNewDue("console", seenOld, "2026-10-01T00:00:00.000Z", notes)?.release).toBe(2);
      expect(whatsNewDue("console", seenNew, "2026-10-01T00:00:00.000Z", notes)).toBeNull();
    });

    it("keeps the old rule when the creation time is absent or unreadable", () => {
      expect(whatsNewDue("console", {}, null, notes)?.release).toBe(2);
      expect(whatsNewDue("console", {}, "not a date", notes)?.release).toBe(2);
    });
  });

  it("has unique, increasing releases", () => {
    const releases = RELEASE_NOTES.map((n) => n.release);
    expect(releases).toEqual([...releases].sort((a, b) => a - b));
    expect(new Set(releases).size).toBe(releases.length);
  });
});

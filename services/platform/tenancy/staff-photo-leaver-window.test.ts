/**
 * @file staff-photo-leaver-window.test.ts
 * @description Pure tests of the staff-photo leaver check's window (ACA-2935): the watermark is
 * followed, a lost watermark reaches back past the purge sweep's full reconciliation, an event in
 * flight is left to its handler, academies and people are grouped once, and a failed run keeps
 * its window for the next.
 */
import { describe, expect, it } from "vitest";

import {
  LEAVER_CHECK_FALLBACK_MS,
  LEAVER_CHECK_LAG_MS,
  changesByAcademy,
  leaverWindow,
  nextWatermark,
} from "./staff-photo-leaver-window";

const NOW = new Date("2026-11-30T20:00:00.000Z");
const MIN = 60_000;

describe("leaverWindow", () => {
  it("reads from the watermark to now less the lag", () => {
    const w = leaverWindow(NOW, "2026-11-30T19:43:00.000Z");
    expect(w).toEqual({
      since: new Date("2026-11-30T19:43:00.000Z"),
      until: new Date(NOW.getTime() - LEAVER_CHECK_LAG_MS),
    });
  });

  it("one 15-minute cycle after a good run covers a change made just after it", () => {
    const first = leaverWindow(NOW, "2026-11-30T19:00:00.000Z")!;
    const mark = nextWatermark(first, 0)!;
    const revokedAt = new Date(first.until.getTime() + 1000);
    const second = leaverWindow(new Date(NOW.getTime() + 15 * MIN), mark)!;
    expect(revokedAt > second.since && revokedAt <= second.until).toBe(true);
  });

  it("windows of consecutive good runs meet exactly (no gap, no overlap)", () => {
    const a = leaverWindow(NOW, "2026-11-30T19:00:00.000Z")!;
    const b = leaverWindow(new Date(NOW.getTime() + 15 * MIN), nextWatermark(a, 0))!;
    expect(b.since.getTime()).toBe(a.until.getTime());
  });

  it("with no watermark (or an unreadable one) reaches back past the 6-hour full reconciliation", () => {
    for (const mark of [undefined, null, "", "not a time"]) {
      const w = leaverWindow(NOW, mark)!;
      expect(w.until.getTime() - w.since.getTime()).toBe(LEAVER_CHECK_FALLBACK_MS);
      expect(LEAVER_CHECK_FALLBACK_MS).toBeGreaterThan(6 * 3_600_000);
    }
  });

  it("is empty when the run comes before the lag has passed the watermark", () => {
    const mark = new Date(NOW.getTime() - LEAVER_CHECK_LAG_MS).toISOString();
    expect(leaverWindow(NOW, mark)).toBeNull();
    expect(leaverWindow(NOW, NOW.toISOString())).toBeNull();
  });

  it("leaves a change younger than the lag to its own event handler", () => {
    const w = leaverWindow(NOW, "2026-11-30T19:45:00.000Z")!;
    const justNow = new Date(NOW.getTime() - MIN);
    expect(justNow > w.until).toBe(true);
  });
});

describe("changesByAcademy", () => {
  const changes = [
    { tenantId: "ten_b", userId: "usr_2" },
    { tenantId: "ten_a", userId: "usr_9" },
    { tenantId: "ten_b", userId: "usr_1" },
    { tenantId: "ten_b", userId: "usr_2" },
  ];

  it("groups each person once per academy, in a stable order", () => {
    expect([...changesByAcademy(changes).entries()]).toEqual([
      ["ten_a", ["usr_9"]],
      ["ten_b", ["usr_1", "usr_2"]],
    ]);
  });

  it("keeps only the academies asked for", () => {
    expect([...changesByAcademy(changes, ["ten_b"]).entries()]).toEqual([
      ["ten_b", ["usr_1", "usr_2"]],
    ]);
    expect(changesByAcademy([], ["ten_a"]).size).toBe(0);
  });
});

describe("nextWatermark", () => {
  const w = { since: new Date("2026-11-30T19:00:00Z"), until: new Date("2026-11-30T19:58:00Z") };

  it("moves to the window's end when every academy was checked", () => {
    expect(nextWatermark(w, 0)).toBe("2026-11-30T19:58:00.000Z");
  });

  it("stays where it was when any academy failed, so the next run reads the window again", () => {
    expect(nextWatermark(w, 1)).toBeNull();
  });
});

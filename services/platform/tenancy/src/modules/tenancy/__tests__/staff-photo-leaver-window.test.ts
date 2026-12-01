/**
 * @file staff-photo-leaver-window.test.ts
 * @description Pure tests of the staff-photo leaver check's window (ACA-2935): the watermark is
 * followed, a lost watermark reaches back past the purge sweep's full reconciliation, an event in
 * flight is left to its handler, academies and people are grouped once, and a failed run keeps
 * its window for the next. ACA-2935 r2 (CTO conditions): a current member (a leaving date in the
 * future, or none at all) is never taken down, and the run's log is counts only, never a name or an
 * id.
 */
import { grantStatus } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import {
  LEAVER_CHECK_FALLBACK_MS,
  LEAVER_CHECK_LAG_MS,
  LEAVER_CHECK_LOG_FIELDS,
  byStanding,
  changesByAcademy,
  leaverCheckLog,
  leaverWindow,
  nextWatermark,
  type LeaverCheckCounts,
} from "../actions/staff-photo-leaver-window";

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

describe("ACA-2935 r2: a current member's photo is never taken down", () => {
  /** A staff grant as iam keeps it: the leaving date is `expiresAt` (absent = open-ended). */
  interface StaffGrant {
    userId: string;
    startsAt?: string | null;
    expiresAt?: string | null;
    revokedAt?: string | null;
  }
  /**
   * iam's answer (`activeStaff`), modelled with the very rule it applies: not revoked, and
   * `grantStatus` (from `@academorix/iam`, the function activeStaff calls) is "active".
   */
  const staffAt = (grants: readonly StaffGrant[], now: Date) =>
    new Set(
      grants.filter((g) => !g.revokedAt && grantStatus(g, now) === "active").map((g) => g.userId),
    );
  const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
  const DAY = 86_400_000;

  it("a leaving date in the future keeps the photo up", () => {
    const grants = [{ userId: "usr_future", expiresAt: at(30 * DAY) }];
    const r = byStanding(["usr_future"], staffAt(grants, NOW));
    expect(r).toEqual({ stay: ["usr_future"], gone: [] });
  });

  it("no leaving date at all keeps the photo up", () => {
    for (const expiresAt of [undefined, null]) {
      const grants = [{ userId: "usr_open", expiresAt }];
      const r = byStanding(["usr_open"], staffAt(grants, NOW));
      expect(r).toEqual({ stay: ["usr_open"], gone: [] });
    }
  });

  it("a leaving date one millisecond away still keeps it; on the date itself the person has left", () => {
    expect(
      byStanding(["usr_a"], staffAt([{ userId: "usr_a", expiresAt: at(1) }], NOW)).gone,
    ).toEqual([]);
    expect(
      byStanding(["usr_a"], staffAt([{ userId: "usr_a", expiresAt: at(0) }], NOW)).gone,
    ).toEqual(["usr_a"]);
  });

  it("in a run with leavers, only the leavers are taken down; current members stay, whatever the order", () => {
    const grants: StaffGrant[] = [
      { userId: "usr_future", expiresAt: at(7 * DAY) },
      { userId: "usr_open" },
      { userId: "usr_ended", expiresAt: at(-1000) },
      { userId: "usr_revoked", revokedAt: at(-60_000) },
      // Someone with an ended grant and a current one is still staff.
      { userId: "usr_both", expiresAt: at(-DAY) },
      { userId: "usr_both", expiresAt: at(DAY) },
    ];
    const people = ["usr_ended", "usr_open", "usr_both", "usr_revoked", "usr_future", "usr_open"];
    const staff = staffAt(grants, NOW);
    for (const order of [people, [...people].reverse()]) {
      const r = byStanding(order, staff);
      expect([...r.gone].sort()).toEqual(["usr_ended", "usr_revoked"]);
      expect([...r.stay].sort()).toEqual(["usr_both", "usr_future", "usr_open"]);
      for (const u of r.gone) expect(staff.has(u)).toBe(false);
    }
  });

  it("a person iam names as staff is never in gone, for any mix (exhaustive over small sets)", () => {
    const all = ["usr_1", "usr_2", "usr_3", "usr_4"];
    for (let mask = 0; mask < 1 << all.length; mask++) {
      const staff = new Set(all.filter((_, i) => mask & (1 << i)));
      const r = byStanding(all, staff);
      expect(r.gone.some((u) => staff.has(u))).toBe(false);
      expect(r.stay.length + r.gone.length).toBe(all.length);
    }
  });
});

describe("ACA-2935 r2: the run's log is counts only", () => {
  const counts: LeaverCheckCounts = { academies: 3, left: 2, back: 1, failed: 0, full: false };

  it("has exactly the listed fields, each a number or the full flag", () => {
    const line = leaverCheckLog(counts);
    expect(Object.keys(line).sort()).toEqual([...LEAVER_CHECK_LOG_FIELDS].sort());
    expect(line).toEqual(counts);
    for (const [k, v] of Object.entries(line))
      expect(typeof v).toBe(k === "full" ? "boolean" : "number");
  });

  it("drops anything else on the object passed in: an id or a name never reaches the log", () => {
    const leaky = {
      ...counts,
      tenantId: "ten_00000000000000000000000001",
      userIds: ["usr_00000000000000000000000002"],
      staffId: "stf_00000000000000000000000003",
      name: "Lior Lost",
      reason: "update failed for usr_00000000000000000000000002",
    } as LeaverCheckCounts;
    const line = leaverCheckLog(leaky);
    expect(Object.keys(line).sort()).toEqual([...LEAVER_CHECK_LOG_FIELDS].sort());
    const text = JSON.stringify(line);
    expect(text).not.toMatch(/ten_|usr_|stf_|Lior/);
  });

  it("a field that is not a count is logged as 0, never passed through", () => {
    const odd = {
      ...counts,
      left: "usr_00000000000000000000000002",
    } as unknown as LeaverCheckCounts;
    expect(leaverCheckLog(odd).left).toBe(0);
    expect(leaverCheckLog({ ...counts, full: "yes" } as unknown as LeaverCheckCounts).full).toBe(
      false,
    );
  });
});

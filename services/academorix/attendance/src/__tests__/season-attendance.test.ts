import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance } from "~encore/clients";

import { world, type World } from "../../../../competitions/competition/src/__tests__/test-world";
import { daily, seedSeasonMarks } from "../modules/attendance/actions/season-test-world";

/*
 * L-C1 (ACA-1452): one child's season attendance for the season reel (internal). Counts per team
 * only; confirmed registers in the window; excused marks left out of the total; nothing about
 * another child, a note or a minute late; another academy reads nothing.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
  }
};

const DAY = 86_400_000;
let w: World;
let B: World;
let child = "";
let other = "";
const window = () => ({
  from: new Date(Date.now() - 60 * DAY).toISOString(),
  to: new Date().toISOString(),
});

beforeAll(async () => {
  w = await world("seasonatt");
  B = await world("seasonattb");
  child = w.u10.athletes[0] ?? "";
  other = w.u10.athletes[1] ?? "";
  await seedSeasonMarks(w.tenantId, w.u10, child, [
    ...daily(12, "present", 1),
    ...daily(1, "late", 20),
    ...daily(1, "absent", 21),
    ...daily(1, "excused", 22),
    // outside the window and not confirmed: neither counts
    ...daily(3, "present", 90),
    ...daily(2, "present", 30, "submitted"),
  ]);
  await seedSeasonMarks(w.tenantId, w.u12, child, daily(2, "present", 40));
  await seedSeasonMarks(w.tenantId, w.u10, other, daily(9, "present", 1));
});

describe("athleteSeasonAttendance", () => {
  it("attended is present or late, total leaves out excused, counts per team", async () => {
    const r = await attendance.athleteSeasonAttendance({
      tenantId: w.tenantId,
      athleteId: child,
      ...window(),
    });
    expect(r.attended).toBe(15);
    expect(r.total).toBe(16);
    expect(r.byTeam).toEqual([
      { teamId: w.u10.id, count: 13 },
      { teamId: w.u12.id, count: 2 },
    ]);
  });

  it("carries counts and team ids only: no note, minute late or other child", async () => {
    const r = await attendance.athleteSeasonAttendance({
      tenantId: w.tenantId,
      athleteId: child,
      ...window(),
    });
    expect(JSON.stringify(r)).not.toMatch(/bus|late|ath_|usr_|evt_/);
  });

  it("another academy reads nothing for the same child id; an unknown or malformed child is zero", async () => {
    const zero = { attended: 0, total: 0, byTeam: [] };
    expect(
      await attendance.athleteSeasonAttendance({
        tenantId: B.tenantId,
        athleteId: child,
        ...window(),
      }),
    ).toEqual(zero);
    expect(
      await attendance.athleteSeasonAttendance({
        tenantId: w.tenantId,
        athleteId: newPublicId("athlete"),
        ...window(),
      }),
    ).toEqual(zero);
    expect(
      await attendance.athleteSeasonAttendance({
        tenantId: w.tenantId,
        athleteId: "nope",
        ...window(),
      }),
    ).toEqual(zero);
  });

  it("refuses a window that is backwards, not dates, or longer than 400 days", async () => {
    const now = new Date().toISOString();
    for (const bad of [
      { from: now, to: new Date(Date.now() - DAY).toISOString() },
      { from: "yesterday", to: now },
      { from: new Date(Date.now() - 401 * DAY).toISOString(), to: now },
    ])
      expect(
        await code(
          attendance.athleteSeasonAttendance({ tenantId: w.tenantId, athleteId: child, ...bad }),
        ),
      ).toBe("invalid_argument");
  });
});

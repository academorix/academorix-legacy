import { localDateOf, zonedWallToUtc } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, scheduling } from "~encore/clients";

import {
  TZ,
  copySessions,
  opsWorld,
  sessionLaterToday,
  soonSession,
  type OpsWorld,
} from "../../../scheduling/src/__tests__/test-world";

/*
 * `GET /attendance/today` in a busy academy (review of 23fc2ae83, M-D). Scheduling's read is
 * earliest first with a limit of 300: over "now ± 26 h" yesterday's sessions and other teams'
 * came first, and a coach's session this afternoon was cut off. The read is now the academy's
 * local day and the caller's own grants only.
 */

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("attbusy");
});

describe("a coach's registers today in a busy academy", () => {
  it("over 300 other sessions in the window (yesterday's, and other teams' earlier today) don't hide the coach's", async () => {
    const mine = await sessionLaterToday(w);
    const start = new Date(
      (await scheduling.sessionInfo({ eventId: mine }, { authData: w.owner })).event.startsAt,
    );
    const midnight = zonedWallToUtc(`${localDateOf(start, TZ)}T00:00`, TZ);
    // 320 of the coach's own team yesterday (local), inside the old window's first day ...
    const u10Template = await soonSession(w, 24 * 60 + 90);
    await copySessions(
      w,
      u10Template,
      320,
      new Date(Math.max(Date.now() - 25 * 3_600_000, midnight.getTime() - 20 * 3_600_000)),
      midnight,
    );
    // ... and 320 of another team today, all starting before the coach's session.
    const u12Template = await soonSession(w, 24 * 60 + 150, { teamId: w.u12.id });
    await copySessions(w, u12Template, 320, midnight, start);
    const all = await scheduling.sessionsBetween(
      {
        from: new Date(Date.now() - 26 * 3_600_000).toISOString(),
        to: new Date(Date.now() + 26 * 3_600_000).toISOString(),
      },
      { authData: w.owner },
    );
    // Even the unnarrowed internal read now pages through every matching session.
    expect(all.sessions.length).toBeGreaterThan(300);
    expect(all.sessions.map((s) => s.event.id)).toContain(mine);

    const today = await attendance.myRegistersToday({ authData: w.headCoach });
    expect(today.registers.map((r) => r.eventId)).toContain(mine);
    expect(today.registers.every((r) => r.teamId === w.u10.id)).toBe(true);
    // Only sessions that start today, academy-local.
    const day = localDateOf(new Date(), TZ);
    expect(today.registers.every((r) => localDateOf(new Date(r.startsAt), TZ) === day)).toBe(true);
  });
});

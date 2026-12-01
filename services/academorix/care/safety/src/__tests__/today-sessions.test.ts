import { localDateOf, zonedWallToUtc } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { safety, scheduling } from "~encore/clients";

import {
  TZ,
  copySessions,
  sessionLaterToday,
  soonSession,
} from "../../../../operations/scheduling/src/__tests__/test-world";
import { careWorld, type CareWorld } from "./test-world";

/*
 * A family's "today" in a busy academy (review of 23fc2ae83, M-D): `todaysSessions` read
 * "now ± 26 h" earliest first with scheduling's limit of 300, so yesterday's sessions and other
 * teams' came first and the child's session this afternoon was cut off. It now reads the academy's
 * local day and the child's own teams only.
 */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("busyday");
});

describe("the family tracker in a busy academy", () => {
  it("over 300 other sessions in the window don't hide the child's session today", async () => {
    const adam = w.u10.athletes[0]!;
    const today = await sessionLaterToday(w);
    const start = new Date(
      (await scheduling.sessionInfo({ eventId: today }, { authData: w.owner })).event.startsAt,
    );
    const midnight = zonedWallToUtc(`${localDateOf(start, TZ)}T00:00`, TZ);
    // 320 of the child's own team yesterday (local) and 320 of another team today, earlier.
    const u10Template = await soonSession(w, 24 * 60 + 90);
    await copySessions(
      w,
      u10Template,
      320,
      new Date(Math.max(Date.now() - 25 * 3_600_000, midnight.getTime() - 20 * 3_600_000)),
      midnight,
    );
    const u12Template = await soonSession(w, 24 * 60 + 150, { teamId: w.u12.id });
    await copySessions(w, u12Template, 320, midnight, start);

    const tracker = await safety.sessionTracker({ athleteId: adam }, { authData: w.guardian });
    expect(tracker.session?.id).toBe(today);
    const family = await safety.familySafety({ authData: w.guardian });
    expect(family.children.find((c) => c.athleteId === adam)?.tracker.session?.id).toBe(today);
  });
});

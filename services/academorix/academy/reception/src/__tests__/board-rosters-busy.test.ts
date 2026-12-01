import { localDateOf, zonedWallToUtc } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { reception as frontdesk, safety, scheduling } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  TZ,
  copySessions,
  sessionLaterToday,
} from "../../../../operations/scheduling/src/__tests__/test-world";
import { careWorld, type CareWorld } from "../../../../care/safety/src/__tests__/test-world";

/*
 * The desk board's arrivals come from safety's rosters (stages, pickup list, medical flag). They
 * used to be read one session at a time (`safety.sessionSafety` per session, each re-reading the
 * session from scheduling): hundreds of calls on a busy day. They are now read in batches of at
 * most 300 sessions (`safety.sessionRosters`), with the same rosters.
 */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("deskrosters");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the desk board's rosters on a busy day", () => {
  it("reads 321 sessions' rosters in two batched calls, the same rosters as one by one", async () => {
    const adam = w.u10.athletes[0]!;
    await safety.savePickupPerson(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        name: "Grandpa Yusuf",
        relationship: "grandparent",
        phone: "+971 50 000 0000",
        photoRef: null,
        validFrom: "2020-01-01",
        validUntil: null,
        days: null,
      },
      { authData: w.guardian },
    );
    const target = await sessionLaterToday(w);
    const start = new Date(
      (await scheduling.sessionInfo({ eventId: target }, { authData: w.owner })).event.startsAt,
    );
    const midnight = zonedWallToUtc(`${localDateOf(start, TZ)}T00:00`, TZ);
    await copySessions(w, target, 320, midnight, start);
    const ids = (
      await scheduling.sessionsBetween(
        {
          from: midnight.toISOString(),
          to: new Date(start.getTime() + 1).toISOString(),
          startingToday: true,
        },
        { authData: w.owner },
      )
    ).sessions.map((s) => s.event.id);
    expect(ids).toHaveLength(321);

    // The batched read gives every session the roster the one-session read gives.
    const batched = new Map<string, unknown>();
    for (const chunk of [ids.slice(0, 300), ids.slice(300)])
      for (const r of (await safety.sessionRosters({ eventIds: chunk }, { authData: w.owner }))
        .rosters)
        batched.set(r.eventId, r.roster);
    expect(batched.size).toBe(321);
    for (const id of [target, ids[0]!, ids[150]!, ids[299]!, ids[300]!, ids[320]!])
      expect(batched.get(id)).toEqual(
        (await safety.sessionSafety({ eventId: id }, { authData: w.owner })).roster,
      );
    // Over 300 at once is refused, never cut short.
    await expect(
      safety.sessionRosters({ eventIds: ids }, { authData: w.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    const oneByOne = vi.spyOn(safety, "sessionSafety");
    const rosters = vi.spyOn(safety, "sessionRosters");
    const info = vi.spyOn(scheduling, "sessionInfo");
    const board = await frontdesk.receptionBoard({}, { authData: w.owner });
    expect(board.sessions).toHaveLength(321);
    expect(oneByOne).not.toHaveBeenCalled();
    expect(rosters).toHaveBeenCalledTimes(2);
    expect(info).not.toHaveBeenCalled();

    // The board shows safety's roster in both batches: the latest session (after the first 300)
    // and the earliest.
    const row = board.sessions.find((s) => s.eventId === target)!;
    const kid = row.arrivals.find((x) => x.athleteId === adam)!;
    expect(kid.name).toBe("Adam Haddad");
    expect(kid.pickupList.map((p) => p.name)).toContain("Grandpa Yusuf");
    const early = board.sessions.find((s) => s.eventId === ids[0])!;
    expect(
      early.arrivals.find((x) => x.athleteId === adam)?.pickupList.map((p) => p.name),
    ).toContain("Grandpa Yusuf");
  });
});

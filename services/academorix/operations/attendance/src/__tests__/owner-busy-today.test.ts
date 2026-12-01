import { localDateOf, zonedWallToUtc } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, reception as frontdesk, scheduling } from "~encore/clients";

import {
  TZ,
  copySessions,
  sessionLaterToday,
  soonSession,
  opsWorld,
  type OpsWorld,
} from "../../../scheduling/src/__tests__/test-world";

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("ownerbusyday");
});

describe("an owner's safety reads on a busy day", () => {
  it("returns every register including a session beyond the first 300", async () => {
    const target = await sessionLaterToday(w, { teamId: w.u12.id });
    const start = new Date(
      (await scheduling.sessionInfo({ eventId: target }, { authData: w.owner })).event.startsAt,
    );
    const midnight = zonedWallToUtc(`${localDateOf(start, TZ)}T00:00`, TZ);
    const template = await soonSession(w, 3 * 24 * 60);
    await copySessions(w, template, 320, midnight, start);

    const today = await attendance.myRegistersToday({ authData: w.owner });
    expect(today.registers).toHaveLength(321);
    expect(new Set(today.registers.map((r) => r.eventId)).size).toBe(321);
    expect(today.registers.map((r) => r.eventId)).toContain(target);
    expect(
      today.registers.every(
        (r) => localDateOf(new Date(r.startsAt), TZ) === localDateOf(start, TZ),
      ),
    ).toBe(true);

    // The staff side of the family tracker (the desk board: who has arrived, who is collected)
    // lists every session today too, the one after the first 300 included.
    const board = await frontdesk.receptionBoard({}, { authData: w.owner });
    const boardIds = board.sessions.map((s) => s.eventId);
    expect(boardIds).toHaveLength(321);
    expect(new Set(boardIds).size).toBe(321);
    expect(boardIds).toContain(target);
  });
});

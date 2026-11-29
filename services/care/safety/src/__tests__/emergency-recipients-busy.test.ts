import { EntityManager } from "@mikro-orm/core";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { safety, scheduling } from "~encore/clients";

import { copySessions, soonSession } from "../../../../academy/scheduling/src/__tests__/test-world";
import { idem } from "../../../../lib/testing";
import { GuardianRow, StaffRow } from "../database/entities/entities";
import { careWorld, type CareWorld } from "./test-world";

/*
 * The emergency list's recipient counts (review M1): each candidate used to re-read its session
 * from scheduling and then look up guardians, staff and names one session after another. The
 * counts now come from the sessions already in hand: one guardian lookup over every athlete, one
 * staff lookup over every coach, then a count per session in memory. Same numbers as before.
 */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("emergencycount");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("emergency recipient counts in a busy academy", () => {
  it("counts each of 330+ candidates from the sessions in hand, with a bounded number of calls", async () => {
    const coaches = [w.staff.head, w.staff.assistant];
    // U10: Adam (Sara), Kid1 (Khalid) and Kid5 (Teen Parent) have guardians; two coaches with
    // logins. Five hours out, so the RSVP is still open.
    const template = await soonSession(w, 5 * 60, { coachStaffIds: coaches });
    // U12: no guardians, and a coach without a login in safety: nobody to tell.
    const empty = await soonSession(w, 6 * 60, { teamId: w.u12.id });
    const adam = w.u10.athletes[0]!;
    await scheduling.respondRsvp(
      { idempotencyKey: idem(), id: template, athleteId: adam, status: "declined" },
      { authData: w.guardian },
    );
    const from = new Date(Date.now() + 3 * 3_600_000);
    const to = new Date(Date.now() + 40 * 3_600_000);
    await copySessions(w, template, 330, from, to);
    const copies = (
      await scheduling.sessionsBetween(
        { from: from.toISOString(), to: new Date(to.getTime() + 2 * 3_600_000).toISOString() },
        { authData: w.owner },
      )
    ).sessions.filter((s) => s.event.id !== template && s.team.id === w.u10.id);
    expect(copies).toHaveLength(330);

    const info = vi.spyOn(scheduling, "sessionInfo");
    const between = vi.spyOn(scheduling, "sessionsBetween");
    const find = vi.spyOn(EntityManager.prototype, "find");
    const { candidates } = await safety.emergencyCandidates({ authData: w.owner });
    const finds = (entity: unknown) => find.mock.calls.filter((c) => c[0] === entity).length;

    const count = new Map(candidates.map((c) => [c.session.id, c.recipients]));
    expect(candidates).toHaveLength(332);
    // Adam declined the template: his guardian isn't counted; two guardians + two coaches.
    expect(count.get(template)).toBe(4);
    expect(count.get(empty)).toBe(0);
    // The copies carry no answers: three guardians + two coaches each.
    for (const s of copies) expect(count.get(s.event.id)).toBe(5);

    // Bounded: one paged read from scheduling, no session re-read, one guardian and one staff
    // lookup (before: one sessionInfo, guardian and staff lookup per candidate).
    expect(info).not.toHaveBeenCalled();
    expect(between).toHaveBeenCalledTimes(1);
    expect(finds(GuardianRow)).toBe(1);
    expect(finds(StaffRow)).toBe(1);
  });

  it("the settings preview asks scheduling for the first 8 scheduled sessions only", async () => {
    const between = vi.spyOn(scheduling, "sessionsBetween");
    const s = await safety.safetySettings({ authData: w.owner });
    expect(s.ratioPreview).toHaveLength(8);
    const starts = s.ratioPreview.map((p) => p.session.startsAt);
    expect(starts).toEqual([...starts].sort());
    expect(between).toHaveBeenCalledTimes(1);
    expect(between.mock.calls[0]![0]).toMatchObject({ first: 8, scheduledOnly: true });
  });
});

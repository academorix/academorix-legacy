import { beforeAll, describe, expect, it } from "vitest";
import { notifications, safety } from "~encore/clients";

import { soonSession } from "../../../../academy/scheduling/src/__tests__/test-world";
import { idem } from "../../../../lib/testing";
import { careWorld, inYears, type CareWorld } from "./test-world";

/* Re-review P5: an arrival typed in at the check-in station is held back from guardians until staff check in. */

let w: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("hold");
  adam = w.u10.athletes[0]!;
});

const guardianNotices = async (eventId: string) =>
  (await notifications.notifications({}, { authData: w.guardian })).items.filter(
    (n) => n.data.eventId === eventId,
  );

describe("held arrival notice", () => {
  it("records the arrival but tells the guardian nothing; the check-in then tells them", async () => {
    const eventId = await soonSession(w);
    const held = await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "arrived", holdNotice: true },
      { authData: w.frontDesk },
    );
    // The stage is recorded (Adam is here) ...
    expect(held.roster.find((r) => r.athleteId === adam)?.stage).toBe("arrived");
    // ... and the guardian has heard nothing.
    expect(await guardianNotices(eventId)).toEqual([]);

    // Staff check the child in: that is the release.
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "checked_in" },
      { authData: w.frontDesk },
    );
    const after = await guardianNotices(eventId);
    expect(after.map((n) => n.title)).toEqual(["Adam is checked in"]);
  });

  it("an ordinary (desk) arrival still tells the guardian", async () => {
    const eventId = await soonSession(w);
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "arrived" },
      { authData: w.frontDesk },
    );
    expect((await guardianNotices(eventId)).length).toBe(1);
  });
});

describe("S1: only an arrival can be held", () => {
  it("holdNotice on a later stage never silences it", async () => {
    const eventId = await soonSession(w);
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "arrived" },
      { authData: w.frontDesk },
    );
    const before = (await guardianNotices(eventId)).length;
    // A crafted call: checked_in with holdNotice. The guardian still hears it.
    await safety.advanceSession(
      {
        idempotencyKey: idem(),
        eventId,
        athleteIds: [adam],
        stage: "checked_in",
        holdNotice: true,
      },
      { authData: w.frontDesk },
    );
    const titles = (await guardianNotices(eventId)).map((n) => n.title);
    expect(titles.length).toBe(before + 1);
    expect(titles).toContain("Adam is checked in");
  });
});

describe("S4 + S6: a station-only arrival keeps its mark through the coach starting the session", () => {
  it("stays arrived and not seen by staff, its notice stays held, until staff check in", async () => {
    const eventId = await soonSession(w, 15, { coachStaffIds: [w.staff.head] });
    // The coach can start only with verified credentials (as in the ratio test).
    for (const kind of ["background_check", "licence", "first_aid"])
      await safety.saveCredential(
        {
          idempotencyKey: idem(),
          staffId: w.staff.head,
          kind,
          issuer: "FA",
          referenceLast4: "AB12",
          issuedOn: "2024-01-01",
          expiresOn: inYears(2),
        },
        { authData: w.owner },
      );
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "arrived", holdNotice: true },
      { authData: w.frontDesk },
    );
    const rosterRow = async () =>
      (await safety.sessionSafety({ eventId }, { authData: w.headCoach })).roster.find(
        (r) => r.athleteId === adam,
      )!;
    expect(await rosterRow()).toMatchObject({ stage: "arrived", notSeenByStaff: true });
    // The guardian's tracker names the station (S6): the arrived step's note.
    const tracker = await safety.sessionTracker({ athleteId: adam }, { authData: w.guardian });
    expect(tracker.steps.find((s) => s.stage === "arrived")?.note).toBe("station");

    // The coach starts the session: this child is skipped, still arrived, still held.
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "running" },
      { authData: w.headCoach },
    );
    expect(await rosterRow()).toMatchObject({ stage: "arrived", notSeenByStaff: true });
    expect(await guardianNotices(eventId)).toEqual([]);

    // Staff check the child in: the mark is cleared and the guardian hears it.
    await safety.advanceSession(
      { idempotencyKey: idem(), eventId, athleteIds: [adam], stage: "checked_in" },
      { authData: w.frontDesk },
    );
    expect(await rosterRow()).toMatchObject({ stage: "checked_in", notSeenByStaff: false });
    expect((await guardianNotices(eventId)).map((n) => n.title)).toEqual(["Adam is checked in"]);
  });
});

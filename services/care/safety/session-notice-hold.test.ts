import { beforeAll, describe, expect, it } from "vitest";
import { notifications, safety } from "~encore/clients";

import { soonSession } from "../../academy/scheduling/test-world";
import { idem } from "../../lib/testing";
import { careWorld, type CareWorld } from "./test-world";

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

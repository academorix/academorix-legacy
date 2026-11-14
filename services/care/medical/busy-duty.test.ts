import { beforeAll, describe, expect, it } from "vitest";
import { medical, scheduling } from "~encore/clients";

import { idem } from "../../lib/testing";
import { copySessions, soonSession } from "../../academy/scheduling/test-world";
import { careWorld, type CareWorld } from "../safety/test-world";

/*
 * The medical card's on-duty check in a busy academy (round 8 follow-up): it reads "now - 3 h to
 * now + 7 days" from scheduling, earliest first with a limit of 300, so other teams' sessions
 * earlier in that window pushed the coach's own out and an on-duty coach was refused the card.
 * The read now asks for the coached teams only; the window is unchanged.
 */

let w: CareWorld;
beforeAll(async () => {
  w = await careWorld("medbusy");
});

describe("the on-duty medical card in a busy academy", () => {
  it("over 300 other teams' sessions earlier in the window: the on-duty coach still reads the card; off duty still refused", async () => {
    const adam = w.u10.athletes[0]!;
    await medical.updateMedicalCard(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        allergies: [],
        conditions: [{ name: "Asthma", notes: "Reliever before running" }],
        medications: [],
        emergencyContacts: [
          { name: "Sara Parent", relationship: "Mother", phone: "+971 50 111 2222" },
        ],
        bloodType: null,
        expectedVersion: 0,
      },
      { authData: w.guardian },
    );
    const onDuty = await soonSession(w, 20);
    const later = await soonSession(w, 300);
    const start = new Date(
      (await scheduling.sessionInfo({ eventId: onDuty }, { authData: w.owner })).event.startsAt,
    );
    // 320 sessions of another team, all starting inside the read's window before the coach's.
    const u12Template = await soonSession(w, 24 * 60 + 150, { teamId: w.u12.id });
    await copySessions(w, u12Template, 320, new Date(Date.now() - 2 * 3_600_000), start);
    const all = await scheduling.sessionsBetween(
      {
        from: new Date(Date.now() - 3 * 3_600_000).toISOString(),
        to: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      },
      { authData: w.owner },
    );
    // The unnarrowed read is full of other sessions and misses the coach's (the old failure).
    expect(all.sessions).toHaveLength(300);
    expect(all.sessions.map((s) => s.event.id)).not.toContain(onDuty);

    const open = await medical.medicalCard(
      { athleteId: adam, eventId: onDuty },
      { authData: w.headCoach },
    );
    expect(open.access).toMatchObject({ allowed: true, basis: "on_duty", eventId: onDuty });
    expect(open.card?.conditions[0]?.name).toBe("Asthma");

    // The same coach for their own session hours away: outside the duty window, no card.
    const shut = await medical.medicalCard(
      { athleteId: adam, eventId: later },
      { authData: w.headCoach },
    );
    expect(shut.access.allowed).toBe(false);
    expect(shut.card).toBeNull();
  });
});

import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people } from "~encore/clients";

import { getOrm } from "./orm";
import { buildTestWorld, idem, type TestWorld } from "./testing";

/*
 * Guest athletes (spec 058 E.21): registered with the visitor terms and a visit window; scheduling
 * can ask which athletes are guests today; tenant B sees nothing of tenant A's guests.
 */
describe("guest athletes", () => {
  let A: TestWorld;
  let B: TestWorld;
  let guestId = "";

  const request = (over: Record<string, unknown> = {}) => ({
    idempotencyKey: idem(),
    athlete: {
      firstName: "Noor",
      // A distinct guest per call: the people service refuses a second athlete with the same name
      // and date of birth, and these tests each register their own.
      lastName: `Visitor ${Array.from({ length: 6 }, () => "abcdefghijklmnopqrstuvwxyz"[Math.floor(Math.random() * 26)]).join("")}`,
      dateOfBirth: "2016-04-02",
      gender: "female",
    },
    guardian: { email: `guest-${Math.random().toString(16).slice(2)}@example.com` },
    // ACA-2584 (CTO ruling, FIG-88): the desk no longer ticks the guardian's photo or medical
    // consent (this fixture used to send medical: true); only the visitor terms are accepted here.
    consent: { version: "guest-2026-11", terms: true, photo: false, medical: false },
    ...over,
  });

  beforeAll(async () => {
    A = await buildTestWorld("a");
    B = await buildTestWorld("b");
  });

  it("registers a guest with no roster place and says who it is", async () => {
    const r = await people.registerGuestAthlete(request(), { authData: A.frontDesk });
    guestId = r.athlete.id;
    expect(r.enrollment).toBeNull();
    expect(r.guest).toMatchObject({
      athleteId: guestId,
      photoConsent: false,
      // ACA-2584: nobody decided yet; the family answers in the Consent Centre (or paper on file).
      medicalConsent: false,
      consentVersion: "guest-2026-11",
    });
    const { guests } = await people.guestAthletesInternal(
      { athleteIds: [guestId] },
      { authData: A.frontDesk },
    );
    expect(guests.map((g) => g.athleteId)).toEqual([guestId]);
  });

  it("refuses the desk recording the guardian's photo or medical consent (ACA-2584)", async () => {
    for (const ticks of [
      { photo: true, medical: false },
      { photo: false, medical: true },
    ])
      await expect(
        people.registerGuestAthlete(
          request({ consent: { version: "guest-2026-11", terms: true, ...ticks } }),
          { authData: A.frontDesk },
        ),
      ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("refuses a guest whose guardian did not accept the visitor terms", async () => {
    await expect(
      people.registerGuestAthlete(
        request({
          consent: { version: "guest-2026-11", terms: false, photo: false, medical: false },
        }),
        { authData: A.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("refuses a visit window in the past or beyond 90 days", async () => {
    await expect(
      people.registerGuestAthlete(request({ validUntil: "2020-01-01" }), { authData: A.frontDesk }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      people.registerGuestAthlete(request({ validUntil: "2099-01-01" }), { authData: A.frontDesk }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a replay with the same Idempotency-Key returns the same guest", async () => {
    const body = request();
    const first = await people.registerGuestAthlete(body, { authData: A.frontDesk });
    const again = await people.registerGuestAthlete(body, { authData: A.frontDesk });
    expect(again.athlete.id).toBe(first.athlete.id);
  });

  it("isolation: tenant B can't list, read, update or delete tenant A's guest visits", async () => {
    const { guests } = await people.guestAthletesInternal(
      { athleteIds: [guestId] },
      { authData: B.owner },
    );
    expect(guests).toEqual([]);
    const orm = await getOrm();
    await withTenant(orm, B.owner, async (em) => {
      const list = await em.execute<{ n: string }[]>(
        `SELECT COUNT(*)::text AS n FROM guest_visits`,
      );
      expect(list[0]!.n).toBe("0");
      const upd = await em.execute<{ id: string }[]>(
        `UPDATE guest_visits SET consent_photo = true RETURNING id`,
      );
      expect(upd).toEqual([]);
      const del = await em.execute<{ id: string }[]>(`DELETE FROM guest_visits RETURNING id`);
      expect(del).toEqual([]);
    });
  });
});

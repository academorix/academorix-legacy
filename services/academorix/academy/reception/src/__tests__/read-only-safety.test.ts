import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { reception as frontdesk, notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { careWorld, type CareWorld } from "../../../../care/safety/src/__tests__/test-world";
import {
  opsWorld,
  soonSession,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";

/*
 * Owner rule (November 2026): check-in and pickup are child safety and never locked by a plan or
 * by billing. While the academy is read-only the desk and the check-in station still record
 * arrivals and the desk still checks a collector, through the real guards of front desk AND
 * safety (`safety-always`, platform/service-kit/read-only.ts SAFETY_ALWAYS); the guardian still hears. Everything
 * else at the desk (visitors, day passes, the till) is refused with today's error, and the tag
 * never lets tenant B touch tenant A's sessions.
 */

let w: CareWorld;
let B: OpsWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("rodesk");
  B = await opsWorld("rodeskb");
  adam = w.u10.athletes[0]!;
});

const ro = (a: AuthData) => ({ authData: { ...a, tenantReadOnly: true } });
const inbox = async (who: AuthData) =>
  (await notifications.notifications({}, { authData: who })).items;
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e as { code?: string }).code ?? String(e),
  );

describe("read-only academy: the desk and the station keep checking children in and out", () => {
  it("station lookup and check-in, desk check-in, a blocked collector; the guardian hears", async () => {
    const eventId = await soonSession(w, 20);
    const kid1 = w.u10.athletes[1]!;

    const found = await frontdesk.stationLookup({ q: "Adam H" }, ro(w.frontDesk));
    expect(found.matches.map((m) => [m.athleteId, m.eventId])).toContainEqual([adam, eventId]);
    await frontdesk.stationCheckIn(
      { idempotencyKey: idem(), eventId, athleteId: adam, method: "staff" },
      ro(w.frontDesk),
    );
    expect((await inbox(w.guardian)).some((n) => n.data.eventId === eventId)).toBe(true);

    const board = await frontdesk.deskCheckIn(
      { idempotencyKey: idem(), eventId, athleteIds: [kid1], stage: "checked_in" },
      ro(w.frontDesk),
    );
    expect(board.arrivals.find((x) => x.athleteId === kid1)?.state).toBe("checked_in");

    const blocked = await frontdesk.deskVerifyPickup(
      {
        idempotencyKey: idem(),
        eventId,
        athleteId: adam,
        presented: { kind: "unknown", description: "Man in a red cap, not on the list" },
      },
      ro(w.frontDesk),
    );
    expect(blocked).toMatchObject({ outcome: "blocked", athleteId: adam, alerted: true });
    expect(
      (await inbox(w.guardian)).some(
        (n) => n.kind === "pickup_blocked" && n.data.eventId === eventId,
      ),
    ).toBe(true);
  });

  it("the visitor log works (who is on site); day passes stay refused with today's error", async () => {
    const v = await frontdesk.checkInVisitor(
      {
        idempotencyKey: idem(),
        name: "Ahmed K.",
        company: "CoolAir",
        purpose: "contractor",
        hostName: "Facilities",
        area: "Pool deck",
      },
      ro(w.frontDesk),
    );
    await frontdesk.assignVisitorEscort(
      { idempotencyKey: idem(), visitorId: v.id, escortUserId: w.frontDesk.userID },
      ro(w.frontDesk),
    );
    const out = await frontdesk.checkOutVisitor(
      { idempotencyKey: idem(), visitorId: v.id },
      ro(w.frontDesk),
    );
    expect(out.outAt).toBeTruthy();

    const e = await frontdesk
      .saveDayPassVenue(
        {
          idempotencyKey: idem(),
          branchScopeId: w.branch.id,
          branchName: "Downtown",
          name: "Tennis courts — casual play",
          dailyCapacity: 2,
          priceMinor: 7500,
          currency: "AED",
          minUnaccompaniedAge: 12,
        },
        ro(w.owner),
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(fields(e)).toEqual([
      { field: PLAN_STATUS_FIELD, message: "read_only" },
      { field: "code", message: "academy_read_only" },
    ]);
  });

  it("tenant isolation: read-only tenant B's desk can't check in or release tenant A's children", async () => {
    const eventId = await soonSession(w, 35);
    const kid2 = w.u10.athletes[2]!;
    expect(
      await code(
        frontdesk.deskCheckIn(
          { idempotencyKey: idem(), eventId, athleteIds: [kid2], stage: "checked_in" },
          ro(B.frontDesk),
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        frontdesk.deskVerifyPickup(
          {
            idempotencyKey: idem(),
            eventId,
            athleteId: kid2,
            presented: { kind: "unknown", description: "Someone" },
          },
          ro(B.frontDesk),
        ),
      ),
    ).toBe("not_found");
    const mine = await frontdesk.receptionBoard({}, { authData: w.frontDesk });
    const s = mine.sessions.find((x) => x.eventId === eventId)!;
    expect(s.arrivals.find((x) => x.athleteId === kid2)?.state).toBe("expected");
  });
});

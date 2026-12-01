import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling, settings } from "~encore/clients";

import { idem } from "#lib/testing";
import { grantUnits } from "../../../../money/commerce/src/modules/entitlements/services/units.service";
import {
  systemActor,
  writeOp,
} from "../../../../money/commerce/src/modules/commerce/services/op.service";
import { getOrm as commerceOrm } from "../../../../money/commerce/src/database/orm";
import { oneOff, opsWorld, type OpsWorld } from "./test-world";

/*
 * Spec 058 E.10 / §5.3 end to end: with `booking.funding = entitlements` a session booking
 * quotes and reserves the family's units through commerce, a booking with nothing to fund it is
 * refused (and takes no seat), the committed booking's hold becomes a reservation, and a cancel
 * before the deadline gives the unit back. With the setting off a booking only takes a seat.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let session = "";
const athlete = () => w.u10.athletes[0]!;

const put = (value: string) =>
  settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "booking.funding", value },
    { authData: w.owner },
  );

const fundings = async () =>
  withTenant(await commerceOrm(), { tenantID: w.tenantId }, (em) =>
    em.execute<{ booking_id: string; status: string; units: number }[]>(
      `SELECT booking_id::text AS booking_id, status, units FROM booking_fundings
        WHERE tenant_id = ${T} AND athlete_id = ?`,
      [fromPublicId("athlete", athlete())],
    ),
  );

const available = async () =>
  withTenant(await commerceOrm(), { tenantID: w.tenantId }, async (em) => {
    const rows = await em.execute<{ n: string }[]>(
      `SELECT COALESCE(SUM(e.units), 0)::text AS n FROM entitlement_entries e
         JOIN entitlement_grants g ON g.id = e.grant_id
        WHERE g.tenant_id = ${T} AND g.athlete_id = ? AND e.bucket = 'available'`,
      [fromPublicId("athlete", athlete())],
    );
    return Number(rows[0]!.n);
  });

beforeAll(async () => {
  w = await opsWorld("sbf");
  session = await oneOff(w, 5, "17:00");
  await scheduling.setSessionBooking(
    { idempotencyKey: idem(), id: session, bookable: true, capacity: 3 },
    { authData: w.owner },
  );
});

describe("session booking funding (booking.funding)", () => {
  it("off (the default): a quote says unfunded and a booking only takes a seat", async () => {
    const q = await scheduling.sessionBookingQuote(
      { id: session, athleteId: athlete() },
      { authData: w.guardian },
    );
    expect(q).toMatchObject({ funded: false, quote: null, seats: { booked: 0 } });
  });

  it("on: nothing to fund it → quote 'none' and the booking is refused without a seat", async () => {
    await put("entitlements");
    const q = await scheduling.sessionBookingQuote(
      { id: session, athleteId: athlete() },
      { authData: w.guardian },
    );
    expect(q.funded).toBe(true);
    expect(q.quote).toMatchObject({ source: "none", reason: "no_eligible_source" });
    expect(
      await code(
        scheduling.bookSession(
          { idempotencyKey: idem(), id: session, athleteId: athlete() },
          { authData: w.guardian },
        ),
      ),
    ).toBe("failed_precondition");
    const seats = await scheduling.sessionBookings({ id: session }, { authData: w.owner });
    expect(seats.seats.booked).toBe(0);
  });

  it("on: a credit lot funds the booking, the hold is confirmed, a timely cancel gives it back", async () => {
    await writeOp(
      systemActor(w.tenantId, "Test grant"),
      { op: "testGrant", key: `test-grant:${session}`, request: { session } },
      (tx) =>
        grantUnits(tx, {
          key: `test:${session}`,
          source: "pack",
          athleteUuid: fromPublicId("athlete", athlete()),
          payerUuid: fromPublicId("user", w.guardian.userID!),
          units: 2,
          validFrom: new Date().toISOString().slice(0, 10),
          expiresOn: null,
        }),
    );
    const q = await scheduling.sessionBookingQuote(
      { id: session, athleteId: athlete() },
      { authData: w.guardian },
    );
    expect(q.quote).toMatchObject({ source: "credits", units: 1, remainingAfter: 1 });

    const b = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: athlete() },
      { authData: w.guardian },
    );
    expect(b.status).toBe("booked");
    expect(await available()).toBe(1);
    const [f] = await fundings();
    expect(f).toMatchObject({ booking_id: fromPublicId("sessionBooking", b.id), units: 1 });
    expect(f!.status).toBe("reserved");

    await scheduling.cancelSessionBooking(
      { idempotencyKey: idem(), id: b.id },
      { authData: w.guardian },
    );
    expect(await available()).toBe(2);
    expect((await fundings())[0]!.status).toBe("released");
  });

  it("on: the desk books for a family from the lot's payer", async () => {
    const b = await scheduling.bookSession(
      { idempotencyKey: idem(), id: session, athleteId: athlete() },
      { authData: w.owner },
    );
    expect(b.status).toBe("booked");
    expect(await available()).toBe(1);
    await put("off");
  });
});

import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { people, settings } from "~encore/clients";

import { authAs } from "#lib/testing";
import { AthleteRow } from "../../../database/entities/entities";
import { ownLoginMinAge } from "../actions/internal.action";
import { getOrm } from "../../../database/orm";
import {
  OWN_LOGIN_MIN_AGE_FLOOR,
  ownLoginAgeReached,
  selfLoginOf,
} from "../functions/self-access.function";
import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * Spec 057 V.26: `minor.ownLogin.minAge` decides from which age an athlete may have their own
 * login. Linking a younger athlete is refused; raising or lowering the academy value moves the line.
 * G-1 (store listing 13+): the line never goes below 13. The setting refuses a lower value, a lower
 * stored value reads as 13 (services/platform/settings/src/__tests__/own-login-floor.test.ts), and the server
 * refuses an own login under 13 itself: no link, and a login linked earlier reaches nothing.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

const born = (yearsAgo: number) => `${new Date().getUTCFullYear() - yearsAgo}-01-01`;

let W: TestWorld;
beforeAll(async () => {
  W = await buildTestWorld("ola");
});

let n = 0;
const athleteAged = async (years: number) =>
  (
    await people.createAthlete(
      draft(W.teams.swim.id, {
        athlete: {
          firstName: "Lina",
          lastName: `Age${"ABCDEFGH"[n++]}`,
          dateOfBirth: born(years),
          gender: "female",
        },
      }) as never,
      { authData: W.frontDesk },
    )
  ).athlete.id;

const link = (athleteId: string) =>
  people.linkAthleteLogin({ athleteId, userId: newPublicId("user") }, { authData: W.owner });

describe("own login minimum age", () => {
  it("parses the setting (13–18): a stored value below 13 reads as 13, above 18 as 18, else 13", () => {
    expect(OWN_LOGIN_MIN_AGE_FLOOR).toBe(13);
    expect(ownLoginMinAge(16)).toBe(16);
    expect(ownLoginMinAge(13)).toBe(13);
    expect(ownLoginMinAge(18)).toBe(18);
    expect(ownLoginMinAge(8)).toBe(13);
    expect(ownLoginMinAge(12)).toBe(13);
    expect(ownLoginMinAge(7)).toBe(13);
    expect(ownLoginMinAge(25)).toBe(18);
    expect(ownLoginMinAge(12.5)).toBe(13);
    expect(ownLoginMinAge("15")).toBe(13);
    expect(ownLoginMinAge(undefined)).toBe(13);
  });

  it("an own login reaches nothing under 13, whatever was linked (the one rule other services learn)", () => {
    const now = new Date(Date.UTC(2026, 10, 25));
    const login = newPublicId("user");
    const x = (dateOfBirth: unknown, status = "active") => ({ userId: login, status, dateOfBirth });
    expect(ownLoginAgeReached("2013-11-25", now)).toBe(true); // 13 today
    expect(ownLoginAgeReached("2013-11-26", now)).toBe(false); // 13 tomorrow
    expect(ownLoginAgeReached("2016-01-01", now)).toBe(false);
    expect(ownLoginAgeReached("not a date", now)).toBe(false);
    expect(ownLoginAgeReached(null, now)).toBe(false);
    expect(selfLoginOf(x("2010-01-01"), now)).toBe(login);
    expect(selfLoginOf(x("2016-01-01"), now)).toBeNull();
    expect(selfLoginOf(x("garbage"), now)).toBeNull();
    expect(selfLoginOf(x("2010-01-01", "archived"), now)).toBeNull();
  });

  it("refuses a login below the academy's age and follows a changed value", async () => {
    const ten = await athleteAged(10);
    expect(await code(link(ten))).toBe("failed_precondition");
    const fifteen = await athleteAged(15);
    expect(await code(link(fifteen))).toBe("ok");

    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "minor.ownLogin.minAge", value: 16 },
      { authData: W.owner },
    );
    expect(await code(link(await athleteAged(15)))).toBe("failed_precondition");
    // Below 13 is refused (G-1); back at 13 the ten-year-old is still refused, a 13-year-old is not.
    expect(
      await code(
        settings.putValue(
          { idempotencyKey: idem(), scope: "tenant", key: "minor.ownLogin.minAge", value: 8 },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "minor.ownLogin.minAge", value: 13 },
      { authData: W.owner },
    );
    expect(await code(link(ten))).toBe("failed_precondition");
    expect(await code(link(await athleteAged(13)))).toBe("ok");
  });

  it("a login linked under 13 before the floor (an academy that allowed 8) reaches nothing", async () => {
    // As a link made while the academy allowed 8: the row is set directly, the link endpoint would refuse it.
    const young = await athleteAged(10);
    const older = await athleteAged(15);
    const youngLogin = newPublicId("user");
    const olderLogin = newPublicId("user");
    await withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) => {
      await em.nativeUpdate(AthleteRow, { id: young }, { userId: youngLogin as never });
      await em.nativeUpdate(AthleteRow, { id: older }, { userId: olderLogin as never });
    });
    const as = (userID: string) =>
      authAs({ tenantID: W.tenantId, userID, grants: [], name: "Lina" });
    // The control: the same kind of link for a 15-year-old reaches their own record, as "self".
    const own = await people.athleteProfile({ id: older }, { authData: as(olderLogin) });
    expect(own.viewer).toBe("self");
    expect(await code(people.athleteProfile({ id: young }, { authData: as(youngLogin) }))).toBe(
      "not_found",
    );
    // The academy's staff still see the child; only the child's own login is refused.
    expect(await code(people.getAthlete({ id: young }, { authData: W.owner }))).toBe("ok");
    // Nor does it pay for the child's own bookings (commerce and the waitlist ask people).
    const payer = (userId: string, athleteId: string) =>
      people.payerAllowed({ tenantId: W.tenantId, userId, athleteId });
    expect(await payer(youngLogin, young)).toEqual({ guardian: false, self: false });
    expect(await payer(olderLogin, older)).toEqual({ guardian: false, self: true });
  });
});

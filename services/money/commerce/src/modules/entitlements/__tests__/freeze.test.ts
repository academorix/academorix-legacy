import { randomBytes } from "node:crypto";

import { addDaysIso } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { commerce, scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { systemActor, writeOp } from "../../commerce/services/op";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { grantUnits } from "../services/units";

/*
 * Spec 058 E.37: a staff freeze / injury pause moves the membership's period and the athlete's
 * live session lots out by the pause days (recorded once per lot and pause), releases and cancels
 * the bookings on sessions inside the pause, never edits a grant any other way, and the injury
 * suggestion reads only the medical status word.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const today = () => new Date().toISOString().slice(0, 10);
const thisYear = () => Number(today().slice(0, 4));
/** The days of `from`…`until` (both included) inside this calendar year. */
const daysInThisYear = (from: string, until: string) => {
  const y = thisYear();
  const a = from < `${y}-01-01` ? `${y}-01-01` : from;
  const b = until > `${y}-12-31` ? `${y}-12-31` : until;
  return a > b ? 0 : Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;
};

let W: World;
let planId = "";

const sql = async <R = Record<string, unknown>>(q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), W.owner, (em) => em.execute<R[]>(q, params));

async function membership(athleteId: string) {
  return commerce.startMembership(
    {
      athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: today(),
      sourceKey: `frz-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
}

async function lot(athleteId: string, key: string, expiresOn: string) {
  await writeOp(
    systemActor(W.tenantId, "Test grant"),
    { op: "testGrant", key: `test-grant:${key}`, request: { key } },
    (tx) =>
      grantUnits(tx, {
        key,
        source: "pack",
        athleteUuid: fromPublicId("athlete", athleteId),
        payerUuid: fromPublicId("user", W.family.userID!),
        units: 3,
        validFrom: today(),
        expiresOn,
      }),
  );
  return (
    await sql<{ expires_on: string }>(
      `SELECT expires_on::text AS expires_on FROM entitlement_grants
        WHERE tenant_id = ${T} AND grant_key = ?`,
      [key],
    )
  )[0]!;
}

const expiryOf = async (key: string) =>
  (
    await sql<{ expires_on: string }>(
      `SELECT expires_on::text AS expires_on FROM entitlement_grants
        WHERE tenant_id = ${T} AND grant_key = ?`,
      [key],
    )
  )[0]!.expires_on;

beforeAll(async () => {
  W = await makeWorld("frz");
  planId = (
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "Monthly squad",
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("E.37 freeze / injury pause on units", () => {
  it("an injury pause moves the period and live lots out once; replays change nothing", async () => {
    const m = await membership(W.athleteId);
    const key = `frz-lot-${randomBytes(4).toString("hex")}`;
    const before = await lot(W.athleteId, key, addDaysIso(today(), 30));
    // A lot already expired before the pause stays expired.
    const oldKey = `frz-old-${randomBytes(4).toString("hex")}`;
    const old = await lot(W.athleteId, oldKey, today());
    const req = {
      idempotencyKey: idem(),
      id: m.id,
      from: addDaysIso(today(), 1),
      until: addDaysIso(today(), 10),
      kind: "injury" as const,
      reason: "Injured at the weekend match",
    };
    const res = await commerce.adminPauseMembership(req, { authData: W.admin });
    expect(res).toMatchObject({ days: 10, lotsExtended: 1, bookingsReleased: 0 });
    expect(res.currentPeriodEnd).toBe(addDaysIso(m.currentPeriodEnd, 10));
    expect(await expiryOf(key)).toBe(addDaysIso(before.expires_on, 10));
    expect(await expiryOf(oldKey)).toBe(old.expires_on);
    // Same key: the stored answer, no second extension.
    expect(await commerce.adminPauseMembership(req, { authData: W.admin })).toEqual(res);
    expect(await expiryOf(key)).toBe(addDaysIso(before.expires_on, 10));
    const ext = await sql<{ reason: string; days: number }>(
      `SELECT x.reason, x.days FROM entitlement_extensions x
         JOIN entitlement_grants g ON g.id = x.grant_id
        WHERE x.tenant_id = ${T} AND g.grant_key = ?`,
      [key],
    );
    expect(ext).toEqual([{ reason: "injury", days: 10 }]);
  });

  it("releases and cancels a booking inside the pause; a booking after it stays", async () => {
    const athlete = newPublicId("athlete");
    const m = await membership(athlete);
    await lot(athlete, `frz-bk-${randomBytes(4).toString("hex")}`, addDaysIso(today(), 60));
    const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const starts = [
      { bookingId: newPublicId("sessionBooking"), startsAt: at(3) }, // inside days 1 to 10
      { bookingId: newPublicId("sessionBooking"), startsAt: at(20) }, // after the pause
    ];
    for (const s of starts)
      await commerce.reserveFunding(
        {
          bookingId: s.bookingId,
          athleteId: athlete,
          payerUserId: null,
          session: {
            sessionId: newPublicId("event"),
            kind: "training",
            scopePath: W.dubai.path,
            startsAt: s.startsAt,
            date: s.startsAt.slice(0, 10),
          },
        },
        { authData: W.owner },
      );
    const [inside, after] = starts.map((s) => s.bookingId) as [string, string];
    // Scheduling says which of the live bookings are still ahead, and cancels what commerce released.
    const future = vi.spyOn(scheduling, "futureBookingsInternal").mockImplementation((async (req: {
      bookingIds: string[];
    }) => {
      const ahead = starts.filter((s) => req.bookingIds.includes(s.bookingId));
      return { bookingIds: ahead.map((s) => s.bookingId), starts: ahead };
    }) as never);
    const cancel = vi.spyOn(scheduling, "cancelBookingsInternal").mockImplementation((async (req: {
      bookingIds: string[];
    }) => ({
      cancelled: req.bookingIds,
    })) as never);
    try {
      const res = await commerce.adminPauseMembership(
        {
          idempotencyKey: idem(),
          id: m.id,
          from: addDaysIso(today(), 1),
          until: addDaysIso(today(), 10),
          kind: "freeze",
          reason: "Family holiday",
        },
        { authData: W.admin },
      );
      expect(res.bookingsReleased).toBe(1);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(cancel.mock.calls[0]![0]).toMatchObject({
        tenantId: W.tenantId,
        bookingIds: [inside],
      });
      const status = async (booking: string) =>
        (
          await sql<{ status: string }>(
            `SELECT status FROM booking_fundings WHERE tenant_id = ${T} AND booking_id = ?`,
            [fromPublicId("sessionBooking", booking)],
          )
        )[0]!.status;
      expect(await status(inside)).toBe("released");
      expect(await status(after)).toBe("held");
    } finally {
      future.mockRestore();
      cancel.mockRestore();
    }
  });

  it("a grant's expiry can't be edited without a recorded extension", async () => {
    const key = `frz-raw-${randomBytes(4).toString("hex")}`;
    await lot(W.athlete2Id, key, addDaysIso(today(), 20));
    await expect(
      sql(
        `UPDATE entitlement_grants SET expires_on = expires_on + 5
          WHERE tenant_id = ${T} AND grant_key = ?`,
        [key],
      ),
    ).rejects.toThrow(/append-only/);
    await expect(
      sql(`UPDATE entitlement_grants SET units = 9 WHERE tenant_id = ${T} AND grant_key = ?`, [
        key,
      ]),
    ).rejects.toThrow(/append-only/);
  });

  it("validates the request and who may pause", async () => {
    const m = await membership(W.athlete2Id);
    const base = {
      id: m.id,
      from: addDaysIso(today(), 5),
      until: addDaysIso(today(), 2),
      kind: "freeze" as const,
      reason: "Travel",
    };
    await expect(
      commerce.adminPauseMembership({ ...base, idempotencyKey: idem() }, { authData: W.admin }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      commerce.adminPauseMembership(
        { ...base, until: addDaysIso(today(), 9), idempotencyKey: idem() },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("suggests an injury pause only from the status word (none recorded → no)", async () => {
    const m = await membership(W.athleteId);
    expect(await commerce.membershipPauseSuggestion({ id: m.id }, { authData: W.admin })).toEqual({
      suggestInjuryPause: false,
      year: thisYear(),
      daysUsedThisYear: 0,
    });
  });

  it("counts the freeze days already used this year, once per pause; injury pauses don't (ACA-671)", async () => {
    const m = await membership(W.athlete2Id);
    const freeze = {
      idempotencyKey: idem(),
      id: m.id,
      from: addDaysIso(today(), 3),
      until: addDaysIso(today(), 9),
      kind: "freeze" as const,
      reason: "Family travel",
    };
    await commerce.adminPauseMembership(freeze, { authData: W.admin });
    // The same request again (same key) records nothing twice.
    await commerce.adminPauseMembership(freeze, { authData: W.admin });
    await commerce.adminPauseMembership(
      {
        idempotencyKey: idem(),
        id: m.id,
        from: addDaysIso(today(), 20),
        until: addDaysIso(today(), 24),
        kind: "injury",
        reason: "Injured at training",
      },
      { authData: W.admin },
    );
    const rows = await sql<{ kind: string; days: number }>(
      `SELECT kind, days FROM membership_freezes
        WHERE tenant_id = ${T} AND membership_id = ? ORDER BY from_on`,
      [fromPublicId("membership", m.id)],
    );
    expect(rows).toEqual([
      { kind: "freeze", days: 7 },
      { kind: "injury", days: 5 },
    ]);
    expect(await commerce.membershipPauseSuggestion({ id: m.id }, { authData: W.admin })).toEqual({
      suggestInjuryPause: false,
      year: thisYear(),
      daysUsedThisYear: daysInThisYear(freeze.from, freeze.until),
    });
    // Another membership's count is its own.
    const other = await membership(W.athlete2Id);
    expect(
      (await commerce.membershipPauseSuggestion({ id: other.id }, { authData: W.admin }))
        .daysUsedThisYear,
    ).toBe(0);
    // The record is append-only.
    await expect(
      sql(`DELETE FROM membership_freezes WHERE tenant_id = ${T} AND membership_id = ?`, [
        fromPublicId("membership", m.id),
      ]),
    ).rejects.toThrow(/append-only/);
  });
});

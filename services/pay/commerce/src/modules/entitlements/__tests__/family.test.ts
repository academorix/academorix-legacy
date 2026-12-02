import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { commerce } from "~encore/clients";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { childEntitlements } from "../actions/family.action";

/*
 * Spec 058 E.23: the family wallet's session units. Rows are seeded the way the funding engine
 * (E.10) and the grant jobs (E.9) write them; the read returns the caller's children only.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const HOUR = 3_600_000;
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe("GET /commerce/entitlements", () => {
  let A: World;
  let B: World;

  const sql = async (w: World, q: string, params: unknown[] = []) =>
    withTenant(await getOrm(), w.owner, (em) => em.execute(q, params));

  /** A lot of `units` for `athlete` paid by `payer`, granted as one balanced txn. */
  const lot = async (
    w: World,
    o: {
      athlete: string;
      payer: string;
      units: number;
      source?: "pack" | "allowance";
      expiresOn?: string | null;
      cycle?: [string, string];
    },
  ) => {
    const id = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, expires_on, cycle_start, cycle_end, granted_at)
       VALUES (?, ${T}, ?, ?, ?, ?, ?, ?, ?, ?, ?, now())`,
      [
        id,
        `test:${id}`,
        fromPublicId("athlete", o.athlete),
        fromPublicId("user", o.payer),
        o.source ?? "pack",
        o.units,
        o.cycle?.[0] ?? day(-1),
        o.expiresOn ?? null,
        o.cycle?.[0] ?? null,
        o.cycle?.[1] ?? null,
      ],
    );
    const g = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES (?, ${T}, 'grant', ?, ?, now())`,
      [g, `grant:${id}`, fromPublicId("athlete", o.athlete)],
    );
    await sql(
      w,
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, ?, ?, 'issued', ?), (${T}, ?, ?, 'available', ?)`,
      [g, id, -o.units, g, id, o.units],
    );
    return id;
  };

  /** Reserve `cost` units of `grant` for a new booking, with a reserved funding row. */
  const reserve = async (
    w: World,
    o: { athlete: string; payer: string; grant: string; cost: number },
  ) => {
    const booking = newPublicId("sessionBooking");
    const session = newPublicId("event");
    const policy = randomUUID();
    await sql(
      w,
      `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
       VALUES (?, ${T}, ?::ltree,
         (SELECT COALESCE(MAX(version), 0) + 1 FROM policy_versions WHERE scope_path = ?::ltree),
         current_date, '{}'::jsonb, now())`,
      [policy, w.rootPath, w.rootPath],
    );
    const r = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, booking_id, at)
       VALUES (?, ${T}, 'reserve', ?, ?, ?, now() + interval '1 second')`,
      [
        r,
        `reserve:${booking}`,
        fromPublicId("athlete", o.athlete),
        fromPublicId("sessionBooking", booking),
      ],
    );
    await sql(
      w,
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, ?, ?, 'available', ?), (${T}, ?, ?, 'reserved', ?)`,
      [r, o.grant, -o.cost, r, o.grant, o.cost],
    );
    const deadline = new Date(Date.now() + 24 * HOUR);
    await sql(
      w,
      `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id, payer_user_id,
         status, source, draws, units, policy_version_id, cancel_deadline, created_at, updated_at)
       VALUES (?, ${T}, ?, ?, ?, ?, 'reserved', 'pack', ?::jsonb, ?, ?, ?, now(), now())`,
      [
        randomUUID(),
        fromPublicId("sessionBooking", booking),
        fromPublicId("event", session),
        fromPublicId("athlete", o.athlete),
        fromPublicId("user", o.payer),
        JSON.stringify([{ grantId: o.grant, units: o.cost }]),
        o.cost,
        policy,
        deadline.toISOString(),
      ],
    );
    return { booking, session, deadline };
  };

  beforeAll(async () => {
    A = await makeWorld("ent-a");
    B = await makeWorld("ent-b");
  });

  it("returns each child's allowance, lots, reservations and history", async () => {
    const payer = A.family.userID;
    const allowance = await lot(A, {
      athlete: A.athleteId,
      payer,
      units: 8,
      source: "allowance",
      expiresOn: day(20),
      cycle: [day(-10), day(20)],
    });
    const pack = await lot(A, { athlete: A.athleteId, payer, units: 5, expiresOn: day(3) });
    const r = await reserve(A, { athlete: A.athleteId, payer, grant: pack, cost: 2 });
    await lot(A, { athlete: A.athlete2Id, payer, units: 1, expiresOn: day(-1) });

    const { children } = await commerce.myEntitlements({ authData: A.family });
    expect(children.map((c) => c.athleteId).sort()).toEqual([A.athleteId, A.athlete2Id].sort());
    const kid = children.find((c) => c.athleteId === A.athleteId)!;
    expect(kid.thisCycle).toEqual({
      included: 8,
      used: 0,
      reserved: 0,
      available: 8,
      cycleEnd: day(20),
    });
    expect(kid.available).toBe(11);
    expect(kid.reserved).toBe(2);
    const packLot = kid.lots.find((l) => l.id === toPublicId("entitlementGrant", pack))!;
    expect(packLot).toMatchObject({
      available: 3,
      // In date today: everything left on the lot can be spent (the server says so, the screen never sums it).
      spendable: 3,
      reserved: 2,
      expiringSoon: true,
      isExpired: false,
    });
    expect(kid.lots.find((l) => l.id === toPublicId("entitlementGrant", allowance))).toMatchObject({
      source: "allowance",
      expiringSoon: false,
    });
    expect(kid.reservations).toEqual([
      {
        bookingId: r.booking,
        sessionId: r.session,
        status: "reserved",
        source: "pack",
        units: 2,
        amount: null,
        cancelDeadline: r.deadline.toISOString(),
        lateCancel: "forfeit",
      },
    ]);
    expect(kid.history[0]).toMatchObject({
      kind: "reserve",
      units: 2,
      availableChange: -2,
      bookingId: r.booking,
      sessionId: r.session,
    });
    expect(
      kid.history
        .filter((h) => h.kind === "grant")
        .map((h) => h.availableChange)
        .sort(),
    ).toEqual([5, 8]);

    const other = children.find((c) => c.athleteId === A.athlete2Id)!;
    expect(other.lots[0]).toMatchObject({ isExpired: true, expiringSoon: false, spendable: 0 });
    expect(other.available).toBe(0);
    expect(other.thisCycle).toBeNull();
  });

  it("never shows another payer's or another academy's units", async () => {
    await lot(A, { athlete: newPublicId("athlete"), payer: A.family2.userID, units: 4 });
    const mine = await commerce.myEntitlements({ authData: A.family });
    expect(mine.children.flatMap((c) => c.lots).some((l) => l.units === 4)).toBe(false);
    const theirs = await commerce.myEntitlements({ authData: A.family2 });
    expect(theirs.children).toHaveLength(1);
    // Same user id in another tenant: RLS + the tenant clause keep A's rows out.
    const sameUserInB = { ...B.family, userID: A.family.userID };
    expect((await commerce.myEntitlements({ authData: sameUserInB })).children).toEqual([]);
  });

  it("childEntitlements flags expiry on the boundary days", () => {
    const today = "2026-10-21";
    const raw = (id: string, expires_on: string | null, available = 1) => ({
      id: randomUUID(),
      athlete_id: id,
      source: "pack" as const,
      units: 1,
      valid_from: "2026-10-01",
      expires_on,
      cycle_start: null,
      cycle_end: null,
      available,
      reserved: 0,
      consumed: 1 - available,
      forfeited: 0,
      expired: 0,
    });
    const a = randomUUID();
    const out = childEntitlements(
      a,
      "x",
      [
        raw(a, today),
        raw(a, "2026-10-28"),
        raw(a, "2026-10-29"),
        raw(a, "2026-10-20"),
        raw(a, today, 0),
      ],
      [],
      [],
      today,
    );
    expect(out.lots.map((l) => [l.isExpired, l.expiringSoon])).toEqual([
      [false, true],
      [false, true],
      [false, false],
      [true, false],
      [false, false],
    ]);
    // Today's last-day lot still counts; yesterday's does not.
    expect(out.available).toBe(3);
  });
});

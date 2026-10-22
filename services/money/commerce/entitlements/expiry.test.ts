import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { systemActor, writeOp } from "../op";
import { getOrm } from "../orm";
import { makeWorld, type World } from "../test-world";
import { expireUnits, noticeExpiringUnits } from "./expiry";

/*
 * Spec 058 E.18: lots past their last day expire (available only; reserved stays), once per day,
 * re-expiring units released later; 7- and 1-day notices go out for non-allowance lots with
 * units left. Tenant-scoped: one academy's run never touches another's lots.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const DAY = "2026-11-10";
const plus = (n: number) =>
  new Date(Date.parse(`${DAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe("session-unit expiry", () => {
  let A: World;
  let B: World;

  const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
    withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

  /** One balanced txn moving `units` of `grant` from → to. */
  const move = async (
    w: World,
    athlete: string,
    grant: string,
    from: string,
    to: string,
    units: number,
  ) => {
    const id = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES (?, ${T}, ?, ?, ?, now())`,
      [
        id,
        from === "issued" ? "grant" : from === "available" ? "reserve" : "release",
        `t:${id}`,
        athlete,
      ],
    );
    await sql(
      w,
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, ?, ?, ?, ?), (${T}, ?, ?, ?, ?)`,
      [id, grant, from, -units, id, grant, to, units],
    );
  };

  /** A lot of `units` (last day `expiresOn`), `reserved` of them reserved. */
  const lot = async (
    w: World,
    o: { expiresOn: string; units?: number; reserved?: number; source?: string },
  ) => {
    const athlete = fromPublicId("athlete", newPublicId("athlete"));
    const grant = randomUUID();
    const units = o.units ?? 3;
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, expires_on, granted_at)
       VALUES (?, ${T}, ?, ?, ?, ?, ?, ?::date - 60, ?::date, now())`,
      [
        grant,
        `pack:${grant}:0`,
        athlete,
        randomUUID(),
        o.source ?? "pack",
        units,
        o.expiresOn,
        o.expiresOn,
      ],
    );
    await move(w, athlete, grant, "issued", "available", units);
    if (o.reserved) await move(w, athlete, grant, "available", "reserved", o.reserved);
    return { athlete, grant };
  };

  const buckets = async (w: World, grant: string) =>
    Object.fromEntries(
      (
        await sql<{ bucket: string; u: number }>(
          w,
          `SELECT bucket, SUM(units)::int AS u FROM entitlement_entries
            WHERE grant_id = ? AND bucket <> 'issued' GROUP BY bucket HAVING SUM(units) <> 0`,
          [grant],
        )
      ).map((r) => [r.bucket, r.u]),
    );

  const run = (w: World, day: string, fn: typeof expireUnits) =>
    writeOp(
      systemActor(w.tenantId, "Unit expiry"),
      { op: "unitExpiryTest", key: `t-${randomUUID()}`, request: {} },
      (tx) => fn({ ...tx, today: day }),
    );

  beforeAll(async () => {
    A = await makeWorld("ux");
    B = await makeWorld("uy");
  });

  it("expires the available units of a lot past its last day once; reserved units stay", async () => {
    const l = await lot(A, { expiresOn: plus(-1), units: 3, reserved: 1 });
    const fresh = await lot(A, { expiresOn: DAY, units: 2 });
    const other = await lot(B, { expiresOn: plus(-1), units: 2 });
    expect(await run(A, DAY, expireUnits)).toBeGreaterThanOrEqual(2);
    expect(await buckets(A, l.grant)).toEqual({ expired: 2, reserved: 1 });
    expect(await buckets(A, fresh.grant)).toEqual({ available: 2 }); // its last day is today
    expect(await buckets(B, other.grant)).toEqual({ available: 2 }); // another academy's lot
    await run(A, DAY, expireUnits);
    expect(await buckets(A, l.grant)).toEqual({ expired: 2, reserved: 1 });
    const audit = await sql<{ n: number }>(
      A,
      `SELECT COUNT(*)::int AS n FROM outbox WHERE topic = 'audit-recorded'
          AND message->>'action' = 'session_units.expired'
          AND message->'target'->>'id' = ?`,
      [toPublicId("entitlementGrant", l.grant)],
    );
    expect(audit[0]!.n).toBe(1);
  });

  it("a reserved unit released after expiry expires on the next run", async () => {
    const l = await lot(A, { expiresOn: plus(-2), units: 2, reserved: 1 });
    await run(A, plus(-1), expireUnits);
    await move(A, l.athlete, l.grant, "reserved", "available", 1);
    await run(A, DAY, expireUnits);
    expect(await buckets(A, l.grant)).toEqual({ expired: 2 });
  });

  it("notices non-allowance lots with units left 7 and 1 days out", async () => {
    const week = await lot(A, { expiresOn: plus(7), units: 2, reserved: 1 });
    const tomorrow = await lot(A, { expiresOn: plus(1), units: 1 });
    const allowance = await lot(A, { expiresOn: plus(7), source: "allowance" });
    const midway = await lot(A, { expiresOn: plus(5) });
    const spent = await lot(A, { expiresOn: plus(1), units: 1, reserved: 1 });
    await run(A, DAY, noticeExpiringUnits);
    const sent = await sql<{ grantId: string; units: number; daysLeft: number; dedupeKey: string }>(
      A,
      `SELECT message->>'grantId' AS "grantId", (message->>'units')::int AS units,
              (message->>'daysLeft')::int AS "daysLeft", message->>'dedupeKey' AS "dedupeKey"
         FROM outbox WHERE topic = 'session-units-expiring'`,
    );
    const by = (g: string) => sent.filter((s) => s.grantId === toPublicId("entitlementGrant", g));
    expect(by(week.grant)).toEqual([expect.objectContaining({ units: 1, daysLeft: 7 })]);
    expect(by(tomorrow.grant)).toEqual([expect.objectContaining({ units: 1, daysLeft: 1 })]);
    expect(by(allowance.grant)).toEqual([]);
    expect(by(midway.grant)).toEqual([]);
    expect(by(spent.grant)).toEqual([]);
    expect(by(week.grant)[0]!.dedupeKey).toBe(
      `session-units-expiring:${toPublicId("entitlementGrant", week.grant)}:7`,
    );
  });
});

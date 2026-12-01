import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { systemActor, writeOp } from "../../commerce/services/op.service";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { expireUnits, noticeExpiringUnits } from "../functions/expiry.function";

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
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'audit-recorded'
          AND payload->>'action' = 'session_units.expired'
          AND payload->'target'->>'id' = ?`,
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

  /** An allowance lot of a monthly membership whose plan version carries up to `cap` units. */
  const allowanceLot = async (
    w: World,
    o: { cap: number; units: number; reserved?: number; status?: string; cancelling?: boolean },
  ) => {
    const athlete = fromPublicId("athlete", newPublicId("athlete"));
    const payer = randomUUID();
    const membership = randomUUID();
    const version = randomUUID();
    const grant = randomUUID();
    const cycleStart = plus(-31);
    const cycleEnd = plus(-1);
    await sql(
      w,
      `INSERT INTO price_versions (id, tenant_id, offer_kind, offer_id, version, effective_from,
         price_minor, currency, terms, created_at)
       VALUES (?, ${T}, 'plan', ?, 1, ?::date, 40000, 'AED', ?::jsonb, now())`,
      [
        version,
        randomUUID(),
        cycleStart,
        JSON.stringify({ allowanceMode: "fixed_cycle", sessionsPerCycle: 8, carryoverMax: o.cap }),
      ],
    );
    await sql(
      w,
      `INSERT INTO memberships (id, tenant_id, scope_id, scope_path, athlete_id, payer_user_id,
         plan_name, price_minor, currency, cadence, status, current_period_start,
         current_period_end, next_bill_on, sibling_discount_bps, source_key, cancel_at_period_end,
         created_at, updated_at)
       VALUES (?, ${T}, ?, ?::ltree, ?, ?, 'Monthly', 40000, 'AED', 'monthly', ?, ?::date, ?::date,
         ?::date, 0, ?, ?, now(), now())`,
      [
        membership,
        fromPublicId("scope", w.dubai.id),
        w.dubai.path,
        athlete,
        payer,
        o.status ?? "active",
        cycleStart,
        cycleEnd,
        DAY,
        `carry-${membership}`,
        o.cancelling ?? false,
      ],
    );
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         membership_id, price_version_id, units, valid_from, expires_on, cycle_start, cycle_end,
         granted_at)
       VALUES (?, ${T}, ?, ?, ?, 'allowance', ?, ?, ?, ?::date, ?::date, ?::date, ?::date, now())`,
      [
        grant,
        `allowance:${membership}:${cycleStart}`,
        athlete,
        payer,
        membership,
        version,
        o.units,
        cycleStart,
        cycleEnd,
        cycleStart,
        cycleEnd,
      ],
    );
    await move(w, athlete, grant, "issued", "available", o.units);
    if (o.reserved) await move(w, athlete, grant, "available", "reserved", o.reserved);
    return { athlete, grant, membership };
  };

  const carryoverLot = async (w: World, membership: string) =>
    (
      await sql<{ id: string; units: number; valid_from: string; expires_on: string }>(
        w,
        `SELECT id::text AS id, units, valid_from::text AS valid_from, expires_on::text AS expires_on
           FROM entitlement_grants WHERE grant_key = ?`,
        [`carryover:${membership}:${DAY}`],
      )
    )[0];

  it("carries unused allowance up to the plan's cap into the next cycle; the rest expires", async () => {
    const l = await allowanceLot(A, { cap: 2, units: 5, reserved: 1 });
    await run(A, DAY, expireUnits);
    expect(await buckets(A, l.grant)).toEqual({ expired: 4, reserved: 1 });
    const c = await carryoverLot(A, l.membership);
    // Next monthly cycle: DAY → the day before DAY + 1 month.
    expect(c).toMatchObject({ units: 2, valid_from: DAY, expires_on: "2026-12-09" });
    expect(await buckets(A, c!.id)).toEqual({ available: 2 });
    // A rerun, and a reserved unit released later, never carry twice.
    await move(A, l.athlete, l.grant, "reserved", "available", 1);
    await run(A, plus(1), expireUnits);
    expect(await buckets(A, l.grant)).toEqual({ expired: 5 });
    expect(await buckets(A, c!.id)).toEqual({ available: 2 });
    const audit = await sql<{ n: number }>(
      A,
      `SELECT COUNT(*)::int AS n FROM event_outbox WHERE topic = 'audit-recorded'
          AND payload->>'action' = 'session_units.carried_over'
          AND payload->'target'->>'id' = ?`,
      [toPublicId("entitlementGrant", l.grant)],
    );
    expect(audit[0]!.n).toBe(1);
  });

  it.each([
    { label: "carryover off", o: { cap: 0, units: 3 } },
    { label: "a cancelling membership", o: { cap: 2, units: 3, cancelling: true } },
    { label: "a paused membership", o: { cap: 2, units: 3, status: "paused" } },
  ])("carries nothing for $label", async ({ o }) => {
    const l = await allowanceLot(A, o);
    await run(A, DAY, expireUnits);
    expect(await buckets(A, l.grant)).toEqual({ expired: 3 });
    expect(await carryoverLot(A, l.membership)).toBeUndefined();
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
      `SELECT payload->>'grantId' AS "grantId", (payload->>'units')::int AS units,
              (payload->>'daysLeft')::int AS "daysLeft", payload->>'dedupeKey' AS "dedupeKey"
         FROM event_outbox WHERE topic = 'session-units-expiring'`,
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

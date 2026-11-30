import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { CREDIT_FORECAST_WEEKS, weeklySeries } from "../actions/forecast.action";

/*
 * Spec 058 E.43: the credit burn forecast reads the tenant's own ledger (counts only), leaves
 * allowance lots out, and needs entitlements.view — a family gets permission_denied and one
 * academy never sees another's units.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

describe("weeklySeries", () => {
  it("lays week buckets out oldest first and ignores out-of-range rows", () => {
    expect(
      weeklySeries(
        [
          { ago: 0, units: 3 },
          { ago: 2, units: 5 },
          { ago: 9, units: 7 },
        ],
        3,
      ),
    ).toEqual([5, 0, 3]);
  });
});

describe("GET /commerce/admin/credit-forecast", () => {
  let A: World;
  let B: World;

  const sql = async (w: World, q: string, params: unknown[] = []) =>
    withTenant(await getOrm(), w.owner, (em) => em.execute(q, params));

  /** A lot of `units` (expiring in `days`), `consumed` of them used `daysAgo` days ago. */
  const lot = async (
    w: World,
    o: { units: number; consumed: number; days: number; daysAgo: number; source?: string },
  ) => {
    const athlete = fromPublicId("athlete", newPublicId("athlete"));
    const grant = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, expires_on, granted_at)
       VALUES (?, ${T}, ?, ?, ?, ?, ?, current_date - 60, current_date + ?::int, now())`,
      [grant, `pack:${grant}:0`, athlete, randomUUID(), o.source ?? "pack", o.units, o.days],
    );
    const issue = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES (?, ${T}, 'grant', ?, ?, now() - interval '60 days')`,
      [issue, `t:${issue}`, athlete],
    );
    await sql(
      w,
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, ?, ?, 'issued', ?), (${T}, ?, ?, 'available', ?)`,
      [issue, grant, -o.units, issue, grant, o.units],
    );
    const use = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES (?, ${T}, 'consume_direct', ?, ?, now() - make_interval(days => ?::int))`,
      [use, `t:${use}`, athlete, o.daysAgo],
    );
    await sql(
      w,
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, ?, ?, 'available', ?), (${T}, ?, ?, 'consumed', ?)`,
      [use, grant, -o.consumed, use, grant, o.consumed],
    );
  };

  beforeAll(async () => {
    A = await makeWorld("fca");
    B = await makeWorld("fcb");
    await lot(A, { units: 10, consumed: 4, days: 3, daysAgo: 1 });
    await lot(A, { units: 6, consumed: 2, days: 40, daysAgo: 10 });
    // Allowance lots reset every cycle: never in the credit forecast.
    await lot(A, { units: 8, consumed: 8, days: 20, daysAgo: 2, source: "allowance" });
    await lot(B, { units: 50, consumed: 30, days: 5, daysAgo: 1 });
  });

  it("forecasts from the academy's own credit lots", async () => {
    const f = await commerce.creditForecast({ authData: A.finance });
    expect(f.weeklyConsumed).toHaveLength(CREDIT_FORECAST_WEEKS);
    expect(f.weeklyConsumed.at(-1)).toBe(4);
    expect(f.weeklyConsumed.at(-2)).toBe(2);
    expect(f.weeklyConsumed.reduce((a, b) => a + b, 0)).toBe(6);
    expect(f.available).toBe(10);
    expect(f.basedOn).toBe(8);
    expect(f.weeklyBurn).toBeGreaterThanOrEqual(0);
    expect(f.expectedExpiredUnits).toBeGreaterThanOrEqual(0);
    expect(f.expectedExpiredUnits).toBeLessThanOrEqual(10);
  });

  it("is staff only", async () => {
    await expect(commerce.creditForecast({ authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("never mixes in another academy's units", async () => {
    const f = await commerce.creditForecast({ authData: B.owner });
    expect(f.available).toBe(20);
    expect(f.weeklyConsumed.reduce((a, b) => a + b, 0)).toBe(30);
  });
});

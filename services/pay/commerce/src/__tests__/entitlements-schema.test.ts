import { randomUUID } from "node:crypto";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Spec 058 E.6 (migration 12): the price book and the unit ledger at the database layer — RLS
 * ENABLE + FORCE isolation, append-only versions / grants / txns, balanced txns and never-negative
 * buckets checked at commit. The endpoints that write these rows come in E.7–E.10.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const TABLES = [
  "payg_rates",
  "price_versions",
  "credit_rules",
  "policy_versions",
  "entitlement_grants",
  "entitlement_txns",
  "entitlement_entries",
  "booking_fundings",
];

describe("session entitlements schema", () => {
  let A: World;
  let B: World;

  /** Runs `;`-separated statements in order inside one tenant transaction; returns the last result. */
  const sql = async (w: World, q: string) =>
    withTenant(await getOrm(), w.owner, async (em) => {
      let out: Record<string, unknown>[] = [];
      for (const s of q
        .split(";")
        .map((x) => x.trim())
        .filter(Boolean))
        out = await em.execute<Record<string, unknown>[]>(s);
      return out;
    });

  /** A grant of `units` with its `grant` txn (issued → available); returns the grant id. */
  const grantUnits = async (w: World, units: number) => {
    const g = randomUUID();
    const t = randomUUID();
    const athlete = randomUUID();
    await sql(
      w,
      `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
         units, valid_from, granted_at)
       VALUES ('${g}', ${T}, 'pack:${g}:0', '${athlete}', '${randomUUID()}', 'pack', ${units},
         current_date, now());
       INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES ('${t}', ${T}, 'grant', 'grant:${g}', '${athlete}', now());
       INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, '${t}', '${g}', 'issued', ${-units}), (${T}, '${t}', '${g}', 'available', ${units});`,
    );
    return { grantId: g, athleteId: athlete };
  };

  const move = (
    w: World,
    grantId: string,
    athleteId: string,
    from: string,
    to: string,
    n: number,
  ) => {
    const t = randomUUID();
    return sql(
      w,
      `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
       VALUES ('${t}', ${T}, 'reserve', 'reserve:${t}', '${athleteId}', now());
       INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
       VALUES (${T}, '${t}', '${grantId}', '${from}', ${-n}), (${T}, '${t}', '${grantId}', '${to}', ${n});`,
    );
  };

  const policyVersion = async (w: World) => {
    const id = randomUUID();
    await sql(
      w,
      `INSERT INTO policy_versions (id, tenant_id, scope_path, version, effective_from, terms, created_at)
       VALUES ('${id}', ${T}, '${w.rootPath}',
         (SELECT COALESCE(MAX(version), 0) + 1 FROM policy_versions WHERE scope_path = '${w.rootPath}'),
         current_date, '{"cancelWindowHours":24}', now())`,
    );
    return id;
  };

  beforeAll(async () => {
    A = await makeWorld("ea");
    B = await makeWorld("eb");
  });

  it("every new table is tenant-isolated and fail-closed (RLS ENABLE + FORCE)", async () => {
    const { grantId, athleteId } = await grantUnits(A, 2);
    await move(A, grantId, athleteId, "available", "reserved", 1);
    const policy = await policyVersion(A);
    const rate = randomUUID();
    await sql(
      A,
      `INSERT INTO payg_rates (id, tenant_id, name, active, created_at, updated_at)
       VALUES ('${rate}', ${T}, 'Drop-in', true, now(), now());
       INSERT INTO price_versions (id, tenant_id, offer_kind, offer_id, version, effective_from,
         price_minor, currency, created_at)
       VALUES ('${randomUUID()}', ${T}, 'payg', '${rate}', 1, current_date, 5000, 'AED', now());
       INSERT INTO credit_rules (id, tenant_id, rule_id, version, effective_from, units, created_at)
       VALUES ('${randomUUID()}', ${T}, '${randomUUID()}', 1, current_date, 2, now());
       INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id, payer_user_id,
         status, source, draws, units, policy_version_id, cancel_deadline, hold_expires_at,
         created_at, updated_at)
       VALUES ('${randomUUID()}', ${T}, '${randomUUID()}', '${randomUUID()}', '${athleteId}',
         '${randomUUID()}', 'held', 'pack', '[{"grantId":"${grantId}","units":1}]', 1, '${policy}',
         now() + interval '1 day', now() + interval '10 minutes', now(), now());`,
    );
    const count = (rows: Record<string, unknown>[]) => Number(rows[0]!.n);
    for (const t of TABLES) {
      const q = `SELECT COUNT(*)::text AS n FROM ${t}`;
      expect({ t, n: count(await sql(A, q)) > 0 }).toEqual({ t, n: true });
      expect({ t, n: count(await sql(B, q)) }).toEqual({ t, n: 0 });
      const bare = await withGlobal(await getOrm(), (em) =>
        em.execute<Record<string, unknown>[]>(q),
      );
      expect({ t, n: count(bare) }).toEqual({ t, n: 0 });
    }
  });

  it("B can't write a row into A's tenant", async () => {
    await expect(
      withTenant(await getOrm(), B.owner, (em) =>
        em.execute(
          `INSERT INTO payg_rates (id, tenant_id, name, active, created_at, updated_at)
           VALUES ('${randomUUID()}', '${fromPublicId("tenant", A.tenantId)}', 'x', true, now(), now())`,
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("derived balances are SUMs of the entries", async () => {
    const { grantId, athleteId } = await grantUnits(A, 3);
    await move(A, grantId, athleteId, "available", "reserved", 2);
    await move(A, grantId, athleteId, "reserved", "consumed", 1);
    const rows = await sql(
      A,
      `SELECT bucket, SUM(units)::int AS u FROM entitlement_entries
       WHERE grant_id = '${grantId}' AND bucket <> 'issued' GROUP BY bucket ORDER BY bucket`,
    );
    expect(rows).toEqual([
      { bucket: "available", u: 1 },
      { bucket: "consumed", u: 1 },
      { bucket: "reserved", u: 1 },
    ]);
  });

  it("an unbalanced txn is refused at commit", async () => {
    const { grantId, athleteId } = await grantUnits(A, 1);
    const t = randomUUID();
    await expect(
      sql(
        A,
        `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
         VALUES ('${t}', ${T}, 'reserve', 'reserve:${t}', '${athleteId}', now());
         INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units)
         VALUES (${T}, '${t}', '${grantId}', 'available', -1), (${T}, '${t}', '${grantId}', 'reserved', 2);`,
      ),
    ).rejects.toThrow(/unbalanced|at least two/);
  });

  it("a lot never goes below zero available", async () => {
    const { grantId, athleteId } = await grantUnits(A, 1);
    await expect(move(A, grantId, athleteId, "available", "reserved", 2)).rejects.toThrow(
      /negative/,
    );
  });

  it("a replayed txn key posts once", async () => {
    const { grantId, athleteId } = await grantUnits(A, 2);
    await expect(
      sql(
        A,
        `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, at)
         VALUES ('${randomUUID()}', ${T}, 'grant', 'grant:${grantId}', '${athleteId}', now())`,
      ),
    ).rejects.toThrow(/entitlement_txns_key/);
  });

  it("grants, txns and entries are append-only", async () => {
    const { grantId } = await grantUnits(A, 1);
    await expect(
      sql(A, `UPDATE entitlement_grants SET units = 5 WHERE id = '${grantId}'`),
    ).rejects.toThrow(/append-only/);
    await expect(
      sql(A, `DELETE FROM entitlement_entries WHERE grant_id = '${grantId}'`),
    ).rejects.toThrow(/append-only/);
  });

  it("a staff adjustment needs a reason and an actor", async () => {
    await expect(
      sql(
        A,
        `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
           units, valid_from, granted_at)
         VALUES ('${randomUUID()}', ${T}, 'exception:${randomUUID()}', '${randomUUID()}',
           '${randomUUID()}', 'exception', 1, current_date, now())`,
      ),
    ).rejects.toThrow(/entitlement_grants_reason/);
  });

  it("a price version is archived once and never edited", async () => {
    const id = randomUUID();
    await sql(
      A,
      `INSERT INTO price_versions (id, tenant_id, offer_kind, offer_id, version, effective_from,
         price_minor, currency, created_at)
       VALUES ('${id}', ${T}, 'pack', '${randomUUID()}', 1, current_date, 30000, 'AED', now())`,
    );
    await expect(
      sql(A, `UPDATE price_versions SET price_minor = 1 WHERE id = '${id}'`),
    ).rejects.toThrow(/append-only/);
    await sql(A, `UPDATE price_versions SET archived_at = now() WHERE id = '${id}'`);
    await expect(
      sql(A, `UPDATE price_versions SET archived_at = now() WHERE id = '${id}'`),
    ).rejects.toThrow(/append-only/);
    await expect(sql(A, `DELETE FROM price_versions WHERE id = '${id}'`)).rejects.toThrow(
      /append-only/,
    );
  });

  it("a held funding needs a hold expiry; PAYG needs an amount", async () => {
    const policy = await policyVersion(A);
    const base = (status: string, source: string, hold: string, amount: string) =>
      sql(
        A,
        `INSERT INTO booking_fundings (id, tenant_id, booking_id, session_id, athlete_id,
           payer_user_id, status, source, units, amount_minor, currency, policy_version_id,
           cancel_deadline, hold_expires_at, created_at, updated_at)
         VALUES ('${randomUUID()}', ${T}, '${randomUUID()}', '${randomUUID()}', '${randomUUID()}',
           '${randomUUID()}', '${status}', '${source}', 0, ${amount}, ${amount === "NULL" ? "NULL" : "'AED'"},
           '${policy}', now() + interval '1 day', ${hold}, now(), now())`,
      );
    await expect(base("held", "pack", "NULL", "NULL")).rejects.toThrow(/booking_fundings_hold/);
    await expect(base("reserved", "payg", "NULL", "NULL")).rejects.toThrow(/booking_fundings_payg/);
    await base("reserved", "payg", "NULL", "5000");
  });
});

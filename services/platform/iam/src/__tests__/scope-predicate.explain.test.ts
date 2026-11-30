import { scopePredicate } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { Pool, type PoolClient } from "pg";

import { db } from "../infra/database";

/*
 * The scope predicate's plan. `scopePredicate()` emits an OR-expansion of `<@` so Postgres
 * answers it with a BitmapOr over one GiST index scan per granted path. Measured on a scratch
 * copy of the scoped-table shape (a temp table the test session owns, so it can be analysed):
 * 20k rows over a 3-level tree.
 */

type PlanNode = { "Node Type": string; "Index Name"?: string; Plans?: PlanNode[] };

function nodes(p: PlanNode): PlanNode[] {
  return [p, ...(p.Plans ?? []).flatMap(nodes)];
}

async function plan(tx: PoolClient, sql: string, params: unknown[]) {
  const r = await tx.query<{ "QUERY PLAN": { Plan: PlanNode }[] }>(
    `EXPLAIN (FORMAT JSON) ${sql}`,
    params,
  );
  return nodes(r.rows[0]!["QUERY PLAN"][0]!.Plan);
}

describe("scopePredicate EXPLAIN", () => {
  it("uses BitmapOr over GiST index scans; the array-on-the-left form seq-scans", async () => {
    const pool = new Pool({ connectionString: db.connectionString, max: 1 });
    const tx = await pool.connect();
    try {
      await tx.query("BEGIN");
      await tx.query(
        "CREATE TEMP TABLE scoped_probe (id serial PRIMARY KEY, scope_path ltree NOT NULL) ON COMMIT DROP",
      );
      await tx.query(`
        INSERT INTO scoped_probe (scope_path)
        SELECT ('elite.org' || (i % 4) || '.branch' || (i % 25) || '.team' || (i % 400))::ltree
        FROM generate_series(1, 20000) AS i`);
      await tx.query(
        "CREATE INDEX scoped_probe_scope_path_gist ON scoped_probe USING GIST (scope_path)",
      );
      await tx.query("ANALYZE scoped_probe");

      const pred = scopePredicate([
        "elite.org1.branch5",
        "elite.org2.branch6",
        "elite.org3.branch7.team7",
      ]);
      const orPlan = await plan(tx, `SELECT id FROM scoped_probe WHERE ${pred.sql}`, pred.params);
      const types = orPlan.map((n) => n["Node Type"]);
      expect(types).toContain("BitmapOr");
      const indexScans = orPlan.filter((n) => n["Node Type"] === "Bitmap Index Scan");
      expect(indexScans.length).toBe(3);
      expect(indexScans.every((n) => n["Index Name"] === "scoped_probe_scope_path_gist")).toBe(
        true,
      );
      expect(types).not.toContain("Seq Scan");

      const anyPlan = await plan(
        tx,
        "SELECT id FROM scoped_probe WHERE scope_path <@ ANY($1::ltree[])",
        [pred.params],
      );
      // Measured on Postgres 18.3: `<@ ANY(array)` also reaches the GiST index (one Bitmap Index
      // Scan with the array as a ScalarArrayOp). Kept as a recorded observation, not a contract:
      // the OR-expansion is the form we emit and pin.
      expect(anyPlan.some((n) => n["Index Name"] === "scoped_probe_scope_path_gist")).toBe(true);
      const arrPlan = await plan(
        tx,
        "SELECT id FROM scoped_probe WHERE $1::ltree[] @> scope_path",
        [pred.params],
      );
      // The array-on-the-left form has no GiST operator: it always seq-scans.
      expect(arrPlan.map((n) => n["Node Type"])).toContain("Seq Scan");

      const none = scopePredicate([]);
      expect(none.sql).toBe("false");
    } finally {
      await tx.query("ROLLBACK");
      tx.release();
      await pool.end();
    }
  });
});

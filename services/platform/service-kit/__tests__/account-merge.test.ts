import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import {
  changedAny,
  mergeAuditMessage,
  mergedPairOf,
  mergeTenantsOf,
  moveParams,
  moveStatements,
  RECORDS_MERGED_ACTION,
  type AccountMergedFacts,
} from "../account-merge";

/*
 * ACA-2777: the shared core of the `account-merged` subscribers. Pure: the SQL each move runs, the
 * values in their order, the pair and academies read from the message, and the audit line.
 */

const kept = newPublicId("user");
const merged = newPublicId("user");
const t1 = newPublicId("tenant");
const t2 = newPublicId("tenant");
const msg = (over: Partial<AccountMergedFacts> = {}): AccountMergedFacts => ({
  version: 1,
  mergeId: "0193c2f0-0000-7000-8000-000000000001",
  keptUserId: kept,
  mergedUserId: merged,
  tenantIds: [t1],
  ...over,
});

describe("moveStatements", () => {
  it("moves every row of B when no unique key holds the user", () => {
    const s = moveStatements({ table: "invoices", column: "payer_user_id" });
    expect(s.drop).toBeNull();
    expect(s.move).toContain("UPDATE invoices SET payer_user_id = ?::uuid");
    expect(s.move).toContain(
      "tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid",
    );
    expect(s.move).toContain("payer_user_id = ?::uuid RETURNING 1");
  });

  it("drops B's row first where A already holds the same unique key", () => {
    const s = moveStatements({
      table: "guardian_links",
      column: "user_id",
      unique: ["athlete_id"],
    });
    expect(s.drop).toContain("DELETE FROM guardian_links AS b");
    expect(s.drop).toContain("a.athlete_id IS NOT DISTINCT FROM b.athlete_id");
    expect(s.drop).toContain("a.tenant_id = b.tenant_id");
    expect(s.drop).toContain(
      "b.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid",
    );
  });

  it("a unique key of the user alone compares within the academy only", () => {
    const s = moveStatements({ table: "guardians", column: "user_id", unique: [] });
    expect(s.drop).toContain("a.user_id = ?::uuid AND a.tenant_id = b.tenant_id)");
  });

  it("applies a partial index's predicate to both rows", () => {
    const s = moveStatements({
      table: "workforce_assignments",
      column: "staff_id",
      unique: ["shift_id"],
      uniqueWhere: (r) => `${r}.status <> 'released'`,
    });
    expect(s.drop).toContain("AND (b.status <> 'released')");
    expect(s.drop).toContain("AND (a.status <> 'released')");
  });

  it("a global table has no tenant predicate", () => {
    const s = moveStatements({ table: "family_invite_inbox", column: "user_id", global: true });
    expect(s.move).not.toContain("current_setting");
    expect(s.move).toContain("WHERE true AND user_id = ?::uuid");
  });

  it("a public-id column binds text, not a uuid", () => {
    const s = moveStatements({
      table: "account_members",
      column: "user_id",
      holds: "public",
      global: true,
    });
    expect(s.move).toMatch(/SET user_id = \?\s+WHERE/);
    expect(s.move).not.toContain("::uuid");
  });

  it("replaces B in an array once, without a second A", () => {
    const s = moveStatements({
      table: "team_refs",
      column: "coach_user_ids",
      holds: "public_array",
    });
    expect(s.drop).toBeNull();
    expect(s.move).toContain("array_agg(DISTINCT x)");
    expect(s.move).toContain("array_replace(coach_user_ids, ?, ?)");
    expect(s.move).toContain("? = ANY(coach_user_ids)");
  });

  it("refuses a name that is not a plain identifier", () => {
    expect(() => moveStatements({ table: "x; DROP TABLE y", column: "user_id" })).toThrow();
    expect(() => moveStatements({ table: "t", column: "user_id", unique: ["a b"] })).toThrow();
  });
});

describe("moveParams", () => {
  const pair = mergedPairOf(msg());
  it("binds B then A to drop, A then B to move", () => {
    expect(pair).not.toBeNull();
    if (!pair) return;
    const p = moveParams({ table: "t", column: "user_id", unique: [] }, pair);
    expect(p.drop).toEqual([pair.from.uuid, pair.to.uuid]);
    expect(p.move).toEqual([pair.to.uuid, pair.from.uuid]);
  });
  it("binds public ids for a public column and three values for an array", () => {
    if (!pair) return;
    expect(moveParams({ table: "t", column: "c", holds: "public" }, pair).move).toEqual([
      pair.to.id,
      pair.from.id,
    ]);
    expect(moveParams({ table: "t", column: "c", holds: "uuid_array" }, pair).move).toEqual([
      pair.from.uuid,
      pair.to.uuid,
      pair.from.uuid,
    ]);
  });
});

describe("mergedPairOf", () => {
  it("reads B as from and A as to", () => {
    const pair = mergedPairOf(msg());
    expect(pair?.from.id).toBe(merged);
    expect(pair?.to.id).toBe(kept);
  });
  it("is null for another version, a bad id or one account twice", () => {
    expect(mergedPairOf(msg({ version: 2 }))).toBeNull();
    expect(mergedPairOf(msg({ keptUserId: "nope" }))).toBeNull();
    expect(mergedPairOf(msg({ mergedUserId: kept }))).toBeNull();
  });
});

describe("mergeTenantsOf", () => {
  it("unions the message's academies with the service's own, once each, ids only", () => {
    const own = mergeTenantsOf(msg({ tenantIds: [t1, t1, "junk"] }), [t2, t1]);
    expect(own).toEqual([t1, t2].sort());
  });
});

describe("mergeAuditMessage", () => {
  it("names the kept account, the merged one and counts only, keyed per merge and academy", () => {
    const m = mergeAuditMessage(t1, "people", msg(), { moved: 3, dropped: 1 });
    expect(m.action).toBe(RECORDS_MERGED_ACTION);
    expect(m.target.id).toBe(kept);
    expect(m.actor.role).toBe("system");
    expect(m.changes.map((c) => c.field)).toEqual(["mergedUserId", "rowsMoved", "rowsDropped"]);
    expect(m.dedupeKey).toBe(`people.merged:${t1}:${msg().mergeId}`);
    expect(changedAny({ moved: 0, dropped: 0 })).toBe(false);
    expect(changedAny({ moved: 0, dropped: 1 })).toBe(true);
  });
});

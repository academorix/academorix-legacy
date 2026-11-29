import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { COVERAGE_EXEMPT } from "../../../../lib/seed/coverage-exempt";
import { TOP_UP_FILLED_TABLES } from "../../../../lib/seed/top-up";
import { communityWorld, post, type CommunityWorld } from "./test-world";

/*
 * The community's part of the demo top-up (lib/seed/top-up.ts, tenancy/demo-topup-community.ts):
 * its demo coverage counts per academy (tenant isolation), and the seed coverage list names exactly
 * this service's real tables, so a table added later fails here until it is filled or excused.
 */

let A: CommunityWorld;
let B: CommunityWorld;

beforeAll(async () => {
  A = await communityWorld("cmdsa");
  B = await communityWorld("cmdsb");
  await post(A.owner, A.rootPath, { body: "Only A has this post" });
});

const rowsOf = async (tenantIds: string[]) =>
  new Map((await community.demoCoverage({ tenantIds })).tables.map((t) => [t.table, t.rows]));

describe("community demo coverage", () => {
  it("counts an academy's own rows only: B sees none of A's posts", async () => {
    expect((await rowsOf([A.tenantId])).get("posts")).toBeGreaterThan(0);
    expect((await rowsOf([B.tenantId])).get("posts")).toBe(0);
    expect((await rowsOf([B.tenantId])).get("comments")).toBe(0);
  });

  it("the top-up's tables are real tables of this service, and every one is excused in the base seed", async () => {
    const tables = new Set(
      (await community.demoCoverage({ tenantIds: [A.tenantId] })).tables.map((t) => t.table),
    );
    for (const t of TOP_UP_FILLED_TABLES.community) expect(tables, t).toContain(t);
    const listed = Object.keys(COVERAGE_EXEMPT)
      .filter((k) => k.startsWith("community."))
      .map((k) => k.slice("community.".length));
    // The base run never fills the community (the top-up does): every tenant-owned table is excused,
    // and nothing excused is a table that no longer exists.
    expect(listed.filter((t) => !tables.has(t))).toEqual([]);
    expect([...tables].filter((t) => !listed.includes(t))).toEqual([]);
  });
});

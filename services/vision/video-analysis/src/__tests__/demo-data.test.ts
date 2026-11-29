import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { video_analysis } from "~encore/clients";

import { COVERAGE_EXEMPT } from "../../../../lib/seed/coverage-exempt";
import { TOP_UP_FILLED_TABLES } from "../../../../lib/seed/top-up";
import { idem } from "../../../../lib/testing";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * The video service's part of the demo top-up (lib/seed/top-up.ts, tenancy/demo-topup-video.ts):
 * its demo coverage counts per academy (tenant isolation), and the seed coverage list names exactly
 * this service's real tables, so a table added later fails here until it is filled or excused.
 */

let A: VideoWorld;
let B: VideoWorld;

beforeAll(async () => {
  A = await videoWorld("vdda");
  B = await videoWorld("vddb");
  await setTenantFlag(A.tenantId, "video.analysis", true);
  await video_analysis.createVideoMatch(
    { idempotencyKey: idem(), fixtureId: A.fixtureId },
    { authData: A.coach },
  );
});
afterAll(async () => {
  await setTenantFlag(A.tenantId, "video.analysis", null);
});

const rowsOf = async (tenantIds: string[]) =>
  new Map((await video_analysis.demoCoverage({ tenantIds })).tables.map((t) => [t.table, t.rows]));

describe("video demo coverage", () => {
  it("counts an academy's own rows only: B sees none of A's match", async () => {
    expect((await rowsOf([A.tenantId])).get("video_matches")).toBe(1);
    expect((await rowsOf([B.tenantId])).get("video_matches")).toBe(0);
    expect((await rowsOf([A.tenantId, B.tenantId])).get("video_matches")).toBe(1);
  });

  it("the top-up's tables are real tables of this service, and every one is excused in the base seed", async () => {
    const answer = await video_analysis.demoCoverage({ tenantIds: [A.tenantId] });
    expect(answer.service).toBe("video-analysis");
    const tables = new Set(answer.tables.map((t) => t.table));
    for (const t of TOP_UP_FILLED_TABLES["video-analysis"]) expect(tables, t).toContain(t);
    const listed = Object.keys(COVERAGE_EXEMPT)
      .filter((k) => k.startsWith("video-analysis."))
      .map((k) => k.slice("video-analysis.".length));
    // The base run never analyses a match (the top-up does): every tenant-owned table is excused,
    // and nothing excused is a table that no longer exists.
    expect(listed.filter((t) => !tables.has(t))).toEqual([]);
    expect([...tables].filter((t) => !listed.includes(t))).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";

/*
 * EVIDENCE, the tabs' counts follow the list's narrowing (board CcEvidenceQueue): with a filter
 * chosen, each tab's count is the number of rows the tab lists. Unnarrowed, the waiting count is
 * the queue's own (the rail's badge), which also counts items the sample cannot name.
 */

describe.each(["auth_nysa", "auth_cryso"] as const)("evidence counts (%s)", (authorityId) => {
  const make = async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId, storage: null });
    const official = (await api.demo!.listDemoOfficials()).find(
      (o) => o.role === "head_of_licensing",
    );
    await api.demo!.signInAs({ officialId: official!.id, idempotencyKey: "evidence-counts-test" });
    return api;
  };

  it("keeps the queue's own figure, and the rail's badge, when nothing narrows", async () => {
    const api = await make();
    const list = await api.listEvidence({ limit: 100 });
    expect(list.counts.waiting).toBe(list.summary.waiting);
    expect(list.counts.escalated).toBe(list.summary.escalated);
    const decided = await api.listEvidence({ tab: "decided", limit: 100 });
    expect(decided.counts.decided).toBe(decided.items.length);
    expect(decided.counts.waiting).toBe(list.counts.waiting);
  });

  it("counts the rows each tab lists once a filter narrows the list", async () => {
    const api = await make();
    const all = await api.listEvidence({ limit: 100 });
    const offices = [...new Set(all.items.map((r) => r.officeId))];
    expect(offices.length).toBeGreaterThan(0);
    const reviewers = ["unassigned", ...all.reviewers.map((r) => r.id)];
    const narrowings = [
      ...offices.map((scope) => ({ scope })),
      ...reviewers.map((reviewer) => ({ reviewer })),
      { q: "a" },
      { pillar: all.items[0]!.pillar },
    ];
    for (const narrowing of narrowings) {
      const head = await api.listEvidence({ ...narrowing, limit: 100 });
      for (const tab of ["waiting", "escalated", "decided"] as const) {
        const rows = await api.listEvidence({ ...narrowing, tab, limit: 100 });
        expect(rows.items.length, `${tab} ${JSON.stringify(narrowing)}`).toBe(head.counts[tab]);
        expect(rows.total).toBe(head.counts[tab]);
        expect(rows.counts).toEqual(head.counts);
      }
    }
  });
});

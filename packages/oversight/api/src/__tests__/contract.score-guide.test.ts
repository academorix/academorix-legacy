import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError } from "../index";

/*
 * SCORE GUIDE (boards CcScoreMap*), in the style of contract.test.ts, for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `guide-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    },
  };
}

describe.each(AUTHORITIES)("score guide (%s)", (authorityId) => {
  it("sends the pack's seven pillars, 28 standards and six gates, and the bands", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const g = await api.getScoreGuide();
    expect(g.pack).toMatchObject({ version: "3", standards: 28, gates: 6 });
    expect(g.pillars.map((p) => p.weight)).toEqual([15, 20, 20, 15, 10, 10, 10]);
    expect(g.pillars.reduce((n, p) => n + p.weight, 0)).toBe(100);
    expect(g.pillars.flatMap((p) => p.standards)).toHaveLength(28);
    expect(g.gates.standards).toHaveLength(6);
    expect(g.bands.map((b) => [b.band, b.academies])).toEqual([
      ["meets", 121],
      ["improving", 41],
      ["below", 16],
      ["provisional", 23],
    ]);
    expect(g.computation.total).toEqual({ exact: 85.9, shown: 86 });
    expect(g.computation.pillar.parts.reduce((n, p) => n + p.points, 0)).toBeCloseTo(17.1, 5);
    expect(g.hardCases.tooFew.points).toBe(49);
    expect(g.gates.failed).not.toBeNull();
  });

  it("is worked on the asked academy's points, which add up to its score", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const elite = rows.find((r) => /elite/.test(r.academy.id))!.academy.id;
    const g = await api.getScoreGuide({ academyId: elite });
    expect(g.academy.score).toBe(86);
    expect(g.pillars.reduce((n, p) => n + (p.points ?? 0), 0)).toBe(86);
    expect(g.history).toHaveLength(6);
    const padel = rows.find((r) => /padel/.test(r.academy.id))!.academy.id;
    const none = await api.getScoreGuide({ academyId: padel });
    expect(none.pillars.every((p) => p.points === null)).toBe(true);
  });

  it("answers an academy outside reach not_found, and no child's figure is in it", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const all = (await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id);
    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const outside = all.find((id) => !mine.has(id))!;
    const error = await api.getScoreGuide({ academyId: outside }).catch((e: unknown) => e);
    expect(isApiError(error, "not_found")).toBe(true);
    const own = await api.getScoreGuide();
    expect(own.bands.reduce((n, b) => n + b.academies, 0)).toBeLessThan(203);
    expect(JSON.stringify(own)).not.toMatch(/athlete|dateOfBirth/);
  });
});

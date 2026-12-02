import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { COMPARE_MAX, isApiError } from "../index";

/*
 * COMPARE (board CcCompare), in the style of contract.test.ts: written against `OversightApi`,
 * run for both sample authorities. Up to four academies, each inside reach; counts of children
 * and rates arrive suppressed.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `compare-test-${(n += 1)}`;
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

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

describe.each(AUTHORITIES)("compare (%s)", (authorityId) => {
  it("sets academies side by side in the order asked, with their pillars and standing", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const id = (re: RegExp) => rows.find((r) => re.test(r.academy.id))!.academy.id;
    const asked = [id(/falcons/), id(/elite/), id(/gymnastics/)];
    const compare = await api.getCompare({ academyIds: asked });
    expect(compare.columns.map((c) => c.academy.id)).toEqual(asked);
    expect(compare.room).toBe(COMPARE_MAX - 3);
    expect(compare.pack.version).toBe("3");
    const elite = compare.columns[1]!;
    expect(elite.score).toBe(86);
    expect(elite.band).toBe("meets");
    expect(elite.pillars!.map((p) => [p.points, p.weight])).toEqual([
      [14, 15],
      [17, 20],
      [19, 20],
      [13, 15],
      [8, 10],
      [8, 10],
      [7, 10],
    ]);
    expect(elite.pillars!.reduce((n, p) => n + p.points, 0)).toBe(86);
    const falcons = compare.columns[0]!;
    expect(falcons.score).toBe(54);
    expect(falcons.licence.status).toBe("conditions");
    expect(falcons.licence.conditions.length).toBeGreaterThan(0);
    // A rate that would give a small remainder away is `tooFew` where the floor is higher.
    expect(["value", "tooFew"]).toContain(falcons.safety.ratio!.rate.kind);
    expect(falcons.safety.ratio!.alertOpen).toBe(true);
    expect(elite.safety.ratio!.sessions).toBe(642);
    expect(elite.safety.ratio!.alertOpen).toBe(false);
    expect(compare.columns.map((c) => c.safety.ratio?.rate.kind)).toContain("value");
    expect(elite.family).toEqual({ answers: 63, families: 290, needed: 20 });
    expect(compare.sportStandards.map((s) => s.key)).toEqual(["pool_checks", "apparatus_checks"]);
    const pool = compare.sportStandards[0]!.status;
    expect(pool[elite.academy.id]!.status).toBe("met");
    expect(pool[falcons.academy.id]!.status).toBe("not_applicable");
  });

  it("shows a small staff as too few for a rate, and an applicant with no score", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const ids = rows
      .filter((r) => /elite|handball|swim_new/.test(r.academy.id))
      .map((r) => r.academy.id);
    const compare = await api.getCompare({ academyIds: ids });
    const handball = compare.columns.find((c) => /handball/.test(c.academy.id))!;
    expect(handball.athletes).toBeNull();
    expect(handball.score).toBeNull();
    expect(handball.pillars).toBeNull();
    expect(handball.staff).toBeNull();
    const elite = compare.columns.find((c) => /elite/.test(c.academy.id))!;
    expect(elite.staff).toMatchObject({ verified: 11, of: 14, rate: { kind: "tooFew" } });
    const swim = compare.columns.find((c) => /swim_new/.test(c.academy.id))!;
    expect(swim.band).toBe("provisional");
    // A count of athletes is a Count: under the floor it is suppressed.
    for (const c of compare.columns.filter((col) => col.athletes))
      expect(["value", "suppressed"]).toContain(c.athletes!.kind);
    expect(JSON.stringify(compare)).not.toMatch(/athleteName|dateOfBirth/);
  });

  it("asks for one to four academies, each once", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id);
    const none = await failure(() => api.getCompare({ academyIds: [] }));
    expect(isApiError(none, "invalid_argument")).toBe(true);
    const many = await failure(() =>
      api.getCompare({ academyIds: rows.slice(0, COMPARE_MAX + 1) }),
    );
    expect(isApiError(many, "invalid_argument")).toBe(true);
    const twice = await api.getCompare({ academyIds: [rows[0]!, rows[0]!] });
    expect(twice.columns).toHaveLength(1);
    expect(twice.room).toBe(COMPARE_MAX - 1);
    const four = await api.getCompare({ academyIds: rows.slice(0, COMPARE_MAX) });
    expect(four.room).toBe(0);
  });

  it("refuses the whole comparison when one academy is outside reach, as for an unknown one", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const all = (await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id);
    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const inside = all.find((id) => mine.has(id))!;
    const outside = all.find((id) => !mine.has(id))!;
    const unknown = await failure(() => api.getCompare({ academyIds: [inside, "aca_none"] }));
    const refused = await failure(() => api.getCompare({ academyIds: [inside, outside] }));
    expect(isApiError(unknown, "not_found")).toBe(true);
    expect(isApiError(refused, "not_found")).toBe(true);
    expect(isApiError(refused) && refused.message).toBe(isApiError(unknown) ? unknown.message : "");
    expect((await api.getCompare({ academyIds: [inside] })).columns).toHaveLength(1);
    // A role without the academies section has nothing to compare.
    const gone = make(authorityId);
    await gone.signInAs("auditor");
    expect(isApiError(await failure(() => gone.api.getCompare({ academyIds: [inside] })))).toBe(
      true,
    );
  });
});

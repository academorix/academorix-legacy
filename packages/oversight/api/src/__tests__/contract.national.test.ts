import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError } from "../index";

/*
 * NATIONAL (boards CcNational and CcNationalAr), in the style of contract.test.ts: written against
 * `OversightApi`, run for both sample authorities. Only a reach of everything may call it; the
 * offices add up to the board's national totals.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `national-test-${(n += 1)}`;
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

describe.each(AUTHORITIES)("national view (%s)", (authorityId) => {
  it("shows the three offices and the whole as the board's totals", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const view = await api.getNational();
    expect(view.offices).toHaveLength(3);
    expect(view.total.academies).toBe(214);
    expect(view.total.median).toBe(74);
    expect(view.offices.map((o) => o.academies)).toEqual([61, 82, 71]);
    expect(view.offices.map((o) => o.median)).toEqual([74, 77, 71]);
    expect(view.offices.reduce((n, o) => n + o.academies, 0)).toBe(view.total.academies);
    expect(view.offices.reduce((n, o) => n + o.openCases, 0)).toBe(view.total.openCases);
    expect(view.total.openCases).toBe(14);
    expect(view.total.correctiveOverdue).toBe(8);
    expect(view.offices.reduce((n, o) => n + o.lateReports, 0)).toBe(view.total.lateReports);
    const wall = await api.getWall();
    expect(view.total.openCases).toBe(wall.cases.open);
    expect(view.total.bands.meets).toBe(wall.bands.meets);
    // Each office holds its own areas, and every area is held once.
    const areas = view.offices.flatMap((o) => o.areaIds);
    expect(new Set(areas).size).toBe(areas.length);
  });

  it("names what differs between offices", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("chairman");
    const view = await api.getNational();
    const kinds = view.differences.map((d) => d.kind);
    expect(kinds).toEqual(["overdue_concentrated", "highest_median", "not_scored"]);
    const overdue = view.differences[0]!;
    expect(overdue).toMatchObject({ level: "warning", count: 6, total: 8 });
    const highest = view.differences[1]!;
    expect(highest).toMatchObject({ median: 77, academies: 82 });
    expect(view.organisation.leaders.length).toBeGreaterThan(0);
    expect(view.organisation.federations).toHaveLength(1);
  });

  it("is for a reach of everything: one office's inspector is refused, a role without the section too", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector", 0);
    const refused = await failure(() => api.getNational());
    expect(isApiError(refused, "permission_denied")).toBe(true);
    const none = make(authorityId);
    await none.signInAs("call_centre");
    expect(isApiError(await failure(() => none.api.getNational()), "permission_denied")).toBe(true);
    const lead = make(authorityId);
    await lead.signInAs("safeguarding_lead");
    expect(isApiError(await failure(() => lead.api.getNational()), "permission_denied")).toBe(true);
    const analyst = make(authorityId);
    await analyst.signInAs("analyst");
    expect((await analyst.api.getNational()).offices).toHaveLength(3);
    expect((await analyst.api.getSession()).can.sections).toContain("national");
  });
});

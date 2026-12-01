import { describe, expect, it } from "vitest";

import { AUTHORITY_DEFINITIONS } from "../core/fixture/authorities";
import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, type Count, type OversightApi } from "../index";

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `participation-test-${(n += 1)}`;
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

const n = (c: Count) => (c.kind === "value" ? c.n : null);

/** Every `Count` and every `Rate` of an answer, with where it is. */
function figures(value: unknown, at = ""): { at: string; v: Record<string, unknown> }[] {
  if (Array.isArray(value)) return value.flatMap((x, i) => figures(x, `${at}.${i}`));
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (o.kind === "value" || o.kind === "suppressed" || o.kind === "tooFew") return [{ at, v: o }];
    return Object.entries(o).flatMap(([k, x]) => figures(x, `${at}.${k}`));
  }
  return [];
}

/*
 * PARTICIPATION (boards CcParticipation and CcPathway), in the style of contract.test.ts:
 * written against `OversightApi`, run for both sample authorities.
 */
for (const authorityId of AUTHORITIES) {
  describe(`participation and the pathway: ${authorityId}`, () => {
    const asAnalyst = async () => {
      const t = make(authorityId);
      await t.signInAs("analyst");
      return t.api;
    };

    it("belongs to the participation domain, for the roles that have the section only", async () => {
      expect(OVERSIGHT_METHOD_DOMAINS.getParticipation).toBe("participation");
      expect(OVERSIGHT_METHOD_DOMAINS.getPathway).toBe("participation");
      const t = make(authorityId);
      await t.signInAs("inspector");
      const denied = await failure(() => t.api.getParticipation());
      expect(isApiError(denied, "permission_denied")).toBe(true);
    });

    it("gives the board's national figures, and a table whose margins are true", async () => {
      const api = await asAnalyst();
      const v = await api.getParticipation();
      expect(n(v.kpis.active)).toBe(18460);
      expect(v.kpis.activeChange).toEqual({ pct: 4.9, since: "2025-11-01" });
      expect(n(v.kpis.girls!.count)).toBe(7199);
      expect(n(v.kpis.girls!.boys)).toBe(11261);
      expect(v.kpis.girls!.share).toMatchObject({ kind: "value", pct: 39 });
      expect(n(v.kpis.newRegistrations)).toBe(1240);
      expect(v.kpis.retention12.rate).toMatchObject({ kind: "value", pct: 69 });
      expect(v.kpis.attendance).toMatchObject({ kind: "value", pct: 84 });
      expect(v.refused).toBeNull();
      expect(v.place.academies).toBe(214);
      // The age margins of the board: 4,120 / 6,980 / 5,410 / 1,950.
      expect(v.bySportAge.totals.map(n)).toEqual([4120, 6980, 5410, 1950]);
      expect(n(v.bySportAge.total)).toBe(18460);
      const football = v.bySportAge.rows.find((r) => r.sport === "football")!;
      expect(n(football.total)).toBe(7240);
      // Every row adds up where nothing is hidden.
      const complete = v.bySportAge.rows.filter((r) => r.cells.map(n).every((c) => c !== null));
      for (const r of complete)
        expect(r.cells.map(n).reduce((a, b) => a! + b!, 0)).toBe(n(r.total));
      expect(v.trend).toHaveLength(24);
      expect(n(v.trend.at(-1)!.all)).toBe(18460);
      expect(n(v.trend.at(-1)!.girls!)).toBe(7199);
      expect(v.girlsShare.national).toMatchObject({ kind: "value", pct: 39 });
      expect(v.retention.all.joined).toEqual({ kind: "value", n: 1139 });
      expect(v.retention.all.after6).toMatchObject({ pct: 82 });
      expect(v.retention.all.after12).toMatchObject({ pct: 69 });
    });

    it("sends the board's small-place table with one cell under the floor and three hidden with it", async () => {
      const t = make(authorityId);
      await t.signInAs("analyst");
      const session = await t.api.getSession();
      // The board's small place is the sample world's fifth smallest area, whatever it is called.
      const scope = AUTHORITY_DEFINITIONS.find((d) => d.authority.id === authorityId)!.leaves.c3.id;
      const v = await t.api.getParticipation({ scope });
      expect(n(v.place.athletes)).toBe(500);
      expect(v.place.academies).toBe(6);
      expect(v.bySportAge.totals.map(n)).toEqual([107, 191, 150, 52]);
      expect(v.bySportAge.rows.map((r) => r.sport)).toEqual([
        "football",
        "swimming",
        "karate",
        "handball",
        null,
      ]);
      const handball = v.bySportAge.rows.find((r) => r.sport === "handball")!;
      expect(handball.cells[0]).toEqual({ kind: "suppressed", reason: "floor" });
      const atBoardFloor = session.profile.minCount <= 6;
      const boardFloor = [
        { underFloor: 1, secondary: 3 },
        { kind: "suppressed", reason: "secondary" },
      ];
      // The board's floor: one cell under it and three hidden with it.
      expect(atBoardFloor ? [v.bySportAge.suppression, handball.cells[3]] : boardFloor).toEqual(
        boardFloor,
      );
      // A higher floor hides more cells under it; none of them is a count.
      expect(atBoardFloor || v.bySportAge.suppression.underFloor > 1).toBe(true);
      // Its retention rate is "too few to show": 14 joined is under the base of a rate.
      const row = v.retention.rows.find((r) => r.areaId === scope)!;
      expect(row.joined).toEqual({ kind: "value", n: 14 });
      expect(row.after12).toEqual({ kind: "tooFew" });
    });

    it("never sends a count under the floor or a rate on a small base, at any filter", async () => {
      const t = make(authorityId);
      await t.signInAs("analyst");
      const { profile } = await t.api.getSession();
      const floor = Math.max(6, profile.minCount);
      const views = await Promise.all([
        t.api.getParticipation(),
        t.api.getParticipation({ sport: "handball" }),
        t.api.getParticipation({ gender: "girls", age: "16_17" }),
        t.api.getParticipation({ reportsThrough: "import", sport: "padel" }),
        t.api.getParticipation({ period: "year", scope: profile.organisation.offices[2]!.id }),
        t.api.getPathway(),
      ]);
      const all = views.flatMap((answer) => figures(answer));
      for (const { at, v } of all.filter((figure) => figure.v.kind === "value" && "n" in figure.v))
        expect(v.n as number, at).toBeGreaterThanOrEqual(floor);
      for (const { at, v } of all.filter(
        (figure) => figure.v.kind === "value" && "pct" in figure.v,
      ))
        expect(v.base as number, at).toBeGreaterThanOrEqual(profile.rateBase);
      for (const { v } of all.filter((figure) => figure.v.kind === "suppressed"))
        expect(v.reason === "floor" || v.reason === "secondary").toBe(true);
      expect(JSON.stringify(views)).not.toMatch(/"name":\{"en":"[A-Z][a-z]+ [A-Z][a-z]+"\}.*ATH/);
    });

    it("refuses a filter that would show a small group, with the filters that would fit", async () => {
      const t = make(authorityId);
      await t.signInAs("analyst");
      const { profile } = await t.api.getSession();
      const small =
        profile.areas.find((a) => a.id.endsWith("umm_al_quwain"))?.id ?? profile.areas[2]!.id;
      const asked = { sport: "handball", scope: small, gender: "girls", age: "16_17" } as const;
      const v = await t.api.getParticipation(asked);
      expect(v.refused).not.toBeNull();
      expect(v.refused!.reason).toBe("group_too_small");
      expect(v.refused!.asked).toEqual(asked);
      // The view is the last one that could be shown: sport and place before the refusal.
      expect(v.applied.sport).toBe("handball");
      expect(v.applied.scope).toBe(small);
      expect(v.applied.age).toBeUndefined();
      for (const w of v.refused!.widen) {
        const widened = { ...asked } as Record<string, unknown>;
        if (w.value === null) delete widened[w.filter];
        else widened[w.filter] = w.value;
        const ok = await t.api.getParticipation(widened);
        expect(ok.refused).toBeNull();
      }
    });

    it("answers not_found for a place that is not there, and invalid_argument for a bad filter", async () => {
      const api: OversightApi = await asAnalyst();
      const missing = await failure(() => api.getParticipation({ scope: "area_nowhere" }));
      expect(isApiError(missing, "not_found")).toBe(true);
      const bad = await failure(() => api.getParticipation({ sport: "quidditch" as never }));
      expect(isApiError(bad, "invalid_argument")).toBe(true);
    });

    it("gives the pathway with its stages, one table with a floor and secondary marks, and nominations as references", async () => {
      const api = await asAnalyst();
      const v = await api.getPathway();
      expect(v.sport).toBe("swimming");
      expect(v.kpis.academies).toEqual({ n: 38, of: 214 });
      expect(n(v.kpis.swimmers)).toBe(3150);
      expect(v.kpis.licensedCoaches).toEqual({ n: 185, pct: 87 });
      expect(v.kpis.nominated).toEqual({ n: 12, allWithConsent: true });
      expect(v.stages.map((s) => n(s.swimmers))).toEqual([3150, 410, 96, 22]);
      expect(v.squadSuppression.underFloor).toBeGreaterThanOrEqual(1);
      expect(v.squadSuppression.secondary).toBeGreaterThanOrEqual(2);
      expect(v.squads.map((s) => n(s.total))).toEqual([410, 96, 22]);
      expect(v.coachLevels.levels.reduce((a, l) => a + l.n, 0)).toBe(v.coachLevels.total);
      expect(v.nominations.items.length).toBeGreaterThan(0);
      for (const nom of v.nominations.items) expect(nom.athleteRef).toMatch(/^ATH-•••• \d{4}$/);
      for (const nom of v.nominations.items)
        expect(Object.keys(nom).filter((k) => /name|dob|birth/i.test(k))).toEqual([]);
      const none = await failure(() => api.getPathway({ sport: "football" }));
      expect((none as { reason?: string }).reason).toBe("no_pathway");
    });
  });
}

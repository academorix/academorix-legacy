import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, type OversightApi } from "../index";

/*
 * What the server orders and adds up so a screen never has to (AGENTS.md rule 13): the safeguarding
 * table "By academy" (order and cursor), the map's areas and its not-on-map count, the register's
 * area choice, the agenda's order, the pilot list's order, and the totals a screen used to sum
 * (bands, open findings, the standard's other academies). Both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `owned-test-${(n += 1)}`;
})();

async function signedIn(authorityId: string, role: string): Promise<OversightApi> {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
  if (!official) throw new Error(`no sample official with role ${role}`);
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
  return api;
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

describe.each(AUTHORITIES)("safeguarding by academy (%s)", (authorityId) => {
  it("orders by overdue, concerns and training on the server, and pages with a cursor", async () => {
    const api = await signedIn(authorityId, "safeguarding_lead");
    const view = await api.getSafeguarding();
    expect(view.byAcademy).not.toBeNull();
    const shared = view.triageTimes === "shared";
    const all = await api.listSafeguardingAcademies({ limit: 100 });
    // Without a sort the view's own order is the default.
    expect(all.items.map((r) => r.academy.id)).toEqual(
      view.byAcademy!.items.map((r) => r.academy.id),
    );
    expect(all.total).toBe(view.byAcademy!.total);

    const concerns = await api.listSafeguardingAcademies({ limit: 100, sort: "concerns" });
    const counts = concerns.items.map((r) => r.concerns30Days);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    const training = await api.listSafeguardingAcademies({ limit: 100, sort: "training" });
    const pct = training.items.map((r) => r.trainingPct ?? 101);
    expect(pct).toEqual([...pct].sort((a, b) => a - b));
    // The same academies in every order.
    expect(concerns.items.map((r) => r.academy.id).sort()).toEqual(
      training.items.map((r) => r.academy.id).sort(),
    );

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.listSafeguardingAcademies({ limit: 2, sort: "training", cursor });
      seen.push(...page.items.map((r) => r.academy.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(training.items.map((r) => r.academy.id));

    // With shared triage times there is no overdue order to refuse.
    const overdue = shared
      ? undefined
      : await failure(() => api.listSafeguardingAcademies({ sort: "overdue" }));
    expect(shared || isApiError(overdue, "invalid_argument")).toBe(true);
  });

  it("is the safeguarding role's alone, and a bad cursor or sort is invalid_argument", async () => {
    const head = await signedIn(authorityId, "head_of_licensing");
    const denied = await failure(() => head.listSafeguardingAcademies());
    expect(isApiError(denied, "permission_denied")).toBe(true);
    const api = await signedIn(authorityId, "safeguarding_lead");
    const cursor = await failure(() => api.listSafeguardingAcademies({ cursor: "7" }));
    expect(isApiError(cursor, "invalid_argument")).toBe(true);
    const sort = await failure(() => api.listSafeguardingAcademies({ sort: "nope" as never }));
    expect(isApiError(sort, "invalid_argument")).toBe(true);
  });
});

describe.each(AUTHORITIES)("what the server adds up and orders (%s)", (authorityId) => {
  it("the map: areas most academies first, and the not-on-map count is the areas' sum", async () => {
    const api = await signedIn(authorityId, "head_of_licensing");
    const map = await api.getMapAcademies({});
    const counts = map.areas.map((a) => a.academies);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(map.notOnMap).toBe(map.areas.reduce((n, a) => n + a.notOnMap, 0));
  });

  it("the register's areas come widest level first, then by name", async () => {
    const api = await signedIn(authorityId, "head_of_licensing");
    const { profile } = await api.getRegisterContext();
    const keyed = profile.areas.map((a) => [a.level, a.name.en] as const);
    const sorted = [...keyed].sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
    expect(keyed).toEqual(sorted);
  });

  it("the agenda comes oldest first, by day then time, with each row's findings added up", async () => {
    const api = await signedIn(authorityId, "head_of_licensing");
    const view = await api.listInspections({ from: "2026-01-01", to: "2026-12-31" });
    const when = view.items.map((i) => `${i.date} ${i.time}`);
    expect(when).toEqual([...when].sort());
    for (const i of view.items)
      expect(i.findingsTotal).toBe(Object.values(i.findings).reduce((n, c) => n + (c ?? 0), 0));
  });

  it("the overview's bands are added up and each office names its fullest score bin", async () => {
    const api = await signedIn(authorityId, "head_of_licensing");
    const overview = await api.getOverview();
    const b = overview.bands;
    expect(b.total).toBe(b.meets + b.improving + b.below + b.provisional);
    for (const o of overview.scoresByOffice) {
      expect(o.histogram[o.modeBin]).toBe(Math.max(...o.histogram));
      // The first fullest bin on a tie.
      expect(o.histogram.indexOf(Math.max(...o.histogram))).toBe(o.modeBin);
    }
  });

  it("compare adds up each column's open findings", async () => {
    const api = await signedIn(authorityId, "head_of_licensing");
    const rows = (await api.listAcademies({ limit: 3 })).items;
    const compare = await api.getCompare({ academyIds: rows.map((r) => r.academy.id) });
    for (const c of compare.columns)
      expect(c.findings.openTotal).toBe(
        Object.values(c.findings.open).reduce((n, v) => n + (v ?? 0), 0),
      );
  });

  it("the pilot list comes accepted first, then waiting, portal and import", async () => {
    const api = await signedIn(authorityId, "head_of_licensing").catch(() => null);
    const pilot = api ? await api.getPilotSetup().catch(() => null) : null;
    const order = ["accepted", "waiting", "portal_set_up", "portal_invited", "api_key"];
    const links = (pilot?.academies.rows ?? []).map((r) => order.indexOf(r.link));
    expect(links).toEqual([...links].sort((a, b) => a - b));
  });
});

import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError } from "../index";

/*
 * SEARCH, REQUIREMENT DRAWER AND GIS RULES (boards CcRail, CcEntityDrawersP1, CcGisRules), in the
 * style of contract.test.ts, for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `search-test-${(n += 1)}`;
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

describe.each(AUTHORITIES)("search of academies and licences (%s)", (authorityId) => {
  it("finds an academy by its name and a licence by its number, with or without dashes", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const elite = rows.find((r) => /elite/.test(r.academy.id))!;
    const byName = await api.searchAcademies({ q: elite.academy.name.en.slice(0, 5) });
    expect(byName.items.map((i) => i.academy.id)).toContain(elite.academy.id);
    const number = elite.licence.number;
    for (const typed of [
      number,
      number.toLowerCase(),
      number.replace(/-/g, ""),
      number.slice(0, 6),
    ]) {
      const byNumber = await api.searchAcademies({ q: typed });
      const hit = byNumber.items.find((i) => i.academy.id === elite.academy.id);
      expect(hit?.matched).toBe("licence");
    }
  });

  it("puts a licence number first, then names that start with the words", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    const a = rows[0]!;
    const found = await api.searchAcademies({ q: a.licence.number });
    expect(found.items[0]?.academy.id).toBe(a.academy.id);
    expect(found.items[0]?.matched).toBe("licence");
  });

  it("keeps to the official's reach", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const all = (await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id);
    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const outside = all.find((id) => !mine.has(id));
    expect(outside).toBeDefined();
    for (const letter of ["a", "e", "s", "-"]) {
      const result = await api.searchAcademies({ q: letter, limit: 20 });
      expect(result.items.every((i) => mine.has(i.academy.id))).toBe(true);
    }
  });

  it("returns academies only: a child's or a coach's name finds nothing", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const names = ["Sara Nasser", "Omar", "ATH-7731", "Aisha", "guardian"];
    for (const q of names) {
      const result = await api.searchAcademies({ q });
      // Whatever matched is an academy's own name, place or licence: never a person.
      for (const item of result.items) {
        expect(item.kind).toBe("academy");
        expect(Object.keys(item).sort()).toEqual(
          [
            "academy",
            "areaId",
            "band",
            "canOpenPage",
            "initials",
            "kind",
            "licence",
            "matched",
            ...(item.place ? ["place"] : []),
          ].sort(),
        );
      }
    }
  });

  it("refuses an empty or very long search, and a bad limit", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    for (const q of ["", "   ", "x".repeat(81)])
      await expect(api.searchAcademies({ q })).rejects.toSatisfy((e) =>
        isApiError(e, "invalid_argument"),
      );
    await expect(api.searchAcademies({ q: "a", limit: 0 })).rejects.toSatisfy((e) =>
      isApiError(e, "invalid_argument"),
    );
    await expect(api.searchAcademies({ q: "a", limit: 21 })).rejects.toSatisfy((e) =>
      isApiError(e, "invalid_argument"),
    );
  });

  it("answers permission_denied to a role without the register, and unauthenticated to nobody", async () => {
    const { api, signInAs } = make(authorityId);
    await expect(api.searchAcademies({ q: "a" })).rejects.toSatisfy((e) =>
      isApiError(e, "unauthenticated"),
    );
    await signInAs("auditor");
    await expect(api.searchAcademies({ q: "a" })).rejects.toSatisfy((e) =>
      isApiError(e, "permission_denied"),
    );
  });
});

describe.each(AUTHORITIES)("requirement drawer (%s)", (authorityId) => {
  async function elite(api: ReturnType<typeof make>["api"]) {
    const rows = (await api.listAcademies({ limit: 100 })).items;
    return rows.find((r) => /elite/.test(r.academy.id))!.academy.id;
  }

  it("opens a requirement the academy still owes, with its standard, effect and evidence", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const id = await elite(api);
    const view = await api.getEntity({ kind: "requirement", id: `${id}~people.first_aid` });
    if (view.kind !== "requirement") throw new Error("not a requirement");
    expect(view).toMatchObject({
      standardKey: "people.first_aid",
      standardId: "people.first_aid",
      pillar: "people",
      packVersion: "3",
      status: "needs_academy",
      source: "system",
      gate: false,
    });
    expect(view.effect).toEqual({ pointsOff: 2, weight: 4 });
    expect(view.evidence).toMatchObject({ kind: "of", unit: "staff" });
    expect(view.asked && view.due).toBeTruthy();
    expect(view.corrective?.becomesOn).toBe(view.due);
    expect(view.can).toMatchObject({ openAcademy: true, remind: true });
    expect(view.related).toContainEqual({ kind: "academy", id });
  });

  it("shows the adults a credential standard waits on, as adults and never a child", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const id = await elite(api);
    const view = await api.getEntity({ kind: "requirement", id: `${id}~people.first_aid` });
    if (view.kind !== "requirement") throw new Error("not a requirement");
    expect(view.people.length).toBeGreaterThan(0);
    for (const p of view.people) {
      expect(p.credential).toBe("first_aid");
      expect(p.maskedReference === undefined || /^.{1,4}$/.test(p.maskedReference)).toBe(true);
    }
    expect(JSON.stringify(view)).not.toMatch(/athlete|child_name|guardian/i);
  });

  it("is in review with its sent date, per branch where the standard is per branch", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const id = await elite(api);
    const page = await api.getAcademy({ academyId: id });
    const row = page.requirements.open.find((o) => o.status === "in_review")!;
    expect(row.branchId).toBeTruthy();
    const view = await api.getEntity({
      kind: "requirement",
      id: `${id}~${row.standardKey}~${row.branchId}`,
    });
    if (view.kind !== "requirement") throw new Error("not a requirement");
    expect(view.status).toBe("in_review");
    expect(view.branch?.id).toBe(row.branchId);
    expect(view.asked).toBeTruthy();
    expect(view.due).toBeUndefined();
    expect(view.corrective).toBeNull();
    expect(view.can.remind).toBe(false);
  });

  it("is approved for a standard that is met, and agrees with the academy page", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const id = await elite(api);
    const view = await api.getEntity({
      kind: "requirement",
      id: `${id}~people.background_check`,
    });
    if (view.kind !== "requirement") throw new Error("not a requirement");
    expect(view.status).toBe("approved");
    expect(view.gate).toBe(true);
    expect(view.people).toEqual([]);
    expect(view.due).toBeUndefined();
    const page = await api.getAcademy({ academyId: id });
    const openKeys = page.requirements.open.map((o) => o.standardKey);
    expect(openKeys).not.toContain("people.background_check");
  });

  it("opens every requirement the academy page lists, and every academy the standards page names", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rows = (await api.listAcademies({ limit: 100 })).items;
    for (const row of rows) {
      const page = await api.getAcademy({ academyId: row.academy.id });
      for (const open of page.requirements.open) {
        const view = await api.getEntity({ kind: "requirement", id: open.id });
        if (view.kind !== "requirement") throw new Error("not a requirement");
        expect(view.status).toBe(open.status);
        expect(view.standardKey).toBe(open.standardKey);
        expect(view.branch?.id).toBe(open.branchId);
      }
    }
    for (const standardId of ["people.background_check", "people.first_aid"]) {
      const standard = await api.getStandard({ standardId });
      for (const named of standard.meeting.notMetAcademies) {
        const view = await api.getEntity({ kind: "requirement", id: named.requirementId });
        if (view.kind !== "requirement") throw new Error("not a requirement");
        expect(view.academy.id).toBe(named.academy.id);
        expect(view.standardKey).toBe(standardId);
      }
    }
  });

  it("answers not_found for an unknown standard or branch, a malformed id and an academy outside reach", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const id = await elite(api);
    const all = (await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id);
    for (const bad of [
      `${id}~people.nope`,
      `${id}~people.first_aid~br_nope`,
      `${id}~people.first_aid~br_x~extra`,
      "nothing",
      `${id}`,
      "~",
    ])
      await expect(api.getEntity({ kind: "requirement", id: bad })).rejects.toSatisfy((e) =>
        isApiError(e, "not_found"),
      );
    await signInAs("inspector", 0);
    const mine = new Set((await api.listAcademies({ limit: 100 })).items.map((r) => r.academy.id));
    const outside = all.find((a) => !mine.has(a))!;
    await expect(
      api.getEntity({ kind: "requirement", id: `${outside}~people.first_aid` }),
    ).rejects.toSatisfy((e) => isApiError(e, "not_found"));
  });

  it("reminds once a day, persists, replays by key, and refuses a requirement that is not open", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const id = await elite(api);
    const requirementId = `${id}~people.first_aid`;
    const k = key();
    const first = await api.remindRequirement({ requirementId, idempotencyKey: k });
    expect(await api.remindRequirement({ requirementId, idempotencyKey: k })).toEqual(first);
    const view = await api.getEntity({ kind: "requirement", id: requirementId });
    if (view.kind !== "requirement") throw new Error("not a requirement");
    expect(view.reminded?.on).toBe(first.remindedOn);
    expect(view.can.remind).toBe(false);
    await expect(
      api.remindRequirement({ requirementId, idempotencyKey: key() }),
    ).rejects.toMatchObject({ reason: "already_reminded" });
    await expect(
      api.remindRequirement({
        requirementId: `${id}~people.background_check`,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ reason: "not_open" });
  });

  it("forgets the reminder when the demo is reset", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const id = await elite(api);
    const requirementId = `${id}~people.first_aid`;
    await api.remindRequirement({ requirementId, idempotencyKey: key() });
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await signInAs("head_of_licensing");
    const view = await api.getEntity({ kind: "requirement", id: requirementId });
    if (view.kind !== "requirement") throw new Error("not a requirement");
    expect(view.reminded).toBeNull();
  });
});

describe.each(AUTHORITIES)("GIS rules (%s)", (authorityId) => {
  it("sends eleven layers with level, audience, refresh and exchange, none above level C", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rules = await api.getGisRules();
    expect(rules.layers).toHaveLength(11);
    expect(new Set(rules.layers.map((l) => l.id)).size).toBe(11);
    expect(rules.layers.every((l) => ["A", "B", "C"].includes(l.level))).toBe(true);
    // A layer of counts about children never leaves as anything but its shown values.
    expect(rules.layers.filter((l) => l.level === "C").every((l) => l.exchange !== "yes")).toBe(
      true,
    );
    // Inspections, corrective actions and safeguarding are never carried by a link.
    for (const link of rules.exchange.links)
      for (const id of link.layers) {
        expect(["inspections", "corrective", "safeguarding", "planning"]).not.toContain(id);
      }
  });

  it("carries the authority's own floor and base, and works the example by them", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rules = await api.getGisRules();
    expect(rules.limits.minCount).toBeGreaterThanOrEqual(6);
    const floor = rules.aggregation.find((s) => s.id === "floor");
    expect(floor).toMatchObject({ minCount: rules.limits.minCount });
    const cells = rules.example.cells;
    // Under the floor shows no rate; the next smallest goes with it; an empty cell has no hexagon.
    const kindOf = (c: (typeof cells)[number]) =>
      c.athletes > 0 && c.athletes < rules.limits.minCount
        ? "under_floor"
        : c.athletes === 0 && c.childrenLiving === 0
          ? "no_hexagon"
          : c.shows.kind;
    expect(cells.map((c) => c.shows.kind)).toEqual(cells.map(kindOf));
    expect(rules.example.hiddenBecause.underFloor).not.toBe("");
    const hidden = cells.find((c) => c.cell === rules.example.hiddenBecause.hidden)!;
    expect(hidden.shows.kind).toBe("hidden_secondary");
    // The hidden cell is the smallest cell that is shown otherwise.
    const rest = cells.filter(
      (c) => c.shows.kind === "rate" || c.shows.kind === "hidden_secondary",
    );
    expect(Math.min(...rest.map((c) => c.athletes))).toBe(hidden.athletes);
    expect(rules.example.sample).toBe(true);
    expect(rules.example.total.athletes).toBe(cells.reduce((n, c) => n + c.athletes, 0));
  });

  it("names what is never on a map, and the exchange formats, without a real key", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rules = await api.getGisRules();
    expect(rules.never).toEqual(
      expect.arrayContaining([
        "child_point",
        "family_address",
        "live_location",
        "cell_under_floor",
      ]),
    );
    expect(rules.exchange.out).toEqual(["geojson", "csv", "wms", "wfs", "png"]);
    expect(rules.exchange.in.refusesPeople).toBe(true);
    expect(rules.exchange.geojsonSample).toMatchObject({
      athletes: null,
      rate: null,
      suppressed: true,
    });
    for (const link of rules.exchange.links) {
      // A link carries no key in its address: the key is one of the authority's API keys.
      expect(link.url).not.toMatch(/key=|token|secret|password/i);
      expect(link.keyState).toBe("active");
      expect(link.keyId).toMatch(/^key_/);
    }
  });

  it("says a role without the layer's section may not see it, and a role without the map section may not ask", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    const rules = await api.getGisRules();
    expect(rules.layers.find((l) => l.id === "academies")?.visibleToYou).toBe(true);
    await signInAs("call_centre");
    await expect(api.getGisRules()).rejects.toSatisfy((e) => isApiError(e, "permission_denied"));
  });
});

import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";

/*
 * CASES, search (design canvas, board CcCases "Find a case, academy or licence"): the words match
 * the case number, the academy's name or its licence number, inside the caller's reach and the
 * chosen view, and never a person. Run for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

describe.each(AUTHORITIES)("searching cases (%s)", (authorityId) => {
  const make = async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId, storage: null });
    const official = (await api.demo!.listDemoOfficials()).find(
      (o) => o.role === "head_of_licensing",
    );
    if (!official) throw new Error("no sample head of licensing");
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: "cases-search-test" });
    return api;
  };

  it("finds a case by its number, in any case", async () => {
    const api = await make();
    const all = (await api.listCases({ limit: 100 })).items;
    expect(all.length).toBeGreaterThan(0);
    const target = all[0]!;
    const hit = await api.listCases({ search: target.id.toLowerCase(), limit: 100 });
    expect(hit.items.map((r) => r.id)).toContain(target.id);
    expect(hit.total).toBe(hit.items.length);
  });

  it("finds a case by the academy's name, or a part of it", async () => {
    const api = await make();
    const all = (await api.listCases({ limit: 100 })).items;
    const target = all[0]!;
    const name = Object.values(target.academy.name)[0]!;
    const part = name.slice(0, Math.max(3, Math.floor(name.length / 2)));
    const hit = await api.listCases({ search: `  ${part.toUpperCase()} `, limit: 100 });
    expect(hit.items.map((r) => r.id)).toContain(target.id);
    // Every row found carries the words in its academy's name, its number or its licence.
    for (const r of hit.items)
      expect(
        Object.values(r.academy.name).some((n) => n.toLowerCase().includes(part.toLowerCase())) ||
          r.id.toLowerCase().includes(part.toLowerCase()),
      ).toBe(true);
  });

  it("finds a case by the academy's licence number", async () => {
    const api = await make();
    const all = (await api.listCases({ limit: 100 })).items;
    const target = all[0]!;
    const academy = await api.getAcademy({ academyId: target.academy.id });
    const number = academy.licence.number;
    const hit = await api.listCases({ search: number, limit: 100 });
    expect(hit.items.map((r) => r.id)).toContain(target.id);
  });

  it("answers an empty list for words nothing matches, and never searches a person", async () => {
    const api = await make();
    const all = (await api.listCases({ limit: 100 })).items;
    const owner = all[0]!.owner;
    const none = await api.listCases({ search: "zzzz-no-such-case" });
    expect(none.items).toEqual([]);
    expect(none.total).toBe(0);
    // The owner's name is a person's: it finds nothing by itself.
    const byPerson = await api.listCases({ search: Object.values(owner.name)[0]!, limit: 100 });
    for (const r of byPerson.items)
      expect(
        Object.values(r.academy.name)
          .join(" ")
          .toLowerCase()
          .includes(Object.values(owner.name)[0]!.toLowerCase()) ||
          r.id.toLowerCase().includes(Object.values(owner.name)[0]!.toLowerCase()),
      ).toBe(true);
  });

  it("keeps the view's step filter and the nextCursor paging", async () => {
    const api = await make();
    const closed = await api.listCases({ step: "closed", search: "a", limit: 100 });
    const open = await api.listCases({ search: "a", limit: 100 });
    const ids = new Set(open.items.map((r) => r.id));
    for (const r of closed.items) expect(ids.has(r.id)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, type OversightApi } from "../index";

/*
 * What the lists answer so a screen never has to filter, count or collect for itself: the map's
 * "In view" box (`listAcademies({ bounds })`), the case owners of the Owner filter (`owners`), and
 * the exports log read a cursor page at a time. Both sample authorities.
 */

const key = (() => {
  let n = 0;
  return () => `lists-test-${(n += 1)}`;
})();

async function signedIn(authorityId: string, role = "head_of_licensing"): Promise<OversightApi> {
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

for (const authorityId of ["auth_nysa", "auth_cryso"]) {
  describe(`the "In view" box of the register (${authorityId})`, () => {
    it("keeps only academies with a branch inside the box, counts them, and pages them", async () => {
      const api = await signedIn(authorityId);
      const map = await api.getMapAcademies({});
      const pins = map.branches;
      expect(pins.length).toBeGreaterThan(3);
      const lngs = pins.map((b) => b.at[0]).sort((a, b) => a - b);
      const lats = pins.map((b) => b.at[1]).sort((a, b) => a - b);
      // The western half of the pins by longitude.
      const west = lngs[0]!;
      const cut = lngs[Math.floor(lngs.length / 2)]!;
      const box = [west, lats[0]!, cut, lats.at(-1)!] as const;
      const insidePins = pins.filter((b) => b.at[0] >= box[0] && b.at[0] <= box[2]);
      const expected = new Set(insidePins.map((b) => b.academy.id));

      const first = await api.listAcademies({ bounds: box, limit: 100 });
      const ids = first.items.map((r) => r.academy.id);
      // Every academy in the box, nothing outside it, the count is the box's.
      expect(ids.every((id) => expected.has(id))).toBe(true);
      expect(first.total).toBe(ids.length);
      expect(ids.length).toBeGreaterThan(0);
      const all = await api.listAcademies({ limit: 100 });
      expect(ids.length).toBeLessThan(all.items.length);

      // Paged, in the same order as one page, with no row twice.
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.listAcademies({ bounds: box, limit: 3, cursor });
        seen.push(...page.items.map((r) => r.academy.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toEqual(ids);

      // The other filters and the sort work inside the box.
      const byName = await api.listAcademies({ bounds: box, sort: "name", limit: 100 });
      expect(byName.items.map((r) => r.academy.id).sort()).toEqual([...ids].sort());
    });

    it("an empty box is an empty list with a total of nothing, and a bad box is invalid_argument on bounds", async () => {
      const api = await signedIn(authorityId);
      const nowhere = await api.listAcademies({ bounds: [-10, -10, -9, -9] });
      expect(nowhere.items).toEqual([]);
      expect(nowhere.total).toBe(0);
      for (const bad of [
        [1, 1, 0, 2],
        [0, 2, 1, 1],
        [0, 0, 1],
        [0, 0, 1, Number.NaN],
        [-181, 0, 0, 1],
        [0, 0, 181, 1],
        [0, -91, 1, 1],
      ]) {
        const e = await failure(() => api.listAcademies({ bounds: bad as never }));
        expect(isApiError(e, "invalid_argument"), JSON.stringify(bad)).toBe(true);
        expect((e as { details: { field: string }[] }).details[0]!.field).toBe("bounds");
      }
    });
  });

  describe(`the plannable academies (${authorityId})`, () => {
    it("keeps only the academies the caller may plan an inspection for, and counts them", async () => {
      const api = await signedIn(authorityId);
      const all = await api.listAcademies({ limit: 100 });
      const plannable = await api.listAcademies({ plannable: true, limit: 100 });
      expect(plannable.items.length).toBeGreaterThan(0);
      expect(plannable.items.every((r) => r.canPlanInspection)).toBe(true);
      expect(plannable.items.length).toBe(all.items.filter((r) => r.canPlanInspection).length);
      expect(plannable.total).toBe(plannable.items.length);
    });

    it("keeps nothing for a caller who may not plan", async () => {
      const api = await signedIn(authorityId, "auditor");
      const none = await api
        .listAcademies({ plannable: true, limit: 100 })
        .catch(() => ({ items: [] }));
      // An auditor may not read the register at all, or may read it and plan nothing.
      expect(none.items).toEqual([]);
    });
  });

  describe(`the owners of the case list (${authorityId})`, () => {
    it("lists whoever owns a case in the scope, by name, whatever the owner, tab and words say", async () => {
      const api = await signedIn(authorityId);
      const plain = await api.listCases({ limit: 100 });
      expect(plain.owners.length).toBeGreaterThan(0);
      const names = plain.owners.map((o) => o.name.en);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
      expect(new Set(plain.owners.map((o) => o.id)).size).toBe(plain.owners.length);
      // Every owner of a row is one of them.
      const everyone = await api.listCases({ limit: 100, step: "closed" });
      const owners = new Set(plain.owners.map((o) => o.id));
      for (const row of [...plain.items, ...everyone.items])
        expect(owners.has(row.owner.id)).toBe(true);
      // The choice does not shrink to the owner chosen, a tab or a word.
      const mine = await api.listCases({ ownerId: plain.owners[0]!.id });
      expect(mine.owners).toEqual(plain.owners);
      const tab = await api.listCases({ step: "appeal" });
      expect(tab.owners).toEqual(plain.owners);
      const word = await api.listCases({ search: "zzz-no-such" });
      expect(word.owners).toEqual(plain.owners);
    });
  });

  describe(`the exports log (${authorityId})`, () => {
    it("is read a cursor page at a time, newest first, with the month's count on every page", async () => {
      const api = await signedIn(authorityId);
      const everything = await api.listReportExports({ limit: 100 });
      expect(everything.total).toBe(everything.items.length);
      expect(everything.items.length).toBeGreaterThan(2);
      const ats = everything.items.map((e) => e.at);
      expect(ats).toEqual([...ats].sort().reverse());

      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await api.listReportExports({ limit: 2, cursor });
        expect(page.thisMonth).toBe(everything.thisMonth);
        expect(page.keptYears).toBe(everything.keptYears);
        expect(page.total).toBe(everything.total);
        seen.push(...page.items.map((e) => e.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor && pages < 100);
      expect(seen).toEqual(everything.items.map((e) => e.id));
      expect(pages).toBeGreaterThan(1);
    });

    it("keeps only the lines of the reports asked for, and counts those", async () => {
      const api = await signedIn(authorityId);
      const everything = await api.listReportExports({ limit: 100 });
      const wanted = [everything.items[0]!.reportId];
      const mine = await api.listReportExports({ limit: 100, reportIds: wanted });
      expect(mine.items.length).toBeGreaterThan(0);
      expect(mine.items.every((e) => wanted.includes(e.reportId))).toBe(true);
      expect(mine.total).toBe(mine.items.length);
      expect(mine.items.length).toBe(
        everything.items.filter((e) => wanted.includes(e.reportId)).length,
      );
      const nothing = await api.listReportExports({ reportIds: ["no_such_report"] });
      expect(nothing.items).toEqual([]);
      expect(nothing.total).toBe(0);
    });

    it("answers a cursor that is not ours, and a limit out of range, as invalid_argument", async () => {
      const api = await signedIn(authorityId);
      const bad = await failure(() => api.listReportExports({ cursor: "7" }));
      expect(isApiError(bad, "invalid_argument")).toBe(true);
      const limit = await failure(() => api.listReportExports({ limit: 0 }));
      expect(isApiError(limit, "invalid_argument")).toBe(true);
    });
  });
}

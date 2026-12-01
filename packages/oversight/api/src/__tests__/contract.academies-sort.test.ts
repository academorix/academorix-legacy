import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { isApiError, type OversightApi, type RegisterRow } from "../index";

/*
 * The register's order (`listAcademies({ sort, order })`), in the style of contract.test.ts: it
 * is written against `OversightApi` and runs for both sample authorities.
 */

const key = (() => {
  let n = 0;
  return () => `sort-test-${(n += 1)}`;
})();

async function signedIn(authorityId: string, role: string): Promise<OversightApi> {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
  if (!official) throw new Error(`no sample official with role ${role}`);
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
  return api;
}

const ids = (rows: readonly RegisterRow[]) => rows.map((r) => r.academy.id);

/** The values in order, with the rows that have none left out (they come last). */
function present<T>(values: readonly (T | undefined)[]): T[] {
  const firstMissing = values.findIndex((v) => v === undefined);
  expect(firstMissing < 0 || values.slice(firstMissing).every((v) => v === undefined)).toBe(true);
  return values.filter((v): v is T => v !== undefined);
}

for (const authorityId of ["auth_nysa", "auth_cryso"]) {
  describe(`register order: fixture (${authorityId})`, () => {
    it("keeps the default order when no sort is asked, and for sort=band", async () => {
      const api = await signedIn(authorityId, "head_of_licensing");
      const plain = await api.listAcademies({ limit: 100 });
      const byBand = await api.listAcademies({ limit: 100, sort: "band", order: "asc" });
      expect(ids(byBand.items)).toEqual(ids(plain.items));
      expect(byBand.total).toBe(plain.total);
    });

    it("orders by name both ways and keeps the same rows", async () => {
      const api = await signedIn(authorityId, "head_of_licensing");
      const plain = await api.listAcademies({ limit: 100 });
      const up = await api.listAcademies({ limit: 100, sort: "name" });
      const down = await api.listAcademies({ limit: 100, sort: "name", order: "desc" });
      const names = up.items.map((r) => r.academy.name.en.toLowerCase());
      expect(names).toEqual([...names].sort());
      expect(ids(down.items)).toEqual([...ids(up.items)].reverse());
      expect([...ids(up.items)].sort()).toEqual([...ids(plain.items)].sort());
      expect(up.total).toBe(plain.total);
    });

    it("orders by licence expiry and by last inspection, rows without a date last", async () => {
      const api = await signedIn(authorityId, "head_of_licensing");
      for (const order of ["asc", "desc"] as const) {
        const flip = order === "asc" ? 1 : -1;
        const sorted = (dates: string[]) =>
          [...dates].sort((a, b) => (a < b ? -flip : a > b ? flip : 0));
        const expiry = await api.listAcademies({ limit: 100, sort: "licenceExpiry", order });
        const validTo = present(expiry.items.map((r) => r.licence.validTo));
        expect(validTo).toEqual(sorted(validTo));
        const visits = await api.listAcademies({ limit: 100, sort: "lastInspection", order });
        const dates = present(visits.items.map((r) => r.lastInspection?.date));
        expect(dates).toEqual(sorted(dates));
      }
    });

    it("pages through a sorted list without a gap or a repeat", async () => {
      const api = await signedIn(authorityId, "head_of_licensing");
      const whole = await api.listAcademies({ limit: 100, sort: "name" });
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.listAcademies({ limit: 4, sort: "name", cursor });
        seen.push(...ids(page.items));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toEqual(ids(whole.items));
    });

    it("sorts inside the caller's reach only", async () => {
      const api = await signedIn(authorityId, "inspector");
      const plain = await api.listAcademies({ limit: 100 });
      const sorted = await api.listAcademies({ limit: 100, sort: "name", order: "desc" });
      expect([...ids(sorted.items)].sort()).toEqual([...ids(plain.items)].sort());
      expect(sorted.total).toBe(plain.total);
    });

    it("refuses an unknown sort or order", async () => {
      const api = await signedIn(authorityId, "head_of_licensing");
      await expect(api.listAcademies({ sort: "athletes" as never })).rejects.toSatisfy((e) =>
        isApiError(e, "invalid_argument"),
      );
      await expect(
        api.listAcademies({ sort: "name", order: "sideways" as never }),
      ).rejects.toSatisfy((e) => isApiError(e, "invalid_argument"));
    });
  });
}

import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { decodeCursor, encodeCursor } from "../core/fixture/paging";
import { isApiError, type OversightApi, type OversightCalls } from "../index";
import { flattenPages, oversightInfiniteOptions, oversightPagesKey } from "../core/react/hooks";

/*
 * Cursor paging (apps/academorix/help/src/internal/specs/oversight-api.md, "Wire protocol", 7.3): every list the demo pages
 * answers a stable, opaque cursor, a page after it continues exactly where the last one ended,
 * and a cursor that is not ours is `invalid_argument` on the field `cursor`.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;

const key = (() => {
  let n = 0;
  return () => `paging-test-${(n += 1)}`;
})();

async function signedIn(authorityId: string, role = "head_of_licensing") {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role)!;
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
  return api;
}

interface Pageable {
  items: readonly unknown[];
  nextCursor?: string;
}

interface ListCase {
  name: string;
  /** The role that may read the list, when it is not the head of licensing. */
  role?: string;
  /** Asks one page of the list. */
  page: (api: OversightApi, cursor: string | undefined, limit: number) => Promise<Pageable>;
}

const LISTS: ListCase[] = [
  { name: "academies", page: (a, cursor, limit) => a.listAcademies({ cursor, limit }) },
  { name: "cases", page: (a, cursor, limit) => a.listCases({ cursor, limit }) },
  { name: "alerts", page: (a, cursor, limit) => a.listAlerts({ cursor, limit }) },
  { name: "requests", page: (a, cursor, limit) => a.listRequests({ cursor, limit }) },
  {
    name: "evidence",
    page: (a, cursor, limit) => a.listEvidence({ cursor, limit }),
  },
  {
    name: "audit log",
    role: "auditor",
    page: (a, cursor, limit) => a.listAuditEntries({ cursor, limit }),
  },
  {
    name: "corrective actions",
    page: (a, cursor, limit) => a.listCorrectiveActions({ cursor, limit }),
  },
];

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

/** Every page of a list, asked three rows at a time. */
async function walk(list: ListCase, api: OversightApi, limit = 3) {
  const pages: Pageable[] = [];
  let cursor: string | undefined;
  do {
    const page = await list.page(api, cursor, limit);
    pages.push(page);
    cursor = page.nextCursor;
  } while (cursor && pages.length < 200);
  return pages;
}

describe("cursor encoding", () => {
  it("round-trips a position, is opaque and is stable", () => {
    for (const n of [0, 1, 25, 3000]) {
      const c = encodeCursor(n);
      expect(c).not.toMatch(/^\d+$/);
      expect(c).toBe(encodeCursor(n));
      expect(decodeCursor(c)).toBe(n);
    }
  });

  it("refuses a cursor that is not ours, or past the end", () => {
    for (const bad of ["3", "abc", "c1.!!!", "c1.", `c1.${btoa("x:3")}`, encodeCursor(10)]) {
      const e = (() => {
        try {
          decodeCursor(bad, 5);
        } catch (x) {
          return x;
        }
      })();
      expect(isApiError(e, "invalid_argument"), bad).toBe(true);
      expect((e as { details: { field: string }[] }).details[0]!.field).toBe("cursor");
    }
    expect(decodeCursor(undefined)).toBe(0);
    expect(decodeCursor("")).toBe(0);
    expect(decodeCursor(encodeCursor(5), 5)).toBe(5);
  });
});

describe.each(AUTHORITIES)("the fixture's lists page with cursors (%s)", (authorityId) => {
  describe.each(LISTS)("$name", (list) => {
    it("is read to the end through nextCursor, in the same order as one big page, with no row twice", async () => {
      const api = await signedIn(authorityId, list.role);
      const pages = await walk(list, api);
      const everything = await list.page(api, undefined, 100);
      const flat = pages.flatMap((p) => p.items);
      // More rows than one page, or this proves nothing.
      expect(pages.length).toBeGreaterThan(1);
      expect(flat.length).toBeGreaterThan(3);
      expect(flat.map((r) => JSON.stringify(r))).toEqual(
        everything.items.slice(0, flat.length).map((r) => JSON.stringify(r)),
      );
      expect(new Set(flat.map((r) => JSON.stringify(r))).size).toBe(flat.length);
      // The last page has no cursor; every other page has one and is full.
      expect(pages.at(-1)!.nextCursor).toBeUndefined();
      for (const p of pages.slice(0, -1)) {
        expect(p.nextCursor).toBeDefined();
        expect(p.items).toHaveLength(3);
      }
      // If the list fits one page of 100, the walk saw all of it.
      expect(flat).toHaveLength(everything.nextCursor ? flat.length : everything.items.length);
    });

    it("has an opaque, stable cursor", async () => {
      const api = await signedIn(authorityId, list.role);
      const first = await list.page(api, undefined, 3);
      const again = await list.page(api, undefined, 3);
      expect(first.nextCursor).toBeDefined();
      expect(first.nextCursor).not.toMatch(/^\d+$/);
      expect(again.nextCursor).toBe(first.nextCursor);
      const next = await list.page(api, first.nextCursor, 3);
      const repeat = await list.page(api, first.nextCursor, 3);
      expect(JSON.stringify(repeat.items)).toBe(JSON.stringify(next.items));
    });

    it("answers a cursor it did not make as invalid_argument on the field cursor", async () => {
      const api = await signedIn(authorityId, list.role);
      for (const cursor of ["7", "nonsense", encodeCursor(100_000)]) {
        const e = await failure(() => list.page(api, cursor, 3));
        expect(isApiError(e, "invalid_argument"), cursor).toBe(true);
        expect((e as { details: { field: string }[] }).details.map((d) => d.field)).toContain(
          "cursor",
        );
      }
    });
  });

  it("pages the public register the same way", async () => {
    const api = await signedIn(authorityId);
    const register = await api.searchRegister({ limit: 3 });
    expect(register.nextCursor).toBeDefined();
    expect(register.nextCursor).not.toMatch(/^\d+$/);
    const next = await api.searchRegister({ limit: 3, cursor: register.nextCursor });
    expect(next.items[0]).not.toEqual(register.items[0]);
    const bad = await failure(() => api.searchRegister({ cursor: "7" }));
    expect(isApiError(bad, "invalid_argument")).toBe(true);
  });
});

describe("useOversightInfiniteList (its react-query options)", () => {
  it("asks the next page with the cursor of the last, to the end, and flattens the rows", async () => {
    const api = await signedIn("auth_nysa");
    const qc = new QueryClient();
    const seen: unknown[] = [];
    const spy = {
      ...api,
      listAcademies: (q: unknown, o?: unknown) => {
        seen.push(q);
        return api.listAcademies(q as never, o as never);
      },
    } as unknown as OversightCalls;
    const opts = oversightInfiniteOptions(spy, "academies", "listAcademies", { limit: 5 });
    expect(opts.queryKey).toEqual(oversightPagesKey("academies", "listAcademies", { limit: 5 }));
    // The cursor is not part of the key, and a one-page read of the same input has another key.
    expect(JSON.stringify(opts.queryKey)).not.toContain("cursor");

    const data = await qc.fetchInfiniteQuery({ ...opts, pages: 2 });
    expect(data.pages).toHaveLength(2);
    expect(seen[0]).toEqual({ limit: 5 });
    expect(seen[1]).toEqual({ limit: 5, cursor: data.pages[0]!.nextCursor });
    expect(flattenPages(data)).toHaveLength(10);
    expect(flattenPages(data).map((r) => r.academy.id)).toEqual(
      (await api.listAcademies({ limit: 10 })).items.map((r) => r.academy.id),
    );

    // Past the last page there is nothing to ask.
    const all = await qc.fetchInfiniteQuery({ ...opts, pages: 1000 });
    expect(all.pages.at(-1)!.nextCursor).toBeUndefined();
    expect(opts.getNextPageParam(all.pages.at(-1)!)).toBeUndefined();
    expect(flattenPages(all).length).toBe(all.pages.reduce((n, p) => n + p.items.length, 0));
  });

  it("flattenPages of nothing is nothing", () => {
    expect(flattenPages(undefined)).toEqual([]);
    expect(flattenPages({ pages: [], pageParams: [] })).toEqual([]);
  });
});

describe("an infinite list through react-query: the reset and the failed second page", () => {
  const spyOn = (api: OversightApi, fail?: (q: { cursor?: string }) => boolean) => {
    const seen: ({ cursor?: string } | undefined)[] = [];
    const calls = {
      ...api,
      listAcademies: (q: { cursor?: string } | undefined, o?: unknown) => {
        seen.push(q);
        if (q && fail?.(q))
          return Promise.reject(new (class extends Error {})("The connection dropped."));
        return api.listAcademies(q as never, o as never);
      },
    } as unknown as OversightCalls;
    return { calls, seen };
  };

  it("a changed filter or sort is another list that starts with no cursor; the old one keeps its pages", async () => {
    const api = await signedIn("auth_nysa");
    const qc = new QueryClient();
    const { calls, seen } = spyOn(api);
    const all = oversightInfiniteOptions(calls, "academies", "listAcademies", { limit: 5 });
    const sorted = oversightInfiniteOptions(calls, "academies", "listAcademies", {
      limit: 5,
      sort: "name",
    });
    const filtered = oversightInfiniteOptions(calls, "academies", "listAcademies", {
      limit: 5,
      band: "b3" as never,
    });
    expect(JSON.stringify(sorted.queryKey)).not.toBe(JSON.stringify(all.queryKey));
    expect(JSON.stringify(filtered.queryKey)).not.toBe(JSON.stringify(all.queryKey));
    // The same input is the same list (a repaint keeps every page).
    expect(
      oversightInfiniteOptions(calls, "academies", "listAcademies", { limit: 5 }).queryKey,
    ).toEqual(all.queryKey);

    await qc.fetchInfiniteQuery({ ...all, pages: 3 });
    expect(seen.map((q) => q?.cursor !== undefined)).toEqual([false, true, true]);
    seen.length = 0;
    // The sorted list asks for its first page without the cursor of the other list.
    const data = await qc.fetchInfiniteQuery(sorted);
    expect(seen).toEqual([{ limit: 5, sort: "name" }]);
    expect(data.pages).toHaveLength(1);
    // The first list still has its three pages.
    expect(qc.getQueryData<{ pages: unknown[] }>(all.queryKey)?.pages).toHaveLength(3);
  });

  it("a failed second page keeps the first page's rows and a retry asks for the same cursor", async () => {
    const api = await signedIn("auth_nysa");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let failing = true;
    const { calls, seen } = spyOn(api, (q) => failing && q.cursor !== undefined);
    const opts = oversightInfiniteOptions(calls, "academies", "listAcademies", { limit: 4 });
    const observer = new InfiniteQueryObserver(qc, { ...opts, retry: false });
    const unsubscribe = observer.subscribe(() => undefined);
    try {
      const first = await observer.refetch();
      expect(first.data?.pages).toHaveLength(1);
      const cursor = first.data!.pages[0]!.nextCursor!;
      expect(cursor).toBeDefined();

      const failed = await observer.fetchNextPage();
      expect(failed.isFetchNextPageError).toBe(true);
      // The rows of page one are still there, and more is still to be had.
      expect(failed.data?.pages).toHaveLength(1);
      expect(flattenPages(failed.data)).toHaveLength(4);
      expect(failed.hasNextPage).toBe(true);

      failing = false;
      const retried = await observer.fetchNextPage();
      expect(retried.isFetchNextPageError).toBe(false);
      expect(retried.data?.pages).toHaveLength(2);
      // Both tries asked for the cursor of page one.
      const asked = seen.filter((q) => q?.cursor !== undefined).map((q) => q!.cursor);
      expect(asked).toEqual([cursor, cursor]);
      expect(flattenPages(retried.data)).toHaveLength(8);
    } finally {
      unsubscribe();
    }
  });

  it("a row that comes on two pages is the server's to keep once: the pages themselves never repeat", async () => {
    const api = await signedIn("auth_nysa");
    const walked: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.listAcademies({ limit: 17, cursor });
      walked.push(...page.items.map((r) => r.academy.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(new Set(walked).size).toBe(walked.length);
  });
});

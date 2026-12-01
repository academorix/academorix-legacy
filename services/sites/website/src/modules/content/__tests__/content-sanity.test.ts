import { describe, expect, it } from "vitest";

import { SanityContentStore, type SanityConfig } from "../services/content-sanity.service";
import { ContentUnavailable } from "../functions/content-store.function";

/*
 * The Sanity store's requests, checked against an injected `fetch`: the URL, the credentials header and
 * the body of each call. No test calls Sanity (and under `encore test` the token secret reads as unset).
 */

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown };

function store(
  answer: (c: Call) => { status?: number; body: string },
  token: string | null = "test-token",
) {
  const calls: Call[] = [];
  const cfg: SanityConfig = {
    projectId: "p123",
    dataset: "ds",
    apiVersion: "2025-09-01",
    token: () => token ?? undefined,
    timeoutMs: 1000,
    fetch: async (url, init) => {
      const call: Call = {
        url,
        method: init.method,
        headers: init.headers,
        ...(init.body ? { body: JSON.parse(init.body) } : {}),
      };
      calls.push(call);
      const r = answer(call);
      return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, text: async () => r.body };
    },
  };
  return { s: new SanityContentStore(cfg), calls };
}

describe("Sanity content store", () => {
  it("queries the raw perspective (drafts included) with the token, by POST", async () => {
    const { s, calls } = store(() => ({
      body: JSON.stringify({
        result: [
          {
            _id: "drafts.page-a",
            _type: "page",
            _updatedAt: "t",
            language: "en",
            slug: "a",
            path: "/a",
            title: "A",
            sections: [{ _key: "k", _type: "hero", title: "H" }],
          },
        ],
      }),
    }));
    const docs = await s.lite(["page", "sport"]);
    expect(docs).toEqual([
      {
        _id: "drafts.page-a",
        _type: "page",
        _updatedAt: "t",
        language: "en",
        slug: "a",
        path: "/a",
        title: "A",
        sections: [{ _key: "k", _type: "hero", title: "H" }],
      },
    ]);
    expect(calls[0]!.url).toBe(
      "https://p123.api.sanity.io/v2025-09-01/data/query/ds?perspective=raw",
    );
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.headers.Authorization).toBe("Bearer test-token");
    expect(calls[0]!.body).toMatchObject({ params: { types: ["page", "sport"] } });
  });

  it("commits in one transaction, without system fields, and returns the transaction id", async () => {
    const { s, calls } = store(() => ({
      body: JSON.stringify({ transactionId: "tx9", results: [] }),
    }));
    const r = await s.commit([
      {
        createOrReplace: {
          _id: "page-a",
          _type: "page",
          _rev: "r",
          _updatedAt: "u",
          _createdAt: "c",
          title: "A",
        },
      },
      { delete: { id: "drafts.page-a" } },
    ]);
    expect(r.transactionId).toBe("tx9");
    expect(calls[0]!.url).toBe(
      "https://p123.api.sanity.io/v2025-09-01/data/mutate/ds?returnIds=true&visibility=sync",
    );
    expect(calls[0]!.body).toEqual({
      mutations: [
        { createOrReplace: { _id: "page-a", _type: "page", title: "A" } },
        { delete: { id: "drafts.page-a" } },
      ],
    });
  });

  it("reads the transaction history as lines and summarises the mutations (field names only)", async () => {
    const lines = [
      {
        id: "t2",
        timestamp: "2026-11-15T10:00:00Z",
        author: "pA",
        mutations: [{ createOrReplace: { _id: "page-a" } }, { delete: { id: "drafts.page-a" } }],
      },
      {
        id: "t1",
        timestamp: "2026-11-15T09:00:00Z",
        author: "pB",
        mutations: [
          {
            patch: {
              id: "drafts.page-a",
              set: { 'sections[_key=="x"].title': "secret words", seo: {} },
              unset: ["note"],
            },
          },
        ],
      },
    ];
    const { s, calls } = store(() => ({ body: lines.map((l) => JSON.stringify(l)).join("\n") }));
    const txs = await s.transactions(["page-a", "drafts.page-a"], 20);
    expect(calls[0]!.url).toBe(
      "https://p123.api.sanity.io/v2025-09-01/data/history/ds/transactions/page-a,drafts.page-a?limit=20&reverse=true",
    );
    expect(txs[0]).toEqual({
      id: "t2",
      at: "2026-11-15T10:00:00Z",
      author: "pA",
      mutations: [
        { kind: "createOrReplace", id: "page-a", fields: ["document"] },
        { kind: "delete", id: "drafts.page-a", fields: [] },
      ],
    });
    expect(txs[1]!.mutations[0]).toEqual({
      kind: "patch",
      id: "drafts.page-a",
      fields: ["note", "sections", "seo"],
    });
    expect(JSON.stringify(txs)).not.toContain("secret words");
  });

  it("reads a document at a revision", async () => {
    const { s, calls } = store(() => ({
      body: JSON.stringify({ documents: [{ _id: "page-a", title: "Old" }] }),
    }));
    expect((await s.revision("page-a", "t1"))?.title).toBe("Old");
    expect(calls[0]!.url).toBe(
      "https://p123.api.sanity.io/v2025-09-01/data/history/ds/documents/page-a?revision=t1",
    );
  });

  it("a missing token is not_configured, a refused one is refused, a 500 or a network error is unreachable", async () => {
    const reason = async (p: Promise<unknown>) => {
      try {
        await p;
        return "ok";
      } catch (e) {
        return e instanceof ContentUnavailable ? e.reason : "other";
      }
    };
    expect(await reason(store(() => ({ body: "{}" }), null).s.ping())).toBe("not_configured");
    expect(await reason(store(() => ({ status: 401, body: "" })).s.ping())).toBe("refused");
    expect(await reason(store(() => ({ status: 500, body: "" })).s.ping())).toBe("unreachable");
    const down = new SanityContentStore({
      projectId: "p",
      dataset: "d",
      apiVersion: "v",
      token: () => "t",
      timeoutMs: 50,
      fetch: async () => {
        throw new Error("network");
      },
    });
    expect(await reason(down.ping())).toBe("unreachable");
  });

  it("names are a nicety: a failing user lookup leaves the id", async () => {
    const { s } = store(() => ({ status: 500, body: "" }));
    expect(await s.userNames(["pA"])).toEqual({});
  });
});

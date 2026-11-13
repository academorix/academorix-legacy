import { describe, expect, it, vi } from "vitest";

import { createHttpClient } from "./client";

/*
 * `GET /settings/effective` is a typed endpoint: a matching `If-None-Match` answers 200
 * `{ notModified: true, entries: [] }`, not a 304. The adapter re-validates with the tag of the
 * set it holds and resolves notModified to that set; it never hands `[]` to the app (that reads
 * as every setting at its default — the "What's new" dialog reopening). A notModified it didn't
 * ask for (a browser re-validating on its own) is read again without a tag.
 */

const BASE = "http://api.test";
const entry = (key: string, value: unknown) => ({ key, value, source: "user" });

function server(opts: { unaskedNotModified?: number } = {}) {
  const calls: { scope: string | null; ifNoneMatch: string | undefined }[] = [];
  let entries = [entry("tours.autoplay", false), entry("tours.seen", { seen: { r1: true } })];
  let version = 1;
  let unasked = opts.unaskedNotModified ?? 0;
  let tenant = "ten_a";
  const etag = () => `"fp-${version}-me"`;
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = Object.fromEntries(
      Object.entries((init?.headers as Record<string, string>) ?? {}).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    const url = new URL(String(input));
    if (url.pathname === "/tenancy/context")
      return new Response(JSON.stringify({ tenant: { id: tenant } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const ifNoneMatch = headers["if-none-match"];
    const scope = url.searchParams.get("scope");
    calls.push({ scope, ifNoneMatch });
    // What Chrome did: re-validate with the tag it cached, though the caller sent none.
    const browserTag = !ifNoneMatch && unasked > 0 ? (unasked--, etag()) : undefined;
    const matched = (ifNoneMatch ?? browserTag) === etag();
    const body = {
      scope,
      version,
      etag: etag(),
      entries: matched ? [] : entries,
      notModified: matched,
    };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json", etag: etag(), "cache-control": "no-store" },
    });
  }) as unknown as typeof globalThis.fetch;
  return {
    fetch,
    calls,
    switchTenant(id: string) {
      tenant = id;
    },
    write(next: typeof entries) {
      entries = next;
      version += 1;
    },
  };
}

const client = (s: ReturnType<typeof server>, scopePath: () => string | null = () => null) =>
  createHttpClient({
    baseURL: BASE,
    auth: { kind: "cookie" },
    fetch: s.fetch,
    services: "all",
    scopePath,
  });

describe("effectiveSettings over http", () => {
  it("re-validates with the held set's tag and resolves notModified to the held entries", async () => {
    const s = server();
    const api = client(s);
    const first = await api.effectiveSettings("user");
    expect(s.calls[0]!.ifNoneMatch).toBeUndefined();
    expect(first.entries).toHaveLength(2);

    const second = await api.effectiveSettings("user");
    expect(s.calls[1]!.ifNoneMatch).toBe('"fp-1-me"');
    expect(second.entries).toEqual(first.entries);
    expect(second.entries.find((e) => e.key === "tours.autoplay")?.value).toBe(false);

    s.write([entry("tours.autoplay", true)]);
    const third = await api.effectiveSettings("user");
    expect(third.entries).toEqual([entry("tours.autoplay", true)]);
    expect(third.etag).toBe('"fp-2-me"');
  });

  it("holds each scope's set apart", async () => {
    const s = server();
    const api = client(s);
    await api.effectiveSettings("user");
    await api.effectiveSettings("tenant");
    expect(s.calls[1]).toEqual({ scope: "tenant", ifNoneMatch: undefined });
  });

  it("reads again without a tag when a notModified comes with no set held", async () => {
    const s = server({ unaskedNotModified: 1 });
    const api = client(s);
    const set = await api.effectiveSettings("user");
    expect(set.entries).toHaveLength(2);
    expect(s.calls).toHaveLength(2);
    expect(s.calls.every((c) => c.ifNoneMatch === undefined)).toBe(true);
  });

  it("never resolves to an empty set when notModified keeps coming unasked", async () => {
    const s = server({ unaskedNotModified: 5 });
    const api = client(s);
    await expect(api.effectiveSettings("user")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("holds a set per active scope: a branch switch never re-validates the other branch's tag", async () => {
    const s = server();
    let active: string | null = "acme.north";
    const api = client(s, () => active);
    await api.effectiveSettings("user");
    active = "acme.south";
    await api.effectiveSettings("user");
    expect(s.calls[1]!.ifNoneMatch).toBeUndefined();
    active = "acme.north";
    await api.effectiveSettings("user");
    expect(s.calls[2]!.ifNoneMatch).toBe('"fp-1-me"');
  });

  it("forgets every held set on sign-out", async () => {
    const s = server();
    const api = client(s);
    await api.effectiveSettings("user");
    await api.signOut();
    await api.effectiveSettings("user");
    expect(s.calls.map((c) => c.ifNoneMatch)).toEqual([undefined, undefined]);
  });

  it("forgets every held set when the active tenant changes", async () => {
    const s = server();
    const api = client(s);
    await api.tenancy();
    await api.effectiveSettings("user");
    await api.tenancy(); // same tenant: the held set stays
    await api.effectiveSettings("user");
    expect(s.calls[1]!.ifNoneMatch).toBe('"fp-1-me"');
    s.switchTenant("ten_b");
    await api.tenancy();
    await api.effectiveSettings("user");
    expect(s.calls[2]!.ifNoneMatch).toBeUndefined();
  });

  it("hands out copies: a caller changing its set can't change the held one", async () => {
    const s = server();
    const api = client(s);
    const first = await api.effectiveSettings("user");
    (first.entries[0] as { value: unknown }).value = "tampered";
    const second = await api.effectiveSettings("user");
    expect(s.calls[1]!.ifNoneMatch).toBe('"fp-1-me"');
    expect(second.entries[0]!.value).toBe(false);
    (second.entries[0] as { value: unknown }).value = "again";
    expect((await api.effectiveSettings("user")).entries[0]!.value).toBe(false);
  });
});

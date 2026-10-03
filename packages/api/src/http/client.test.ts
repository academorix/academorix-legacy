import { describe, expect, it, vi } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "../fixtures";
import { createHttpClient, type HttpAuth } from "./client";
import { apiCoverage } from "./coverage";
import { HttpApiError } from "./errors";
import { resolveApiMode } from "./mode";
import { clampLimit, collectAll } from "./pagination";
import { retryAfterMs } from "./retry";
import { DEFAULT_HTTP_SERVICES, HTTP_ROUTES } from "./routes";

const BASE = "http://api.test";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  credentials: RequestCredentials | undefined;
  body: unknown;
}

type Handler = (call: Call) => Response | Promise<Response>;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** A fetch double: records every call, answers from `handler`. */
function mockFetch(handler: Handler) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init?.headers as Record<string, string>) ?? {}))
      headers[k.toLowerCase()] = v;
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      credentials: init?.credentials,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    return handler(call);
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}

const snapshot = (tenantId = "ten_real", slug = "elite") => ({
  account: null,
  tenant: { id: tenantId, slug, name: "Elite" },
  memberships: [{ tenant: { id: tenantId, slug, name: "Elite" }, personas: [] }],
  scopeConfig: { levels: [] },
  scopes: [],
  grantedPaths: ["t"],
  consoleRole: "owner",
  flags: {},
});

const noSleep = { sleep: async () => undefined, random: () => 0.5 };

function client(
  handler: Handler,
  extra: {
    auth?: HttpAuth;
    scopePath?: () => string | null;
    services?: readonly string[];
  } = {},
) {
  const f = mockFetch(handler);
  const fixture = createFixtureClient({ latencyMs: 0 });
  const api = createHttpClient({
    baseURL: `${BASE}/`,
    auth: extra.auth ?? { kind: "cookie" },
    fetch: f.fetch,
    fixture,
    retry: noSleep,
    ...(extra.scopePath ? { scopePath: extra.scopePath } : {}),
    ...(extra.services ? { services: extra.services } : {}),
  });
  return { api, fixture, ...f };
}

describe("createHttpClient — http-backed methods", () => {
  it("reads over the cookie session with the active scope header", async () => {
    const { api, calls } = client(() => json(snapshot()), { scopePath: () => "t.elite.dubai" });
    const s = await api.tenancy();
    expect(s.tenant.id).toBe("ten_real");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${BASE}/tenancy/context`);
    expect(calls[0]!.method).toBe("GET");
    expect(calls[0]!.credentials).toBe("include");
    expect(calls[0]!.headers["x-scope-path"]).toBe("t.elite.dubai");
    expect(calls[0]!.headers["authorization"]).toBeUndefined();
  });

  it("omits X-Scope-Path at 'All'", async () => {
    const { api, calls } = client(() => json(snapshot()), { scopePath: () => null });
    await api.tenancy();
    expect(calls[0]!.headers["x-scope-path"]).toBeUndefined();
  });

  it("sends the idempotency key as the Idempotency-Key header on writes", async () => {
    const { api, calls } = client(() =>
      json({ id: "scp_1", type: "branch", name: "Dubai", path: "t.dubai", parentId: null }),
    );
    await api.saveScopeNode({
      idempotencyKey: "k-1",
      type: "branch",
      parentId: null,
      name: "Dubai",
    });
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.url).toBe(`${BASE}/tenancy/scopes`);
    expect(calls[0]!.headers["idempotency-key"]).toBe("k-1");
    expect(calls[0]!.body).toEqual({ type: "branch", parentId: null, name: "Dubai" });
  });

  it("puts path params in the URL and passes cursors through", async () => {
    const { api, calls } = client(() =>
      json({ items: [], nextCursor: null, chain: {}, canReveal: {}, actors: [], scopes: [] }),
    );
    await api.auditLog({ cursor: "c2", limit: 500 });
    expect(calls[0]!.url).toBe(`${BASE}/audit/log?cursor=c2&limit=100`);
    await api.auditLog({ cursor: null });
    expect(calls[1]!.url).not.toContain("cursor"); // null cursor = first page
  });

  it("unwraps list envelopes", async () => {
    const { api } = client(() => json({ academies: [{ id: "ten_1", slug: "elite" }] }));
    expect(await api.accountAcademies()).toEqual([{ id: "ten_1", slug: "elite" }]);
  });
});

describe("createHttpClient — bearer auth", () => {
  it("sends the bearer, refreshes once on 401 and retries with the new token", async () => {
    let token = "old";
    const refresh = vi.fn(async () => (token = "new"));
    const { api, calls } = client(
      (c) =>
        c.headers["authorization"] === "Bearer new"
          ? json(snapshot())
          : json({ code: "unauthenticated", message: "expired" }, 401),
      { auth: { kind: "bearer", token: async () => token, refresh } },
    );
    await expect(api.tenancy()).resolves.toMatchObject({ tenant: { id: "ten_real" } });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls.map((c) => c.headers["authorization"])).toEqual(["Bearer old", "Bearer new"]);
    expect(calls[0]!.credentials).toBe("omit");
  });

  it("stores a rotated session token and drops a cached JWT when the tenant changes", async () => {
    const onToken = vi.fn();
    const invalidate = vi.fn();
    const { api } = client(() => json(snapshot("ten_b", "ace"), 200, { "set-auth-token": "rot" }), {
      auth: { kind: "bearer", token: async () => "t", onToken, invalidate },
    });
    await api.switchTenant({ idempotencyKey: "k", tenantId: "ten_b" });
    expect(onToken).toHaveBeenCalledWith("rot");
    expect(invalidate).toHaveBeenCalledTimes(1);
    await api.tenancy(); // same tenant → no second invalidation
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("maps a 401 without refresh to unauthenticated", async () => {
    const { api } = client(() => json({ code: "unauthenticated", message: "no" }, 401), {
      auth: { kind: "bearer", token: async () => null },
    });
    await expect(api.tenancy()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
  });
});

describe("createHttpClient — retries", () => {
  it("retries 429 and 503, then succeeds", async () => {
    const answers = [
      json({ code: "resource_exhausted", message: "slow down" }, 429, { "retry-after": "1" }),
      json({ code: "unavailable", message: "busy" }, 503),
      json(snapshot()),
    ];
    const { api, calls } = client(() => answers.shift()!);
    await expect(api.tenancy()).resolves.toMatchObject({ tenant: { slug: "elite" } });
    expect(calls).toHaveLength(3);
  });

  it("gives up after the retry budget and surfaces the error", async () => {
    const { api, calls } = client(() => json({ code: "unavailable", message: "down" }, 503));
    await expect(api.verifyAuditChain()).rejects.toSatisfy((e) => isApiError(e, "unavailable"));
    expect(calls).toHaveLength(4); // 1 + 3 retries
  });

  it("does not retry other failures", async () => {
    const { api, calls } = client(() => json({ code: "internal", message: "boom" }, 500));
    await expect(api.tenancy()).rejects.toBeInstanceOf(HttpApiError);
    expect(calls).toHaveLength(1);
  });

  it("parses Retry-After", () => {
    expect(retryAfterMs("2")).toBe(2000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(retryAfterMs(null)).toBeNull();
  });
});

describe("createHttpClient — errors", () => {
  it("maps Encore codes onto the contract's", async () => {
    const cases: [string, number, string][] = [
      ["not_found", 404, "not_found"],
      ["permission_denied", 403, "permission_denied"],
      ["failed_precondition", 400, "failed_precondition"],
      ["already_exists", 409, "failed_precondition"],
      ["internal", 500, "unavailable"],
    ];
    for (const [code, status, expected] of cases) {
      const { api } = client(() => json({ code, message: code }, status));
      const e = await api.recordHistory("athlete", "ath_1").catch((x: unknown) => x);
      expect(e).toBeInstanceOf(HttpApiError);
      expect((e as HttpApiError).code).toBe(expected);
      expect((e as HttpApiError).encoreCode).toBe(code);
      expect((e as HttpApiError).status).toBe(status);
    }
  });

  it("keeps field errors from details.fields", async () => {
    const { api } = client(() =>
      json(
        {
          code: "invalid_argument",
          message: "bad",
          details: { fields: [{ field: "name", message: "Required" }] },
        },
        400,
      ),
    );
    const e = await api
      .saveScopeNode({ idempotencyKey: "k", type: "branch", parentId: null, name: "" })
      .catch((x: unknown) => x);
    expect(isApiError(e, "invalid_argument")).toBe(true);
    expect((e as HttpApiError).details).toEqual([{ field: "name", message: "Required" }]);
  });

  it("turns a network failure into unavailable", async () => {
    const { api } = client(() => {
      throw new TypeError("fetch failed");
    });
    const e = await api.tenancy().catch((x: unknown) => x);
    expect(isApiError(e, "unavailable")).toBe(true);
    expect((e as HttpApiError).encoreCode).toBe("network");
  });
});

describe("createHttpClient — fixture fallback", () => {
  // Studio switched off, so its (mapped) methods are the fixture-served example here.
  const noStudio = { services: DEFAULT_HTTP_SERVICES.filter((s) => s !== "studio") };

  it("serves unmapped methods from the fixture, signed in as the session's person", async () => {
    const fixture = createFixtureClient({ latencyMs: 0 });
    const email = (await fixture.demoAccounts()).find((a) => a.consoleRole === "owner")!.email;
    const { api, calls } = client(
      (c) =>
        c.url.endsWith("/auth/get-session")
          ? json({ session: { id: "s" }, user: { email } })
          : json(snapshot("ten_real", "elite")),
      noStudio,
    );
    const teams = await api.studioTeams();
    expect(teams.length).toBeGreaterThan(0);
    expect(calls.filter((c) => c.url.endsWith("/auth/get-session"))).toHaveLength(1);
    await api.studioBoards();
    expect(calls.filter((c) => c.url.endsWith("/auth/get-session"))).toHaveLength(1); // cached
  });

  it("me() is GET /identity/me, entering the first academy when the session has none", async () => {
    const meWire = (active: string | null) => ({
      user: {
        id: "usr_1",
        firstName: "Reem",
        lastName: "Aziz",
        email: "reem@elite.academy",
        phone: null,
        avatarUrl: null,
        locale: "en",
      },
      memberships: [
        {
          tenant: {
            id: "ten_real",
            name: "Elite",
            slug: "elite",
            logoUrl: null,
            brandColor: "#000",
          },
          personas: [],
        },
      ],
      activeTenantId: active,
      personas: [],
      grants: active ? [{ role: "owner", scopePath: "elite", expiresAt: null }] : [],
      athleteId: null,
      staffId: null,
      consoleRole: active ? "owner" : null,
    });
    let entered = false;
    const { api, calls } = client((c) => {
      if (c.url.endsWith("/identity/switch-tenant")) {
        entered = true;
        return json(snapshot("ten_real", "elite"));
      }
      if (c.url.endsWith("/identity/me")) return json(meWire(entered ? "ten_real" : null));
      return json({});
    });
    const me = await api.me();
    expect(me).toMatchObject({ activeTenantId: "ten_real", consoleRole: "owner" });
    expect(calls.map((c) => c.url.replace(BASE, ""))).toEqual([
      "/identity/me",
      "/identity/switch-tenant",
      "/identity/me",
    ]);
    expect(calls[1]!.body).toEqual({ tenantId: "ten_real" });
    expect(calls[1]!.headers["idempotency-key"]).toBeTruthy();
    expect(api.backing["me"]).toBe("http");

    // An account with no academy at all is refused (the apps sign it out).
    const lonely = client((c) =>
      c.url.endsWith("/identity/me") ? json({ ...meWire(null), memberships: [] }) : json({}),
    );
    await expect(lonely.api.me()).rejects.toSatisfy((e) => isApiError(e, "permission_denied"));
  });

  it("is unauthenticated when there is no session", async () => {
    const { api } = client(() => json(null), noStudio);
    await expect(api.studioTeams()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
  });

  it("refuses an account the fixture world doesn't know", async () => {
    const { api } = client(
      () => json({ session: {}, user: { email: "nobody@example.com" } }),
      noStudio,
    );
    await expect(api.studioTeams()).rejects.toSatisfy((e) => isApiError(e, "failed_precondition"));
  });

  it("signOut drops the shadow session", async () => {
    const fixture = createFixtureClient({ latencyMs: 0 });
    const email = (await fixture.demoAccounts())[0]!.email;
    let signedIn = true;
    const { api } = client(
      () => json(signedIn ? { session: {}, user: { email } } : null),
      noStudio,
    );
    await api.studioTeams();
    await api.signOut();
    signedIn = false;
    await expect(api.studioTeams()).rejects.toSatisfy((e) => isApiError(e, "unauthenticated"));
  });

  it("reports what each method is backed by", () => {
    const { api } = client(() => json({}), noStudio);
    expect(api.backing["tenancy"]).toBe("http");
    expect(api.backing["studioTeams"]).toBe("fixture");
    expect(client(() => json({})).api.backing["studioTeams"]).toBe("http");
    expect(api.backing["me"]).toBe("http");
    expect(api.backing["signIn"]).toBe("fixture");
  });
});

describe("apiCoverage", () => {
  it("lists every contract method once, mapped rows with their endpoint", () => {
    const r = apiCoverage(createFixtureClient({ latencyMs: 0 }));
    expect(r.total).toBe(r.http + r.ready + r.fixture);
    expect(new Set(r.rows.map((x) => x.method)).size).toBe(r.total);
    for (const name of Object.keys(HTTP_ROUTES))
      expect(r.rows.find((x) => x.method === name)?.backing).toMatch(/^(http|ready)$/);
    expect(r.rows.find((x) => x.method === "signIn")).toMatchObject({ backing: "fixture" });
    expect(r.rows.find((x) => x.method === "auditLog")).toMatchObject({
      backing: "http",
      endpoint: "GET /audit/log",
      service: "audit",
    });
  });

  it("keeps a mapped service on the fixture until it is switched on", async () => {
    const fx = createFixtureClient({ latencyMs: 0 });
    // Any mapped-but-not-switched-on service stays on the fixture (which one changes as lanes land).
    const ready = apiCoverage(fx).rows.find((x) => x.backing === "ready")!;
    expect(ready).toBeDefined();
    expect(apiCoverage(fx).rows.find((x) => x.method === "enrollAthlete")?.backing).toBe("http");
    const all = apiCoverage(fx, { services: "all" });
    expect(all.ready).toBe(0);
    expect(all.rows.find((x) => x.method === ready.method)?.backing).toBe("http");

    const { api } = client(() => json({}));
    expect(api.backing[ready.method]).toBe("fixture");
    expect(api.backing["adminAthletePage"]).toBe("http");
    const f = mockFetch(() => json({ entries: [] }));
    const wide = createHttpClient({
      baseURL: BASE,
      auth: { kind: "cookie" },
      fetch: f.fetch,
      fixture: fx,
      services: [ready.service!],
    });
    expect(wide.backing[ready.method]).toBe("http");
    expect(wide.backing["tenancy"]).toBe("fixture");
  });
});

describe("pagination + mode", () => {
  it("walks cursor pages until nextCursor is null", async () => {
    const pages: Record<string, { items: number[]; nextCursor: string | null }> = {
      "": { items: [1, 2], nextCursor: "b" },
      b: { items: [3], nextCursor: "c" },
      c: { items: [], nextCursor: null },
    };
    expect(await collectAll(async (cur) => pages[cur ?? ""]!)).toEqual([1, 2, 3]);
    expect(clampLimit(0)).toBe(1);
    expect(clampLimit(1000)).toBe(100);
    expect(clampLimit(undefined)).toBeUndefined();
  });

  it("defaults to fixture unless http has a URL", () => {
    expect(resolveApiMode(undefined, undefined)).toEqual({ mode: "fixture" });
    expect(resolveApiMode("fixture", "http://x")).toEqual({ mode: "fixture" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(resolveApiMode("http", "")).toEqual({ mode: "fixture" });
    warn.mockRestore();
    expect(resolveApiMode("http", "http://x", "all")).toEqual({
      mode: "http",
      baseURL: "http://x",
      services: "all",
      strict: false,
    });
    expect(resolveApiMode("http", "http://x", " tenancy, people ")).toMatchObject({
      services: ["tenancy", "people"],
    });
    expect(resolveApiMode("HTTP", "http://localhost:4000/")).toEqual({
      mode: "http",
      baseURL: "http://localhost:4000",
      strict: false,
    });
  });

  it("is strict in staging / production: no fixture default, ever", () => {
    for (const env of ["staging", "production"] as const) {
      expect(resolveApiMode(undefined, undefined, undefined, env)).toMatchObject({
        mode: "misconfigured",
      });
      expect(resolveApiMode("fixture", "http://x", undefined, env)).toMatchObject({
        mode: "misconfigured",
      });
      expect(resolveApiMode("http", "", undefined, env)).toMatchObject({ mode: "misconfigured" });
      expect(resolveApiMode("http", "https://api.x/", undefined, env)).toEqual({
        mode: "http",
        baseURL: "https://api.x",
        strict: true,
      });
    }
  });
});

describe("createHttpClient strict", () => {
  const strictClient = (fetchImpl: typeof fetch) =>
    createHttpClient({ baseURL: BASE, auth: { kind: "cookie" }, strict: true, fetch: fetchImpl });

  it("needs a fixture unless strict", () => {
    expect(() => createHttpClient({ baseURL: BASE, auth: { kind: "cookie" } })).toThrow(/fixture/);
  });

  it("refuses the fixture fallback: unmapped methods reject with 'unavailable', no request is made", async () => {
    const { fetch, calls } = mockFetch(() => json({}));
    // Studio switched off: its methods have no live endpoint, and a fixture-backed client
    // would answer with demo boards.
    const api = createHttpClient({
      baseURL: BASE,
      auth: { kind: "cookie" },
      strict: true,
      fetch,
      services: DEFAULT_HTTP_SERVICES.filter((s) => s !== "studio"),
    });
    const err = await api.studioBoards().catch((e: unknown) => e);
    expect(isApiError(err, "unavailable")).toBe(true);
    // an unmapped method the client never heard of is refused the same way
    const other = await (api as unknown as Record<string, () => Promise<unknown>>)
      .someFutureMethod!().catch((e: unknown) => e);
    expect(isApiError(other, "unavailable")).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("stays awaitable and keeps mapped methods on http", async () => {
    const { fetch } = mockFetch(() => json({}));
    const api = strictClient(fetch);
    expect(await Promise.resolve(api)).toBe(api);
    expect(api.backing["me"]).toBe("http");
    await expect(api.signIn({ email: "a@b.c" })).rejects.toMatchObject({ code: "unavailable" });
  });

  it("routes of a switched-off service are refused too, not sent to the fixture", async () => {
    const { fetch, calls } = mockFetch(() => json({}));
    const api = createHttpClient({
      baseURL: BASE,
      auth: { kind: "cookie" },
      strict: true,
      services: ["identity"],
      fetch,
    });
    await expect(api.adminAthletes({})).rejects.toMatchObject({ code: "unavailable" });
    expect(calls).toHaveLength(0);
  });
});

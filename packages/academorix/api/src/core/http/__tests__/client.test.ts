import { describe, expect, it, vi } from "vitest";

import { isApiError, isRetryableError, NotAvailableError } from "../../errors";
import { createHttpClient, type HttpAuth } from "../client";
import { apiCoverage } from "../coverage";
import { HttpApiError } from "../errors";
import { LOCAL_API_URL, resolveApiMode } from "../mode";
import { clampLimit, collectAll } from "../pagination";
import { retryAfterMs } from "../retry";
import { DEFAULT_HTTP_SERVICES, HTTP_ROUTES } from "../routes";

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

/** The harmless expired cookie the server sends when an answer replaces no session cookie (ACA-2769). */
const NO_COOKIE = "academorix-rotation-none=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax";

function client(
  handler: Handler,
  extra: {
    auth?: HttpAuth;
    scopePath?: () => string | null;
    tenantHint?: () => string | null;
    services?: readonly string[];
    localDevelopment?: boolean;
    devTools?: boolean;
    devToolsBaseURL?: string;
  } = {},
) {
  const f = mockFetch(handler);
  const api = createHttpClient({
    baseURL: `${BASE}/`,
    auth: extra.auth ?? { kind: "cookie" },
    fetch: f.fetch,
    retry: noSleep,
    ...(extra.scopePath ? { scopePath: extra.scopePath } : {}),
    ...(extra.tenantHint ? { tenantHint: extra.tenantHint } : {}),
    ...(extra.services ? { services: extra.services } : {}),
    ...(extra.localDevelopment ? { localDevelopment: true } : {}),
    ...(extra.devTools ? { devTools: true } : {}),
    ...(extra.devToolsBaseURL ? { devToolsBaseURL: extra.devToolsBaseURL } : {}),
  });
  return { api, ...f };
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

  it("sends this tab's academy as X-Tenant-Hint (ADR 0014 §5), and nothing without one", async () => {
    const hinted = client(() => json(snapshot()), { tenantHint: () => "ten_real" });
    await hinted.api.tenancy();
    expect(hinted.calls[0]!.headers["x-tenant-hint"]).toBe("ten_real");
    const plain = client(() => json(snapshot()), { tenantHint: () => null });
    await plain.api.tenancy();
    expect(plain.calls[0]!.headers["x-tenant-hint"]).toBeUndefined();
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

  it("sends a business entity for verification with only the idempotency key", async () => {
    const { api, calls } = client(() =>
      json({ id: "ent_1", ibanMasked: "AE07 •••• 3456", verificationStatus: "pending" }),
    );
    const e = await api.requestEntityVerification({
      idempotencyKey: "k-ver",
      id: "ent_1" as never,
    });
    expect(e.verificationStatus).toBe("pending");
    expect(calls[0]!.method).toBe("PUT");
    expect(calls[0]!.url).toBe(`${BASE}/account/entities/ent_1/verification`);
    expect(calls[0]!.headers["idempotency-key"]).toBe("k-ver");
    expect(calls[0]!.body).toBeNull();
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
    const { api } = client(
      () =>
        json(snapshot("ten_b", "ace"), 200, { "set-auth-token": "rot", "set-cookie": NO_COOKIE }),
      {
        auth: { kind: "bearer", token: async () => "t", onToken, invalidate },
      },
    );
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

describe("createHttpClient — no fixture, ever", () => {
  // Studio switched off: its mapped methods are the example of a switched-off service here.
  const noStudio = { services: DEFAULT_HTTP_SERVICES.filter((s) => s !== "studio") };

  it("a switched-off service's methods reject with NotAvailableError and make no request", async () => {
    const { api, calls } = client(() => json({}), noStudio);
    const err = await api.studioBoards().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotAvailableError);
    expect(isApiError(err, "unavailable")).toBe(true);
    expect(isRetryableError(err)).toBe(false);
    expect(api.backing["studioBoards"]).toBe("off");
    expect(calls).toHaveLength(0);
    // S.37: the refusal names the service, never a vague "isn't available yet".
    expect((err as NotAvailableError).service).toBe("studio");
    expect((err as Error).message).toBe("studioBoards: the studio service is switched off here.");
  });

  it("an unmapped method rejects the same way", async () => {
    const { api, calls } = client(() => json({}));
    const other: unknown = Reflect.get(api, "someFutureMethod");
    expect(typeof other).toBe("function");
    const err = await (other as () => Promise<unknown>)().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotAvailableError);
    expect((err as NotAvailableError).service).toBeNull();
    expect((err as Error).message).toBe("someFutureMethod has no endpoint on this server.");
    expect(calls).toHaveLength(0);
  });

  it("the person registry is switched off by default", async () => {
    const { api, calls } = client(() => json({}));
    expect(DEFAULT_HTTP_SERVICES).not.toContain("person-registry");
    for (const [name] of Object.entries(HTTP_ROUTES).filter(
      ([, route]) => route?.service === "person-registry",
    ))
      expect(api.backing[name]).toBe("off");
    const err = await api.myAcademorixIds().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NotAvailableError);
    expect((err as NotAvailableError).service).toBe("person-registry");
    expect((err as Error).message).toBe("Global ID links are switched off in this region.");
    expect(calls).toHaveLength(0);
  });

  it("stays awaitable (promise probes pass through)", async () => {
    const { api } = client(() => json({}));
    expect(await Promise.resolve(api)).toBe(api);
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
        // The server always sends a Set-Cookie here (ACA-2769: the session's token is replaced).
        return json(snapshot("ten_real", "elite"), 200, { "set-cookie": NO_COOKIE });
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

  it("me() is served over http even when identity isn't in the switched-on list", () => {
    const { api } = client(() => json({}), { services: ["people"] });
    expect(api.backing["me"]).toBe("http");
    expect(api.backing["tenancy"]).toBe("off");
  });
});

describe("createHttpClient — session plumbing", () => {
  it("signIn is not a client method: Better Auth signs in (no request is made)", async () => {
    const { api, calls } = client(() => json({}));
    await expect(api.signIn({ email: "sara@elite.academy" })).rejects.toBeInstanceOf(
      NotAvailableError,
    );
    expect(calls).toHaveLength(0);
    expect(api.backing["signIn"]).toBe("session");
  });

  it("setToken pins a bearer; signOut forgets it", async () => {
    const { api, calls } = client(() => json(snapshot()), {
      auth: { kind: "bearer", token: async () => "stored" },
    });
    api.setToken("pinned");
    await api.tenancy();
    expect(calls[0]!.headers["authorization"]).toBe("Bearer pinned");
    await api.signOut();
    await api.tenancy();
    expect(calls[1]!.headers["authorization"]).toBe("Bearer stored");
  });

  it("signOut and setToken drop the cached JWT, so the next person never inherits it", async () => {
    const invalidate = vi.fn();
    const { api } = client(() => json(snapshot()), {
      auth: { kind: "bearer", token: async () => "jwt", invalidate },
    });
    await api.signOut();
    expect(invalidate).toHaveBeenCalledTimes(1);
    api.setToken("support");
    api.setToken(null);
    expect(invalidate).toHaveBeenCalledTimes(3);
  });

  it("demoAccounts is [] unless a local development build asks the backend", async () => {
    const { api, calls } = client(() => json({ accounts: [] }));
    expect(await api.demoAccounts()).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("demoAccounts lists the dev seed's accounts from GET /dev/demo-accounts", async () => {
    const { api, calls } = client(
      () =>
        json({
          accounts: [
            {
              email: "reem@elite.academy",
              name: "Reem Aziz",
              description: "Owner",
              personas: [],
              consoleRole: "owner",
            },
            {
              email: "sara@elite.academy",
              name: "Sara Haddad",
              description: "Coach and parent",
              personas: ["coach", "family", "staff", "not-a-persona"],
              consoleRole: null,
            },
          ],
        }),
      { localDevelopment: true },
    );
    expect(await api.demoAccounts()).toEqual([
      {
        email: "reem@elite.academy",
        name: "Reem Aziz",
        description: "Owner",
        personas: [],
        consoleRole: "owner",
      },
      {
        email: "sara@elite.academy",
        name: "Sara Haddad",
        description: "Coach and parent",
        personas: ["coach", "family", "staff"],
      },
    ]);
    expect(calls[0]!.url).toBe(`${BASE}/dev/demo-accounts`);
  });

  it("demoAccounts is [] when the backend isn't local (the endpoint is a 404 there)", async () => {
    const { api } = client(() => json({ code: "not_found", message: "not found" }, 404), {
      localDevelopment: true,
    });
    expect(await api.demoAccounts()).toEqual([]);
  });

  it("a test-environment build (devTools) asks the backend for the seed accounts too", async () => {
    const { api, calls } = client(() => json({ accounts: [] }), { devTools: true });
    expect(await api.demoAccounts()).toEqual([]);
    expect(calls[0]!.url).toBe(`${BASE}/dev/demo-accounts`);
    expect(calls[0]!.credentials).toBe("include");
  });

  it("a refused seed list (production, no valid Access token: 404) is an empty list", async () => {
    const { api } = client(() => json({ code: "not_found", message: "not found" }, 404), {
      devTools: true,
    });
    expect(await api.demoAccounts()).toEqual([]);
  });
});

describe("createHttpClient — devSeedSignIn (Dev tools, test environments)", () => {
  it("posts the address to the Better Auth route with the browser's cookie", async () => {
    const { api, calls } = client(() => json({ ok: true, userId: "usr_1" }), { devTools: true });
    await api.devSeedSignIn({ email: "reem@elite.academy" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${BASE}/auth/dev/seed-sign-in`);
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.credentials).toBe("include");
    expect(calls[0]!.body).toEqual({ email: "reem@elite.academy" });
    expect(api.backing["devSeedSignIn"]).toBe("session");
  });

  it("a build without Dev tools refuses without a request", async () => {
    const { api, calls } = client(() => json({ ok: true }));
    await expect(api.devSeedSignIn({ email: "reem@elite.academy" })).rejects.toBeInstanceOf(
      NotAvailableError,
    );
    expect(calls).toHaveLength(0);
  });

  it("a non-seed address is permission_denied; a refused environment is not_found", async () => {
    const denied = client(
      () => json({ code: "NOT_A_SEED_ACCOUNT", message: "only seed accounts" }, 403),
      { devTools: true },
    );
    await expect(denied.api.devSeedSignIn({ email: "someone@example.com" })).rejects.toSatisfy(
      (e) => isApiError(e, "permission_denied"),
    );
    const refused = client(() => json({ message: "not found" }, 404), { devTools: true });
    await expect(refused.api.devSeedSignIn({ email: "reem@elite.academy" })).rejects.toSatisfy(
      (e) => isApiError(e, "not_found"),
    );
  });

  it("a bearer client keeps the session token the server minted", async () => {
    const onToken = vi.fn();
    const { api } = client(() => json({ ok: true }, 200, { "set-auth-token": "tok_seed" }), {
      devTools: true,
      auth: { kind: "bearer", token: async () => null, onToken },
    });
    await api.devSeedSignIn({ email: "reem@elite.academy" });
    expect(onToken).toHaveBeenCalledWith("tok_seed");
  });
});

describe("createHttpClient — Dev tools through the staging console's Worker (devToolsBaseURL)", () => {
  const EDGE = "https://staging.console.test/api";

  it("lists the seed accounts on the console's origin; other calls still go to the API", async () => {
    const { api, calls } = client(
      (c) => (c.url.endsWith("/dev/demo-accounts") ? json({ accounts: [] }) : json(snapshot())),
      { devTools: true, devToolsBaseURL: `${EDGE}/` },
    );
    expect(await api.demoAccounts()).toEqual([]);
    expect(calls[0]!.url).toBe(`${EDGE}/dev/demo-accounts`);
    expect(calls[0]!.credentials).toBe("include");
  });

  it("signs in through a one-time hand-off redeemed at the API's own host", async () => {
    const { api, calls } = client(
      (c) =>
        c.url.endsWith("/auth/dev/seed-sign-in")
          ? json({ ok: true, userId: "usr_1", handoff: "one-time" })
          : json({ ok: true }),
      { devTools: true, devToolsBaseURL: EDGE },
    );
    await api.devSeedSignIn({ email: "reem@elite.academy" });
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ["POST", `${EDGE}/auth/dev/seed-sign-in`],
      ["POST", `${BASE}/auth/console-handoff/redeem`],
    ]);
    expect(calls[0]!.body).toEqual({ email: "reem@elite.academy", handoff: true });
    expect(calls[1]!.body).toEqual({ token: "one-time" });
    expect(calls.every((c) => c.credentials === "include")).toBe(true);
  });

  it("no hand-off in the answer, or a refused redeem, is an error, never a silent success", async () => {
    const none = client(() => json({ ok: true, userId: "usr_1" }), {
      devTools: true,
      devToolsBaseURL: EDGE,
    });
    await expect(none.api.devSeedSignIn({ email: "reem@elite.academy" })).rejects.toSatisfy((e) =>
      isApiError(e, "unavailable"),
    );
    expect(none.calls).toHaveLength(1);
    const expired = client(
      (c) =>
        c.url.endsWith("/auth/dev/seed-sign-in")
          ? json({ ok: true, handoff: "one-time" })
          : json({ code: "HANDOFF_EXPIRED", message: "link expired" }, 403),
      { devTools: true, devToolsBaseURL: EDGE },
    );
    await expect(expired.api.devSeedSignIn({ email: "reem@elite.academy" })).rejects.toSatisfy(
      (e) => isApiError(e, "aborted"),
    );
    const other = client(
      (c) =>
        c.url.endsWith("/auth/dev/seed-sign-in")
          ? json({ ok: true, handoff: "one-time" })
          : json({ code: "SIGNED_IN_AS_OTHER", message: "signed in as someone else" }, 409),
      { devTools: true, devToolsBaseURL: EDGE },
    );
    await expect(other.api.devSeedSignIn({ email: "reem@elite.academy" })).rejects.toSatisfy((e) =>
      isApiError(e, "failed_precondition"),
    );
  });

  it("the same origin as the API signs in directly, without a hand-off", async () => {
    const { api, calls } = client(() => json({ ok: true, userId: "usr_1" }), {
      devTools: true,
      devToolsBaseURL: BASE,
    });
    await api.devSeedSignIn({ email: "reem@elite.academy" });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ email: "reem@elite.academy" });
  });
});

describe("apiCoverage", () => {
  it("lists every mapped method once, with its endpoint, plus the session plumbing", () => {
    const r = apiCoverage();
    expect(r.total).toBe(r.http + r.off + r.none);
    expect(new Set(r.rows.map((x) => x.method)).size).toBe(r.total);
    for (const name of Object.keys(HTTP_ROUTES))
      expect(r.rows.find((x) => x.method === name)?.backing).toMatch(/^(http|off)$/);
    expect(r.rows.find((x) => x.method === "signIn")).toMatchObject({ backing: "none" });
    expect(r.rows.find((x) => x.method === "auditLog")).toMatchObject({
      backing: "http",
      endpoint: "GET /audit/log",
      service: "audit",
    });
  });

  it("a mapped service is off until it is switched on, and agrees with the client", () => {
    const off = apiCoverage().rows.find((x) => x.backing === "off")!;
    expect(off).toBeDefined();
    const all = apiCoverage({ services: "all" });
    expect(all.off).toBe(0);
    expect(all.rows.find((x) => x.method === off.method)?.backing).toBe("http");

    const { api } = client(() => json({}));
    expect(api.backing[off.method]).toBe("off");
    expect(api.backing["adminAthletePage"]).toBe("http");
    const wide = client(() => json({}), { services: [off.service!] });
    expect(wide.api.backing[off.method]).toBe("http");
    expect(wide.api.backing["tenancy"]).toBe("off");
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

  it("development defaults to the local Encore API; the URL overrides it", () => {
    expect(resolveApiMode(undefined, undefined)).toEqual({
      mode: "http",
      baseURL: LOCAL_API_URL,
      localDevelopment: true,
    });
    expect(resolveApiMode("")).toMatchObject({ baseURL: "http://localhost:4000" });
    expect(resolveApiMode("http://192.168.1.20:4000/")).toEqual({
      mode: "http",
      baseURL: "http://192.168.1.20:4000",
      localDevelopment: true,
    });
    expect(resolveApiMode("http://x", "all")).toMatchObject({ services: "all" });
    expect(resolveApiMode("http://x", " tenancy, people ")).toMatchObject({
      services: ["tenancy", "people"],
    });
    expect(resolveApiMode("localhost:4000")).toMatchObject({ mode: "misconfigured" });
  });

  it("staging / production need their API URL — no fallback", () => {
    for (const env of ["staging", "production"] as const) {
      expect(resolveApiMode(undefined, undefined, env)).toMatchObject({ mode: "misconfigured" });
      expect(resolveApiMode("  ", undefined, env)).toMatchObject({ mode: "misconfigured" });
      expect(resolveApiMode("https://api.x/", undefined, env)).toEqual({
        mode: "http",
        baseURL: "https://api.x",
        localDevelopment: false,
      });
    }
  });
});

import { describe, expect, it, vi } from "vitest";

import { memoryTokenStore } from "../client";
import { rotatingBearer, TRADE_RETRY_MS } from "../rotating-bearer";

/* ACA-2783: the app side of rotating refresh tokens, against a fake server. */

const b64url = (o: unknown) =>
  Buffer.from(JSON.stringify(o))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const jwt = (exp: number, tag = "") => `${b64url({ alg: "EdDSA" })}.${b64url({ exp, tag })}.sig`;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Call {
  url: string;
  auth: string | null;
  body: unknown;
}

/** A fake server: single-use refresh tokens, a reuse ends the family (like the real one). */
function server(opts: { rotates?: boolean; now: () => number }) {
  const calls: Call[] = [];
  let n = 0;
  const live = new Set<string>();
  const spent = new Set<string>();
  let ended = false;
  const issue = () => {
    n += 1;
    const refreshToken = `amr_${n}`;
    live.add(refreshToken);
    const exp = Math.floor(opts.now() / 1000) + 600;
    return {
      accessToken: jwt(exp, `a${n}`),
      accessExpiresAt: new Date(exp * 1000).toISOString(),
      refreshToken,
      refreshExpiresAt: new Date(opts.now() + 14 * 86_400_000).toISOString(),
    };
  };
  const fetch = vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
    const url = String(u);
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, auth: headers.get("authorization"), body });
    if (url.endsWith("/identity/tokens/start")) {
      if (!opts.rotates) return json({ code: "not_found" }, 404);
      if (headers.get("authorization") !== "Bearer sess") return json({ code: "x" }, 401);
      return json(issue());
    }
    if (url.endsWith("/identity/tokens/refresh")) {
      const t = String(body?.refreshToken);
      if (spent.has(t)) {
        ended = true;
        return json({ code: "identity_session_ended" }, 401);
      }
      if (ended || !live.has(t)) return json({ code: "identity_session_ended" }, 401);
      live.delete(t);
      spent.add(t);
      return json(issue());
    }
    if (url.endsWith("/identity/tokens/revoke")) {
      ended = true;
      return json({ ok: true });
    }
    if (url.endsWith("/auth/token")) {
      if (headers.get("authorization") !== "Bearer sess") return json({}, 401);
      return json({ token: jwt(Math.floor(opts.now() / 1000) + 600, "legacy") });
    }
    return json({}, 404);
  });
  return { fetch, calls, ended: () => ended, spent };
}

const setup = (rotates: boolean, initial: string | null = "sess") => {
  let now = 1_800_000_000_000;
  const clock = () => now;
  const srv = server({ rotates, now: clock });
  const storage = memoryTokenStore(initial);
  const creds = rotatingBearer({
    apiBaseURL: "https://api.test/",
    authBaseURL: "https://api.test/auth",
    storage,
    fetch: srv.fetch,
    now: clock,
  });
  return {
    srv,
    storage,
    creds,
    tick: (ms: number) => {
      now += ms;
    },
  };
};

describe("rotatingBearer", () => {
  it("trades the session token on first use; the device keeps only the refresh token", async () => {
    const { creds, storage, srv } = setup(true);
    const t = await creds.auth.token();
    expect(t).toContain(".");
    expect(srv.calls[0]).toMatchObject({
      url: "https://api.test/identity/tokens/start",
      auth: "Bearer sess",
    });
    expect(await storage.get()).toBe("rt1:amr_1");
    // Cached in memory until a minute before it expires.
    expect(await creds.auth.token()).toBe(t);
    expect(srv.fetch).toHaveBeenCalledTimes(1);
  });

  it("each refresh spends the token and stores the next one before the new access token is used", async () => {
    const { creds, storage, srv, tick } = setup(true);
    await creds.auth.token();
    tick(541_000); // inside the last minute
    const t2 = await creds.auth.token();
    expect(srv.calls[1]).toMatchObject({ body: { refreshToken: "amr_1" } });
    expect(await storage.get()).toBe("rt1:amr_2");
    expect(t2).not.toBeNull();
    expect(srv.spent.has("amr_1")).toBe(true);
  });

  it("keeps one refresh in flight: callers at once share it (never a reuse)", async () => {
    const { creds, srv, tick } = setup(true);
    await creds.auth.token();
    tick(600_000);
    const all = await Promise.all([creds.auth.token(), creds.auth.refresh(), creds.auth.token()]);
    expect(new Set(all).size).toBe(1);
    expect(srv.calls.filter((c) => c.url.endsWith("/refresh"))).toHaveLength(1);
    expect(srv.ended()).toBe(false);
  });

  it("a refused refresh (the family ended) clears storage: the app signs in again", async () => {
    const { creds, storage, srv, tick } = setup(true);
    await creds.auth.token();
    srv.spent.add("amr_1"); // someone else spent it first
    tick(600_000);
    expect(await creds.auth.token()).toBeNull();
    expect(await storage.get()).toBeNull();
  });

  it("offline: keeps the refresh token for the next try", async () => {
    const { creds, storage, srv, tick } = setup(true);
    await creds.auth.token();
    tick(600_000);
    srv.fetch.mockImplementationOnce(async () => {
      throw new TypeError("Network request failed");
    });
    await creds.auth.token();
    expect(await storage.get()).toBe("rt1:amr_1");
    expect(await creds.auth.token()).not.toBeNull();
    expect(await storage.get()).toBe("rt1:amr_2");
  });

  it("a server that does not rotate leaves the app on its session token (older server)", async () => {
    const { creds, storage, srv } = setup(false);
    const t = await creds.auth.token();
    expect(t).toContain(".");
    expect(srv.calls.map((c) => c.url)).toEqual([
      "https://api.test/identity/tokens/start",
      "https://api.test/auth/token",
    ]);
    expect(await storage.get()).toBe("sess");
    // The trade is not asked again on every mint, only after an hour.
    await creds.auth.refresh();
    expect(srv.calls.filter((c) => c.url.endsWith("/start"))).toHaveLength(1);
    expect(TRADE_RETRY_MS).toBe(3_600_000);
  });

  it("the session-token path: a 401 when the session ended clears it, no crash", async () => {
    const { creds, storage } = setup(false, "dead");
    await expect(creds.auth.token()).resolves.toBeNull();
    expect(await storage.get()).toBeNull();
    await expect(creds.auth.token()).resolves.toBeNull();
  });

  it("invalidate() (the academy changed): the next token is a fresh one", async () => {
    const { creds, srv } = setup(true);
    const a = await creds.auth.token();
    creds.auth.invalidate();
    const b = await creds.auth.token();
    expect(b).not.toBe(a);
    expect(srv.calls.filter((c) => c.url.endsWith("/refresh"))).toHaveLength(1);
  });

  it("the identity client's store: the access JWT once rotating, the session token before", async () => {
    const { creds } = setup(true);
    const before = setup(false).creds;
    expect(await before.store.get()).toBe("sess");
    const t = await creds.store.get();
    expect(t).toContain(".");
    expect(t).not.toBe("sess");
  });

  it("sign-out revokes the family and clears the device, even with a refresh in flight", async () => {
    const { creds, storage, srv, tick } = setup(true);
    await creds.auth.token();
    tick(600_000);
    const pending = creds.auth.token();
    await creds.store.clear();
    await pending;
    expect(await storage.get()).toBeNull();
    const revoke = srv.calls.find((c) => c.url.endsWith("/revoke"));
    expect(revoke?.body).toEqual({ refreshToken: "amr_2" });
  });

  it("a new sign-in replaces the family (the old one is revoked); the same session again is a no-op", async () => {
    const { creds, storage, srv } = setup(true);
    await creds.auth.token();
    await creds.store.set("other");
    expect(srv.calls.find((c) => c.url.endsWith("/revoke"))?.body).toEqual({
      refreshToken: "amr_1",
    });
    expect(await storage.get()).toBe("other");
    const before = srv.fetch.mock.calls.length;
    await creds.store.set("other.c2ln");
    expect(await storage.get()).toBe("other");
    expect(srv.fetch.mock.calls.length).toBe(before);
  });

  it("signed out: no token, nothing called", async () => {
    const { creds, srv } = setup(true, null);
    expect(await creds.auth.token()).toBeNull();
    expect(await creds.store.get()).toBeNull();
    expect(srv.fetch).not.toHaveBeenCalled();
  });
});

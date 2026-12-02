import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { finishSignIn, legacyInvitationRedirect, startInvitation, startSignIn } from "../auth.ts";
import { PKCE_COOKIE, SESSION_COOKIE, sessionCookie } from "../cookies.ts";
import { deviceOf } from "../device.ts";
import { CSP, SECURITY_HEADERS, assetCachePolicy, referrerPolicyFor } from "../headers.ts";
import { cleanHost, originOf, resolveAuthorityHost } from "../hosts.ts";
import worker, { handle, type Env } from "../index.ts";
import { clearHostIdentityCache } from "../manifest.ts";
import { packPkce, pkceChallenge, safePath, unpackPkce } from "../pkce.ts";
import { apiPathOf, notAvailable, upstreamHeaders } from "../proxy.ts";

const API = "https://api.example.test";
const AUTH = "https://auth.example.test";
const HOST = "oversight.nysa.example";
const cfg = { API_ORIGIN: API, AUTH_ORIGIN: AUTH };
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const STATE = "abcdefghijklmnopqrstuvwx";
const TOKEN = "QeoIfV75HSLcGwaHLZ0l7hpioNVJRuvZ";

const found = () =>
  Response.json({
    outcome: "found",
    realm: { kind: "authority", name: "N", shortName: "N", surface: "officials" },
  });
const unknown = () => Response.json({ outcome: "unknown_host", realm: null });

type Call = { url: string; init?: RequestInit };
function fakeApi(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { f, calls };
}

const cookieHeader = (...pairs: [string, string][]) =>
  pairs.map(([k, v]) => `${k}=${v}`).join("; ");
const setCookies = (res: Response) => res.headers.getSetCookie();

describe("hosts", () => {
  it("cleans a host: case, port, trailing dot", () => {
    assert.equal(cleanHost("Oversight.NYSA.localhost:3403"), "oversight.nysa.localhost");
    assert.equal(cleanHost("a.example."), "a.example");
  });
  it("refuses what is not a host name", () => {
    for (const bad of [
      "",
      null,
      undefined,
      "localhost",
      "127.0.0.1",
      "[::1]",
      "a b.example",
      "a/b.example",
      "-a.example",
      "x.example/evil",
    ])
      assert.equal(cleanHost(bad as string), null, String(bad));
  });
  it("reads an origin", () => {
    assert.equal(originOf("https://api.example.test/path"), "https://api.example.test");
    assert.equal(originOf("javascript:alert(1)"), null);
    assert.equal(originOf(undefined), null);
  });
  it("asks the API whether a host is an authority's", async () => {
    assert.equal(await resolveAuthorityHost(HOST, API, fakeApi(found).f), true);
    assert.equal(await resolveAuthorityHost(HOST, API, fakeApi(unknown).f), false);
    assert.equal(
      await resolveAuthorityHost(
        HOST,
        API,
        fakeApi(() => Response.json({ outcome: "found", realm: { kind: "organization" } })).f,
      ),
      false,
    );
    assert.equal(
      await resolveAuthorityHost(HOST, API, fakeApi(() => new Response("x", { status: 500 })).f),
      false,
    );
    assert.equal(
      await resolveAuthorityHost(HOST, API, (() =>
        Promise.reject(new Error("down"))) as unknown as typeof fetch),
      false,
    );
  });
});

describe("pkce and redirect safety", () => {
  it("S256 matches the RFC 7636 appendix B vector", async () => {
    assert.equal(await pkceChallenge(VERIFIER), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
  it("next must be a path of this host: never an open redirect", () => {
    assert.equal(safePath("/requests?tab=open"), "/requests?tab=open");
    for (const bad of [
      "//evil.example",
      "/\\evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "evil",
      "",
      null,
      undefined,
      "/a b",
      "/a\nb",
      "/auth/callback?code=x",
      "/auth",
      "/api/oversight/session",
      `/${"a".repeat(600)}`,
    ])
      assert.equal(safePath(bad as string), "/", JSON.stringify(bad));
  });
  it("the cookie value round-trips and refuses a mangled one", () => {
    const packed = packPkce({ state: STATE, verifier: VERIFIER, next: "/a.b/c?x=1" });
    assert.deepEqual(unpackPkce(packed), { state: STATE, verifier: VERIFIER, next: "/a.b/c?x=1" });
    assert.equal(unpackPkce(null), null);
    assert.equal(unpackPkce("a.b"), null);
    assert.equal(unpackPkce(`${STATE}.${VERIFIER}.%2F.extra`), null);
    assert.equal(unpackPkce(`${STATE}.${VERIFIER}.%E0%A4%A`)?.next, "/");
  });
});

describe("GET /auth/start", () => {
  const start = (path: string, f: typeof fetch) =>
    startSignIn(new Request(`https://${HOST}${path}`), new URL(`https://${HOST}${path}`), cfg, f);

  it("redirects to the sign-in host with return, state and the challenge, and keeps the verifier host-only", async () => {
    const { f, calls } = fakeApi(found);
    const res = await start("/auth/start?next=/requests", f);
    assert.equal(res.status, 302);
    const to = new URL(res.headers.get("location")!);
    assert.equal(to.origin, AUTH);
    assert.equal(to.pathname, "/custom-host");
    assert.equal(to.searchParams.get("return"), HOST);
    assert.equal(to.searchParams.get("code_challenge_method"), "S256");
    const [c] = setCookies(res);
    assert.match(c!, new RegExp(`^${PKCE_COOKIE}=`));
    for (const attr of ["Path=/", "Secure", "HttpOnly", "SameSite=Lax", "Max-Age=600"])
      assert.ok(c!.includes(attr), attr);
    assert.ok(!/Domain=/i.test(c!));
    const pkce = unpackPkce(c!.split(";")[0]!.split("=")[1]!)!;
    assert.equal(pkce.state, to.searchParams.get("state"));
    assert.equal(pkce.next, "/requests");
    assert.equal(await pkceChallenge(pkce.verifier), to.searchParams.get("code_challenge"));
    assert.ok(
      !res.headers.get("location")!.includes(pkce.verifier),
      "the verifier never travels in the redirect",
    );
    assert.match(calls[0]!.url, /\/public\/sign-in\/context\?host=oversight\.nysa\.example$/);
  });
  it("a host no authority serves gets a 404 and no cookie", async () => {
    const res = await start("/auth/start", fakeApi(unknown).f);
    assert.equal(res.status, 404);
    assert.deepEqual(setCookies(res), []);
  });
  it("an unsafe next lands on /", async () => {
    const res = await start("/auth/start?next=//evil.example", fakeApi(found).f);
    assert.equal(unpackPkce(setCookies(res)[0]!.split(";")[0]!.split("=")[1]!)!.next, "/");
  });
  it("passes only a known method and a plain provider key as hints", async () => {
    const ok = new URL(
      (await start("/auth/start?method=sso&provider=okta-1", fakeApi(found).f)).headers.get(
        "location",
      )!,
    );
    assert.equal(ok.searchParams.get("method"), "sso");
    assert.equal(ok.searchParams.get("provider"), "okta-1");
    const bad = new URL(
      (await start("/auth/start?method=password&provider=a%26b%3Dc", fakeApi(found).f)).headers.get(
        "location",
      )!,
    );
    assert.equal(bad.searchParams.get("method"), null);
    assert.equal(bad.searchParams.get("provider"), null);
  });
  it("two starts never share a state or a verifier", async () => {
    const a = unpackPkce(
      setCookies(await start("/auth/start", fakeApi(found).f))[0]!
        .split(";")[0]!
        .split("=")[1]!,
    )!;
    const b = unpackPkce(
      setCookies(await start("/auth/start", fakeApi(found).f))[0]!
        .split(";")[0]!
        .split("=")[1]!,
    )!;
    assert.notEqual(a.state, b.state);
    assert.notEqual(a.verifier, b.verifier);
  });
});

describe("POST /auth/invitation (ACA-2952 u5: the token in the body, never a URL)", () => {
  const TOKEN_IN = "inv_abcdefghijklmnopqrstuvwxyz0123456789";
  const go = (
    body: Record<string, string>,
    f: typeof fetch,
    origin: string | null = `https://${HOST}`,
  ) => {
    const url = new URL(`https://${HOST}/auth/invitation`);
    const headers = new Headers({ "content-type": "application/x-www-form-urlencoded" });
    if (origin) headers.set("origin", origin);
    return startInvitation(
      new Request(url, { method: "POST", headers, body: new URLSearchParams(body).toString() }),
      url,
      cfg,
      f,
    );
  };
  it("hands the host to the sign-in host's invitation page, the token in the fragment only", async () => {
    const res = await go({ token: TOKEN_IN }, fakeApi(found).f);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    const location = res.headers.get("location")!;
    const to = new URL(location);
    assert.equal(to.origin, AUTH);
    assert.equal(to.pathname, "/authority-invitation");
    assert.equal(to.searchParams.get("return"), HOST);
    // The token is in the fragment, never the path or the query.
    assert.equal(to.searchParams.get("token"), null);
    assert.ok(!`${to.origin}${to.pathname}${to.search}`.includes(TOKEN_IN));
    assert.equal(new URLSearchParams(to.hash.slice(1)).get("token"), TOKEN_IN);
  });
  it("a token that is not a token, a host that is no authority's, or another origin's post is a 404", async () => {
    assert.equal((await go({ token: "x&y" }, fakeApi(found).f)).status, 404);
    assert.equal((await go({}, fakeApi(found).f)).status, 404);
    assert.equal((await go({ token: TOKEN_IN }, fakeApi(unknown).f)).status, 404);
    assert.equal(
      (await go({ token: TOKEN_IN }, fakeApi(found).f, "https://evil.example")).status,
      404,
    );
  });
  it("the Worker takes the hand-off as a POST only: a GET with a query token is refused", async () => {
    const env = { ...cfg, ENVIRONMENT: "staging" } as unknown as Env;
    const res = await handle(
      new Request(`https://${HOST}/auth/invitation?token=${TOKEN_IN}`),
      env,
      fakeApi(found).f,
    );
    assert.equal(res.status, 405);
  });
});

describe("an older invitation link /invitation/<token> (ACA-2952 u5)", () => {
  it("is redirected once to the fragment form, no-store and no-referrer", () => {
    const res = legacyInvitationRedirect("/invitation/fake-invitation-0001")!;
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/invitation#token=fake-invitation-0001");
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    assert.equal(legacyInvitationRedirect("/invitation"), null);
    assert.equal(legacyInvitationRedirect("/invitations/x"), null);
  });
  it("is redirected in any letter case, as the app's router matches it (ACA-2952 v2)", () => {
    for (const path of ["/Invitation/fake-invitation-0002", "/INVITATION/fake-invitation-0002/"]) {
      const res = legacyInvitationRedirect(path)!;
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get("location"), "/invitation#token=fake-invitation-0002");
      assert.equal(res.headers.get("referrer-policy"), "no-referrer");
    }
    assert.equal(referrerPolicyFor("/Invitation/abc"), "no-referrer");
    assert.equal(referrerPolicyFor("/INVITATION"), "no-referrer");
  });
  it("the invitation pages send no referrer", () => {
    assert.equal(referrerPolicyFor("/invitation"), "no-referrer");
    assert.equal(referrerPolicyFor("/invitation/abc"), "no-referrer");
    assert.equal(referrerPolicyFor("/requests"), SECURITY_HEADERS["Referrer-Policy"]);
  });
});

describe("GET /auth/callback", () => {
  const pkceCookie = packPkce({ state: STATE, verifier: VERIFIER, next: "/requests" });
  const callback = (query: string, cookies: [string, string][], f: typeof fetch, host = HOST) => {
    const url = new URL(`https://${host}/auth/callback?${query}`);
    return finishSignIn(
      new Request(url, { headers: { cookie: cookieHeader(...cookies) } }),
      url,
      cfg,
      f,
      Date.parse("2026-11-16T12:00:00Z"),
    );
  };
  const good = () => Response.json({ token: TOKEN, expiresAt: "2026-11-16T20:00:00.000Z" });

  it("exchanges the code, sets the host-only session cookie and goes to the page", async () => {
    const { f, calls } = fakeApi(good);
    const res = await callback(`code=C0DE&state=${STATE}`, [[PKCE_COOKIE, pkceCookie]], f);
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/requests");
    const cookies = setCookies(res);
    const session = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
    assert.ok(session.startsWith(`${SESSION_COOKIE}=${TOKEN};`));
    for (const attr of ["Path=/", "Secure", "HttpOnly", "SameSite=Lax", "Max-Age=28800"])
      assert.ok(session.includes(attr), attr);
    assert.ok(!/Domain=/i.test(session));
    assert.ok(
      cookies.some((c) => c.startsWith(`${PKCE_COOKIE}=;`) && c.includes("Max-Age=0")),
      "the pkce cookie is cleared",
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, `${API}/identity/realm-host/exchange`);
    assert.deepEqual(JSON.parse(String(calls[0]!.init!.body)), {
      host: HOST,
      code: "C0DE",
      codeVerifier: VERIFIER,
    });
  });
  it("a state that is not the cookie's is refused and nothing is sent to the API", async () => {
    const { f, calls } = fakeApi(good);
    const res = await callback("code=C0DE&state=tampered", [[PKCE_COOKIE, pkceCookie]], f);
    assert.equal(res.headers.get("location"), "/signed-out?why=state");
    assert.equal(calls.length, 0);
    assert.ok(!setCookies(res).some((c) => c.startsWith(SESSION_COOKIE)));
  });
  it("no cookie (another browser, ten minutes gone), no code or no state are refused", async () => {
    const { f, calls } = fakeApi(good);
    assert.equal(
      (await callback(`code=C0DE&state=${STATE}`, [], f)).headers.get("location"),
      "/signed-out?why=state",
    );
    assert.equal(
      (await callback(`state=${STATE}`, [[PKCE_COOKIE, pkceCookie]], f)).headers.get("location"),
      "/signed-out?why=state",
    );
    assert.equal(
      (await callback("code=C0DE", [[PKCE_COOKIE, pkceCookie]], f)).headers.get("location"),
      "/signed-out?why=state",
    );
    assert.equal(calls.length, 0);
  });
  it("a bad host is refused", async () => {
    const res = await callback(
      `code=C0DE&state=${STATE}`,
      [[PKCE_COOKIE, pkceCookie]],
      fakeApi(good).f,
      "127.0.0.1",
    );
    assert.equal(res.headers.get("location"), "/signed-out?why=state");
  });
  it("an expired, used or wrong code (the API's one 403) ends on the link page, with no session", async () => {
    const res = await callback(
      `code=OLD&state=${STATE}`,
      [[PKCE_COOKIE, pkceCookie]],
      fakeApi(() =>
        Response.json(
          { code: "permission_denied", message: "sign-in link expired; sign in again" },
          { status: 403 },
        ),
      ).f,
    );
    assert.equal(res.headers.get("location"), "/signed-out?why=link");
    assert.ok(!setCookies(res).some((c) => c.startsWith(SESSION_COOKIE)));
    assert.ok(
      setCookies(res).some((c) => c.startsWith(`${PKCE_COOKIE}=;`)),
      "the verifier is spent either way",
    );
  });
  it("the same callback twice: the second has no cookie left, so it never reaches the API", async () => {
    const first = await callback(
      `code=C0DE&state=${STATE}`,
      [[PKCE_COOKIE, pkceCookie]],
      fakeApi(good).f,
    );
    assert.equal(first.status, 302);
    const { f, calls } = fakeApi(good);
    const second = await callback(`code=C0DE&state=${STATE}`, [], f);
    assert.equal(second.headers.get("location"), "/signed-out?why=state");
    assert.equal(calls.length, 0);
  });
  it("a token that is not plain base64url, or an API that is down, is a refusal", async () => {
    const odd = await callback(
      `code=C0DE&state=${STATE}`,
      [[PKCE_COOKIE, pkceCookie]],
      fakeApi(() => Response.json({ token: "x; Domain=evil", expiresAt: "2026-11-16T20:00:00Z" }))
        .f,
    );
    assert.equal(odd.headers.get("location"), "/signed-out?why=link");
    const down = await callback(`code=C0DE&state=${STATE}`, [[PKCE_COOKIE, pkceCookie]], (() =>
      Promise.reject(new Error("x"))) as unknown as typeof fetch);
    assert.equal(down.headers.get("location"), "/signed-out?why=link");
  });
  it("the cookie ends with the token: Max-Age from expiresAt, never past 30 days, 1 hour when unknown", () => {
    const now = Date.parse("2026-11-16T12:00:00Z");
    assert.ok(sessionCookie(TOKEN, "2026-11-16T12:01:00Z", now)!.includes("Max-Age=60"));
    assert.ok(sessionCookie(TOKEN, "2027-11-16T12:00:00Z", now)!.includes("Max-Age=2592000"));
    assert.ok(sessionCookie(TOKEN, undefined, now)!.includes("Max-Age=3600"));
    assert.equal(sessionCookie("short", undefined, now), null);
  });
});

describe("/api proxy", () => {
  const SESSION = [SESSION_COOKIE, TOKEN] as [string, string];
  const env: Env = {
    ASSETS: {
      fetch: async () =>
        new Response("<html></html>", { headers: { "content-type": "text/html" } }),
    },
    API_ORIGIN: API,
    AUTH_ORIGIN: AUTH,
  };
  const call = (
    path: string,
    init: RequestInit & { cookies?: [string, string][] } = {},
    f?: typeof fetch,
  ) => {
    const { cookies, headers, ...rest } = init;
    const h = new Headers(headers);
    if (cookies?.length) h.set("cookie", cookieHeader(...cookies));
    return handle(new Request(`https://${HOST}${path}`, { ...rest, headers: h }), env, f);
  };

  it("forwards a read with the session as the bearer, and strips every header that is not ours", async () => {
    const { f, calls } = fakeApi(() => Response.json({ ok: true }));
    const res = await call(
      "/api/oversight/session?x=1",
      {
        cookies: [SESSION],
        headers: {
          origin: `https://${HOST}`,
          referer: `https://${HOST}/x`,
          authorization: "Bearer attacker",
          "x-forwarded-for": "6.6.6.6",
          "x-real-ip": "6.6.6.6",
          "x-academorix-edge-proof": "forged",
          "accept-language": "ar",
        },
      },
      f,
    );
    assert.equal(res.status, 200);
    assert.equal(calls[0]!.url, `${API}/oversight/session?x=1`);
    const h = new Headers(calls[0]!.init!.headers);
    assert.equal(h.get("authorization"), `Bearer ${TOKEN}`);
    for (const gone of [
      "cookie",
      "origin",
      "referer",
      "x-forwarded-for",
      "x-real-ip",
      "x-academorix-edge-proof",
    ])
      assert.equal(h.get(gone), null, gone);
    assert.equal(h.get("accept-language"), "ar");
  });
  it("sends no Authorization without a session cookie (a public call)", async () => {
    const { f, calls } = fakeApi(found);
    await call("/api/public/sign-in/context?host=x.example", {}, f);
    assert.equal(new Headers(calls[0]!.init!.headers).get("authorization"), null);
  });
  it("the visitor's address goes up only with the edge proof", () => {
    const req = new Request(`https://${HOST}/api/x`, {
      headers: { "cf-connecting-ip": "203.0.113.9" },
    });
    const without = upstreamHeaders(req, null);
    assert.equal(without.get("x-real-ip"), "203.0.113.9");
    assert.equal(without.get("x-forwarded-for"), null);
    const proved = upstreamHeaders(req, null, "secret");
    assert.equal(proved.get("x-forwarded-for"), "203.0.113.9");
    assert.equal(proved.get("x-academorix-edge-proof"), "secret");
  });
  it("answers `not available` for every path an authority host does not use", async () => {
    const { f, calls } = fakeApi(() => Response.json({}));
    for (const path of [
      "/api/dev/sign-in",
      "/api/people/athletes",
      "/api/identity/realm-host/exchange",
      "/api/identity/me",
      "/api/auth/sign-in/email",
      "/api/auth/get-session",
      "/api/oversight/../dev/sign-in",
      "/api/oversight/%2e%2e/dev/sign-in",
      "/api/oversight//x",
      "/api",
      "/api/",
    ]) {
      const res = await call(path, { cookies: [SESSION] }, f);
      assert.equal(res.status, 404, path);
      assert.equal(((await res.json()) as { code: string }).code, "not_found");
    }
    assert.equal(calls.length, 0);
    assert.equal(notAvailable().status, 404);
  });
  it("lists the paths it forwards", () => {
    for (const p of [
      "/oversight/session",
      "/authority/members",
      "/identity/authority/me",
      "/identity/me/step-up",
      "/auth/sign-out",
      "/public/authority/invitations/lookup",
      "/public/sign-in/context",
    ])
      assert.equal(apiPathOf(`/api${p}`), p);
  });
  it("refuses a write from another origin, a cross-site fetch and a write with no CSRF header", async () => {
    const { f, calls } = fakeApi(() => Response.json({}));
    const write = (headers: Record<string, string>) =>
      call("/api/oversight/cases", { method: "POST", body: "{}", cookies: [SESSION], headers }, f);
    assert.equal(
      (await write({ origin: "https://evil.example", "x-oversight-request": "1" })).status,
      403,
    );
    assert.equal(
      (await write({ "sec-fetch-site": "cross-site", "x-oversight-request": "1" })).status,
      403,
    );
    assert.equal((await write({ origin: `https://${HOST}` })).status, 403);
    assert.equal(
      (
        await call(
          "/api/oversight/session",
          { cookies: [SESSION], headers: { upgrade: "websocket", origin: "https://evil.example" } },
          f,
        )
      ).status,
      403,
    );
    assert.equal(calls.length, 0);
    const ok = await write({
      origin: `https://${HOST}`,
      "sec-fetch-site": "same-origin",
      "x-oversight-request": "1",
    });
    assert.equal(ok.status, 200);
    assert.equal(new Headers(calls[0]!.init!.headers).get("x-oversight-request"), "1");
    assert.equal(calls[0]!.init!.method, "POST");
  });
  it("never lets a Set-Cookie of the API reach the browser", async () => {
    const { f } = fakeApi(
      () =>
        new Response("{}", {
          headers: { "set-cookie": "better-auth.session_token=x; Domain=.example.test" },
        }),
    );
    const res = await call("/api/oversight/session", { cookies: [SESSION] }, f);
    assert.deepEqual(setCookies(res), []);
  });
  it("a successful sign-out clears the session cookie; a 401 does not (the page asks again to learn why)", async () => {
    const dead = await call(
      "/api/oversight/session",
      { cookies: [SESSION] },
      fakeApi(() => new Response("{}", { status: 401 })).f,
    );
    assert.equal(dead.status, 401);
    assert.deepEqual(setCookies(dead), []);
    const out = await call(
      "/api/auth/sign-out",
      { method: "POST", body: "{}", cookies: [SESSION], headers: { "x-oversight-request": "1" } },
      fakeApi(() => Response.json({ success: true })).f,
    );
    assert.ok(
      setCookies(out).some((c) => c.startsWith(`${SESSION_COOKIE}=;`) && c.includes("Max-Age=0")),
    );
    const failed = await call(
      "/api/auth/sign-out",
      { method: "POST", body: "{}", cookies: [SESSION], headers: { "x-oversight-request": "1" } },
      fakeApi(() => new Response("{}", { status: 500 })).f,
    );
    assert.deepEqual(setCookies(failed), []);
  });
});

describe("the devices of the person (the page never holds a token)", () => {
  const SESSION = [SESSION_COOKIE, "CURRENTtokenCURRENTtokenCURRENT12"] as [string, string];
  const row = (
    id: string,
    token: string,
    realm: string | null,
    extra: Record<string, unknown> = {},
  ) => ({
    id,
    token,
    createdAt: "2026-11-16T10:00:00.000Z",
    updatedAt: "2026-11-16T10:30:00.000Z",
    expiresAt: "2026-11-16T22:00:00.000Z",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36",
    signInMethod: "passkey",
    realmKind: realm ? "authority" : null,
    realmId: realm,
    lastActiveAt: null,
    ...extra,
  });
  const rows = [
    row("s-parent", "PARENTtokenPARENTtokenPARENTtoken1", null),
    row("s-current", "CURRENTtokenCURRENTtokenCURRENT12", "aut_1", {
      lastActiveAt: "2026-11-16T11:00:00.000Z",
    }),
    row("s-other", "OTHERtokenOTHERtokenOTHERtoken12345", "aut_1", {
      signInMethod: "sso",
      userAgent: "academorix-custom-host",
    }),
    row("s-elsewhere", "ELSEtokenELSEtokenELSEtoken123456", "aut_2"),
  ];
  const env: Env = {
    ASSETS: { fetch: async () => new Response("") },
    API_ORIGIN: API,
    AUTH_ORIGIN: AUTH,
  };
  const api = () => {
    const revoked: string[] = [];
    const out = fakeApi((url, init) => {
      if (url.endsWith("/auth/list-sessions")) return Response.json(rows);
      if (url.endsWith("/auth/revoke-session")) {
        revoked.push(JSON.parse(String(init!.body)).token);
        return Response.json({ status: true });
      }
      if (url.endsWith("/auth/sign-out")) return Response.json({ success: true });
      return new Response("", { status: 500 });
    });
    return { ...out, revoked };
  };
  const call = (path: string, body?: unknown, f?: typeof fetch) =>
    handle(
      new Request(`https://${HOST}${path}`, {
        method: body === undefined ? "GET" : "POST",
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { cookie: cookieHeader(SESSION), "x-oversight-request": "1" },
      }),
      env,
      f,
    );

  it("lists this authority's sessions only, the current one first, with no token and no other realm", async () => {
    const { f } = api();
    const res = await call("/api/auth/list-sessions", undefined, f);
    const text = await res.text();
    const list = JSON.parse(text) as {
      id: string;
      current: boolean;
      method: string;
      device: { browser: string; os: string };
    }[];
    assert.deepEqual(
      list.map((s) => s.id),
      ["s-current", "s-other"],
    );
    assert.equal(list[0]!.current, true);
    assert.equal(list[1]!.current, false);
    assert.equal(list[1]!.method, "sso");
    assert.deepEqual(list[0]!.device, { kind: "desktop", browser: "Chrome", os: "macOS" });
    assert.deepEqual(list[1]!.device, { kind: "desktop", browser: "Unknown", os: "Unknown" });
    assert.ok(!/token|PARENT|OTHERtoken|CURRENTtoken/.test(text), "no bearer in the answer");
  });
  it("names the current device from this request's own user agent (the host sessions record none)", async () => {
    const { f } = api();
    const res = await handle(
      new Request(`https://${HOST}/api/auth/list-sessions`, {
        headers: {
          cookie: cookieHeader(SESSION),
          "user-agent":
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile/15E148 Safari/604.1",
        },
      }),
      env,
      f,
    );
    const list = (await res.json()) as { current: boolean; device: unknown }[];
    assert.deepEqual(list[0]!.device, { kind: "phone", browser: "Safari", os: "iOS" });
    assert.deepEqual(list[1]!.device, { kind: "desktop", browser: "Unknown", os: "Unknown" });
  });
  it("ends one session by its id, resolving the token on the server", async () => {
    const { f, revoked } = api();
    const res = await call("/api/auth/revoke-session", { token: "s-other" }, f);
    assert.deepEqual(await res.json(), { sessionId: "s-other", current: false });
    assert.deepEqual(revoked, ["OTHERtokenOTHERtokenOTHERtoken12345"]);
  });
  it("an unknown id, another realm's and the sign-in host's session all answer the same 404, and nothing is revoked", async () => {
    const { f, revoked } = api();
    for (const id of ["nope", "s-elsewhere", "s-parent", "OTHERtokenOTHERtokenOTHERtoken12345"])
      assert.equal((await call("/api/auth/revoke-session", { token: id }, f)).status, 404, id);
    assert.deepEqual(revoked, []);
  });
  it("ending the current one is a sign-out and clears the cookie", async () => {
    const { f } = api();
    const res = await call("/api/auth/revoke-session", { token: "s-current" }, f);
    assert.deepEqual(await res.json(), { sessionId: "s-current", current: true });
    assert.ok(setCookies(res).some((c) => c.startsWith(`${SESSION_COOKIE}=;`)));
  });
  it("revoke-other-sessions ends this authority's others, never the sign-in host's session", async () => {
    const { f, revoked } = api();
    const res = await call("/api/auth/revoke-other-sessions", {}, f);
    assert.deepEqual(await res.json(), { revoked: 1 });
    assert.deepEqual(revoked, ["OTHERtokenOTHERtokenOTHERtoken12345"]);
  });
  it("the API's own 401 is passed on, with its reason, and the cookie stays", async () => {
    const ended = {
      code: "unauthenticated",
      message: "the session ended; sign in again",
      details: { fields: [{ field: "code", message: "identity_session_ended" }] },
    };
    const res = await call(
      "/api/auth/list-sessions",
      undefined,
      fakeApi(() => Response.json(ended, { status: 401 })).f,
    );
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), ended);
    assert.deepEqual(setCookies(res), []);
  });
  it("a session of the sign-in host (no realm) is not a session of this host", async () => {
    const parentOnly = [row("s-parent", "CURRENTtokenCURRENTtokenCURRENT12", null)];
    const res = await call(
      "/api/auth/list-sessions",
      undefined,
      fakeApi(() => Response.json(parentOnly)).f,
    );
    assert.equal(res.status, 401);
  });
  it("without a cookie it is 401 and asks nothing of the API", async () => {
    const { f, calls } = api();
    const res = await handle(new Request(`https://${HOST}/api/auth/list-sessions`), env, f);
    assert.equal(res.status, 401);
    assert.equal(calls.length, 0);
  });
  it("reads the browser from a user agent", () => {
    assert.deepEqual(
      deviceOf(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile/15E148 Safari/604.1",
      ),
      { kind: "phone", browser: "Safari", os: "iOS" },
    );
    assert.deepEqual(deviceOf("Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537 Edg/130"), {
      kind: "desktop",
      browser: "Edge",
      os: "Windows",
    });
    assert.equal(
      deviceOf("Mozilla/5.0 (Linux; Android 14; Tab) Chrome/130 Safari/537").kind,
      "tablet",
    );
    assert.deepEqual(deviceOf(null), { kind: "desktop", browser: "Unknown", os: "Unknown" });
  });
});

describe("the Worker", () => {
  const env: Env = {
    ASSETS: {
      fetch: async (req) => {
        const p = new URL(req.url).pathname;
        if (p === "/assets/app-1.js")
          return new Response("x", { headers: { "content-type": "text/javascript" } });
        return new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
      },
    },
    API_ORIGIN: API,
    AUTH_ORIGIN: AUTH,
  };
  const get = (path: string, e: Env = env, host = HOST) =>
    worker.fetch(new Request(`https://${host}${path}`), e);

  it("serves the SPA for any page address, with the security headers", async () => {
    const res = await get("/requests/123");
    assert.equal(res.status, 200);
    // A page address answers the HTML: never stored, so a deploy shows at once.
    assert.equal(res.headers.get("cache-control"), "no-store");
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(res.headers.get(k), v, k);
  });
  it("hashed assets are immutable; a missing one is a 404, never index.html", async () => {
    assert.equal(
      (await get("/assets/app-1.js")).headers.get("cache-control"),
      "public, max-age=31536000, immutable",
    );
    assert.equal((await get("/assets/gone-2.js")).status, 404);
    assert.deepEqual(assetCachePolicy("/x", "text/html"), {
      cacheControl: "no-store",
      notFound: false,
    });
    // A file that is neither hashed nor HTML is revalidated at each use.
    assert.deepEqual(assetCachePolicy("/boot.js", "text/javascript"), {
      cacheControl: "public, max-age=0, must-revalidate",
      notFound: false,
    });
  });
  it("the CSP names this origin and the tile host only, and no framing", () => {
    assert.match(
      CSP,
      /connect-src 'self' https:\/\/basemaps\.cartocdn\.com https:\/\/tiles\.basemaps\.cartocdn\.com;/,
    );
    assert.match(CSP, /frame-ancestors 'none'/);
    assert.match(CSP, /script-src 'self';/);
    assert.ok(!/unsafe-eval|\*|api\./.test(CSP));
    assert.match(SECURITY_HEADERS["Strict-Transport-Security"]!, /max-age=31536000/);
    assert.equal(SECURITY_HEADERS["Referrer-Policy"], "strict-origin-when-cross-origin");
  });
  it("lets the page read the phone's position (the presence lock) and nothing else may", () => {
    const policy = SECURITY_HEADERS["Permissions-Policy"]!;
    // `geolocation=()` would switch the position off for the page too: every start would read "no signal".
    assert.match(policy, /geolocation=\(self\)/);
    for (const off of ["camera=()", "microphone=()", "payment=()"])
      assert.ok(policy.includes(off), off);
    // The static `_headers` file (the host's other path to the same policy) says the same.
    const file = readFileSync(new URL("../../../public/_headers", import.meta.url), "utf8");
    assert.ok(
      file.includes(`Permissions-Policy: ${policy}`),
      "public/_headers differs from the Worker",
    );
  });
  it("a request for a name that is not a host name is refused", async () => {
    assert.equal((await handle(new Request("https://127.0.0.1/"), env)).status, 400);
  });
  it("answers 503 on the routes that need the API when the bindings are missing", async () => {
    const bare: Env = { ASSETS: env.ASSETS };
    assert.equal((await get("/auth/start", bare)).status, 503);
    assert.equal((await get("/api/oversight/session", bare)).status, 503);
    assert.equal((await get("/", bare)).status, 200);
  });
  it("the sign-in routes are GET only and /auth has no other route", async () => {
    assert.equal(
      (await worker.fetch(new Request(`https://${HOST}/auth/callback`, { method: "POST" }), env))
        .status,
      405,
    );
    assert.equal((await get("/auth/anything")).status, 404);
    assert.equal(
      (await worker.fetch(new Request(`https://${HOST}/requests`, { method: "POST" }), env)).status,
      405,
    );
  });
});

describe("the web app manifest of a host", () => {
  const DEFAULT = {
    name: "Academorix Oversight",
    short_name: "Oversight",
    theme_color: "#090b08",
    background_color: "#090b08",
    start_url: "/",
    icons: [{ src: "/icons/192.png", sizes: "192x192", type: "image/png" }],
  };
  const assets: Env["ASSETS"] = {
    fetch: async () =>
      new Response(JSON.stringify(DEFAULT), {
        headers: { "content-type": "application/manifest+json" },
      }),
  };
  const context = (accent: string | null) =>
    Response.json({
      outcome: "found",
      realm: { kind: "authority", name: "National Youth Sports Authority", shortName: "NYSA" },
      brand: { accent },
    });
  const ask = async (api: ReturnType<typeof fakeApi>, init?: RequestInit, host = HOST) => {
    clearHostIdentityCache();
    const env: Env = { ASSETS: assets, API_ORIGIN: API };
    return handle(new Request(`https://${host}/manifest.webmanifest`, init), env, api.f);
  };

  it("an authority host's manifest has its name, short name and published accent, and the default's icons", async () => {
    const res = await ask(fakeApi(() => context("#1f6feb")));
    const body = (await res.json()) as typeof DEFAULT;
    assert.equal(body.name, "National Youth Sports Authority");
    assert.equal(body.short_name, "NYSA");
    assert.equal(body.theme_color, "#1f6feb");
    assert.equal(body.background_color, DEFAULT.background_color);
    assert.deepEqual(body.icons, DEFAULT.icons);
    assert.match(res.headers.get("content-type") ?? "", /manifest\+json/);
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
    assert.ok(res.headers.get("X-Content-Type-Options"), "the security headers still apply");
  });
  it("a brand that is not published keeps the default accent", async () => {
    const body = (await (await ask(fakeApi(() => context(null)))).json()) as typeof DEFAULT;
    assert.equal(body.name, "National Youth Sports Authority");
    assert.equal(body.theme_color, DEFAULT.theme_color);
  });
  it("an accent that is not #rrggbb never reaches the manifest", async () => {
    const body = (await (await ask(fakeApi(() => context("red; x")))).json()) as typeof DEFAULT;
    assert.equal(body.theme_color, DEFAULT.theme_color);
  });
  it("an unknown host, a refused lookup and a failed call all get the default manifest", async () => {
    for (const handler of [
      () => unknown(),
      () => new Response("no", { status: 500 }),
      () => {
        throw new Error("down");
      },
    ]) {
      const body = (await (await ask(fakeApi(handler))).json()) as typeof DEFAULT;
      assert.deepEqual(body, DEFAULT);
    }
  });
  it("without an API origin the default is served untouched", async () => {
    clearHostIdentityCache();
    const res = await handle(
      new Request(`https://${HOST}/manifest.webmanifest`),
      { ASSETS: assets },
      fakeApi(() => context("#1f6feb")).f,
    );
    assert.deepEqual(await res.json(), DEFAULT);
  });
  it("a HEAD request answers the headers and no body", async () => {
    const res = await ask(
      fakeApi(() => context("#1f6feb")),
      { method: "HEAD" },
    );
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "");
  });
  it("what the API sends is cleaned: control characters go, the length is capped", async () => {
    const long = "A".repeat(200);
    const api = fakeApi(() =>
      Response.json({
        outcome: "found",
        realm: { kind: "authority", name: `  N\u0007YSA\n${long}`, shortName: long },
        brand: { accent: "#ABCDEF" },
      }),
    );
    const body = (await (await ask(api)).json()) as typeof DEFAULT;
    assert.ok(body.name.length <= 60);
    assert.ok(![...body.name].some((ch) => ch.charCodeAt(0) < 32), "a control character is left");
    assert.ok(body.short_name.length <= 16);
    assert.equal(body.theme_color, "#abcdef");
  });
});

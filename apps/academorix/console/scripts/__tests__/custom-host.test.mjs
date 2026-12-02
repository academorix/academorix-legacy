#!/usr/bin/env node
/* Row 20.27, ADR 0014 §4: the console Worker's sign-in and API proxy on academy custom domains. */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  customHostRoute,
  isCustomHost,
  pkceChallenge,
  PKCE_COOKIE,
  safePath,
  SESSION_COOKIE,
} from "../../src/worker/custom-host.ts";

const API = "https://api.test";
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const route = (u, init, proof) =>
  customHostRoute(new Request(u, init), new URL(u), API, undefined, proof);
const setCookies = (res) => res.headers.getSetCookie();

test("only a host that isn't ours or local is a custom host", () => {
  assert.equal(isCustomHost("portal.example.com"), true);
  assert.equal(isCustomHost("Portal.EliteFC.ae."), true);
  for (const h of [
    "console.academorix.com",
    "kouta.academorix.com",
    "academorix.com",
    "falcons.academorix.site",
    "console.academorix.online",
    "x.workers.dev",
    "localhost",
    "127.0.0.1",
  ])
    assert.equal(isCustomHost(h), false, h);
});

test("other hosts are left to the SPA", async () => {
  assert.equal(await route("https://console.academorix.com/api/identity/me"), null);
  assert.equal(await route("https://portal.example.com/teams"), null);
});

test("PKCE S256 matches RFC 7636's example", async () => {
  assert.equal(
    await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("a landing path stays on this host", () => {
  assert.equal(safePath("/teams?x=1"), "/teams?x=1");
  for (const bad of [null, "", "//evil.test", "/\\evil.test", "https://evil.test", "/auth/start"])
    assert.equal(safePath(bad), "/");
});

test("sign-in on the custom host starts the PKCE round trip on the sign-in host", async () => {
  const hop = await route("https://portal.example.com/sign-in?next=%2Fteams");
  assert.equal(hop.status, 302);
  assert.equal(hop.headers.get("location"), "/auth/start?next=%2Fteams");

  const start = await route("https://portal.example.com/auth/start?next=%2Fteams");
  const to = new URL(start.headers.get("location"));
  assert.equal(to.origin, "https://auth.academorix.com");
  assert.equal(to.pathname, "/custom-host");
  assert.equal(to.searchParams.get("return"), "portal.example.com");
  const [pkce] = setCookies(start);
  assert.match(pkce, new RegExp(`^${PKCE_COOKIE}=`));
  assert.match(pkce, /Secure; HttpOnly; SameSite=Lax; Max-Age=600/);
  const [state, verifier] = pkce
    .split(";")[0]
    .slice(PKCE_COOKIE.length + 1)
    .split(".");
  assert.equal(to.searchParams.get("state"), state);
  assert.equal(to.searchParams.get("code_challenge"), await pkceChallenge(verifier));
  // The sign-in host's `safeNext` accepts exactly this shape (lib/console-session.tsx).
  assert.match(
    `${to.pathname}${to.search}`,
    /^\/custom-host\?return=[a-z0-9.-]+&state=[\w-]{16,128}&code_challenge=[\w.~-]{43,128}$/,
  );
});

test("sign-up and password screens go to the sign-in host", async () => {
  const res = await route("https://portal.example.com/forgot-password");
  assert.equal(res.headers.get("location"), "https://auth.academorix.com/forgot-password");
});

async function started() {
  const start = await route("https://portal.example.com/auth/start?next=%2Fteams");
  const cookie = setCookies(start)[0].split(";")[0];
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  return { cookie, state, verifier: cookie.split("=")[1].split(".")[1] };
}

test("the callback exchanges the code once and sets the host-only session", async () => {
  const { cookie, state, verifier } = await started();
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Response.json({ token: "tok_1", expiresAt: new Date(Date.now() + 3600_000) });
  };
  const res = await route(`https://portal.example.com/auth/callback?code=c1&state=${state}`, {
    headers: { cookie },
  });
  assert.equal(res.status, 302);
  // The return page says who is signed in here, then opens the path (board AuthRealmStates C).
  assert.equal(res.headers.get("location"), "/auth/return?next=%2Fteams");
  assert.deepEqual(calls, [
    {
      url: `${API}/identity/custom-host/exchange`,
      body: { host: "portal.example.com", code: "c1", codeVerifier: verifier },
    },
  ]);
  const cookies = setCookies(res);
  assert.ok(cookies.some((c) => c.startsWith(`${PKCE_COOKIE}=;`) && c.includes("Max-Age=0")));
  const session = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=tok_1;`));
  assert.match(session, /HttpOnly/);
});

test("a callback with the wrong state, or a refused code, never sets a session", async () => {
  const { cookie } = await started();
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response(null, { status: 403 });
  };
  const wrong = await route("https://portal.example.com/auth/callback?code=c1&state=other", {
    headers: { cookie },
  });
  assert.equal(wrong.headers.get("location"), "/session-expired");
  assert.equal(called, false);

  const { cookie: c2, state } = await started();
  const refused = await route(`https://portal.example.com/auth/callback?code=c1&state=${state}`, {
    headers: { cookie: c2 },
  });
  assert.equal(refused.headers.get("location"), "/session-expired");
  assert.ok(!setCookies(refused).some((c) => c.startsWith(`${SESSION_COOKIE}=`)));
});

test("the API proxy sends the session as a bearer and no cookie either way", async () => {
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url, headers: new Headers(init.headers), method: init.method };
    const headers = { "set-cookie": "x=1", "content-type": "application/json" };
    return new Response("{}", { headers });
  };
  const res = await route("https://portal.example.com/api/identity/me?x=1", {
    headers: {
      cookie: `${SESSION_COOKIE}=tok_1; other=2`,
      "cf-connecting-ip": "203.0.113.9",
    },
  });
  assert.equal(seen.url, `${API}/identity/me?x=1`);
  assert.equal(seen.headers.get("authorization"), "Bearer tok_1");
  assert.equal(seen.headers.get("cookie"), null);
  // No proof binding: the visitor's address is not forwarded, so the API limits by the Worker's own.
  assert.equal(seen.headers.get("x-forwarded-for"), null);
  assert.equal(res.headers.get("set-cookie"), null);
});

test("the API proxy forwards the visitor address only with the Worker's proof, never the visitor's own", async () => {
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = new Headers(init.headers);
    return new Response("{}");
  };
  const proof = "sentinel-edge-proof-0a1b2c3d-never-printed";
  await route(
    "https://portal.example.com/api/identity/me",
    { headers: { "cf-connecting-ip": "203.0.113.9" } },
    proof,
  );
  assert.equal(seen.get("x-forwarded-for"), "203.0.113.9");
  assert.equal(seen.get("x-academorix-edge-proof"), proof);
  // A visitor-sent pair is dropped when we have no proof of our own to add.
  await route("https://portal.example.com/api/identity/me", {
    headers: { "x-forwarded-for": "1.2.3.4", "x-academorix-edge-proof": "guess" },
  });
  assert.equal(seen.get("x-forwarded-for"), null);
  assert.equal(seen.get("x-academorix-edge-proof"), null);
});

test("the API proxy sets x-real-ip from cf-connecting-ip and drops a visitor-sent one", async () => {
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = new Headers(init.headers);
    return new Response("{}");
  };
  await route("https://portal.example.com/api/identity/me", {
    headers: { "cf-connecting-ip": "203.0.113.9", "x-real-ip": "1.2.3.4" },
  });
  assert.equal(seen.get("x-real-ip"), "203.0.113.9");
  await route("https://portal.example.com/api/identity/me", {
    headers: { "x-real-ip": "1.2.3.4" },
  });
  assert.equal(seen.get("x-real-ip"), null);
});

test("the API proxy names this host in x-academorix-custom-host, never a visitor-sent one", async () => {
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = new Headers(init.headers);
    return new Response("{}");
  };
  await route("https://Portal.Example.com/api/facilities/map/imagery/style", {
    headers: { "x-academorix-custom-host": "other-academy.example.com" },
  });
  assert.equal(seen.get("x-academorix-custom-host"), "portal.example.com");
});

test("the API proxy refuses a write from another origin", async () => {
  globalThis.fetch = async () => assert.fail("must not reach the API");
  const res = await route("https://portal.example.com/api/identity/switch-tenant", {
    method: "POST",
    body: "{}",
    headers: { origin: "https://evil.example.com", cookie: `${SESSION_COOKIE}=tok_1` },
  });
  assert.equal(res.status, 403);
  const ws = await route("https://portal.example.com/api/presence/stream", {
    headers: {
      upgrade: "websocket",
      origin: "https://evil.example.com",
      cookie: `${SESSION_COOKIE}=tok_1`,
    },
  });
  assert.equal(ws.status, 403);
});

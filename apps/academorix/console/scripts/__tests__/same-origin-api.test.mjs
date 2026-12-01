#!/usr/bin/env node
/* Dev and pull-request previews on workers.dev (apps/academorix/docs/src/internal/runbooks/review-loop.md): the console Worker
 * serves the API under its own origin so the session cookie is first-party and host-only. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  hostOnlyCookie,
  localLocation,
  sameOriginApi,
  sameOriginApiOn,
} from "../../src/worker/same-origin-api.ts";

const API = "https://staging-academorix-xt52.encr.app";
const SELF = "https://academorix-console-dev.academorix.workers.dev";

/** A fetch stand-in that records the request and answers `res`. */
function upstream(res) {
  const seen = [];
  const f = async (url, init) => {
    seen.push({ url: String(url), init });
    return res;
  };
  return { f, seen };
}

const call = (path, init, f, proof) =>
  sameOriginApi(new Request(`${SELF}${path}`, init), new URL(`${SELF}${path}`), API, proof, f);

test("only the same-origin mode turns it on", () => {
  assert.equal(sameOriginApiOn("same-origin"), true);
  for (const v of [undefined, "", "1", "on"]) assert.equal(sameOriginApiOn(v), false);
});

test("other paths are left to the SPA", async () => {
  const { f, seen } = upstream(new Response("x"));
  assert.equal(await call("/teams", undefined, f), null);
  assert.equal(await call("/apis", undefined, f), null);
  assert.equal(seen.length, 0);
});

test("forwards /api/* to the API with the prefix removed, cookies and Origin as sent", async () => {
  const { f, seen } = upstream(new Response("{}", { status: 200 }));
  const res = await call(
    "/api/auth/sign-in/email?x=1",
    {
      method: "POST",
      headers: {
        origin: SELF,
        cookie: "__Secure-better-auth.session_token=abc",
        "x-forwarded-for": "1.2.3.4",
        referer: `${SELF}/sign-in`,
      },
      body: "{}",
    },
    f,
  );
  assert.equal(res.status, 200);
  assert.equal(seen[0].url, `${API}/auth/sign-in/email?x=1`);
  const h = new Headers(seen[0].init.headers);
  assert.equal(h.get("cookie"), "__Secure-better-auth.session_token=abc");
  assert.equal(h.get("origin"), SELF);
  assert.equal(h.get("x-forwarded-for"), null);
  assert.equal(h.get("referer"), null);
  assert.equal(seen[0].init.redirect, "manual");
});

test("the visitor's address goes up only with the Worker's proof", async () => {
  const init = {
    headers: { "cf-connecting-ip": "5.6.7.8", "x-academorix-edge-proof": "forged" },
  };
  const a = upstream(new Response("{}"));
  await call("/api/x", init, a.f);
  let h = new Headers(a.seen[0].init.headers);
  assert.equal(h.get("x-forwarded-for"), null);
  assert.equal(h.get("x-academorix-edge-proof"), null);
  const b = upstream(new Response("{}"));
  await call("/api/x", init, b.f, "proof");
  h = new Headers(b.seen[0].init.headers);
  assert.equal(h.get("x-forwarded-for"), "5.6.7.8");
  assert.equal(h.get("x-academorix-edge-proof"), "proof");
});

test("a write from another origin is refused before it reaches the API", async () => {
  const { f, seen } = upstream(new Response("{}"));
  const res = await call(
    "/api/identity/switch-tenant",
    { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" },
    f,
  );
  assert.equal(res.status, 403);
  assert.equal(seen.length, 0);
});

test("the API's cookies come back host-only; its own Location becomes /api", async () => {
  const headers = new Headers({ location: `${API}/auth/callback?x=1` });
  headers.append("set-cookie", "a=1; Path=/; Domain=encr.app; Secure; HttpOnly; SameSite=Lax");
  headers.append("set-cookie", "b=2; Path=/; Secure");
  const { f } = upstream(new Response(null, { status: 302, headers }));
  const res = await call("/api/auth/x", undefined, f);
  assert.deepEqual(res.headers.getSetCookie(), [
    "a=1; Path=/; Secure; HttpOnly; SameSite=Lax",
    "b=2; Path=/; Secure",
  ]);
  assert.equal(res.headers.get("location"), `${SELF}/api/auth/callback?x=1`);
});

test("a cookie the API sets is never also deleted in the same answer (ACA-2707)", async () => {
  const headers = new Headers();
  headers.append("set-cookie", "s=tok; Domain=encr.app; Path=/; Max-Age=60; Secure; HttpOnly");
  headers.append("set-cookie", "s=; Path=/; Max-Age=0; Secure; HttpOnly");
  headers.append("set-cookie", "old=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  const { f } = upstream(new Response("{}", { status: 200, headers }));
  const res = await call("/api/auth/passkey/verify-authentication", undefined, f);
  // Host-only on this Worker, the set and the expiry would be one cookie: only the set goes out;
  // an expiry with no matching set (legacy cleanup, sign-out) still does.
  assert.deepEqual(res.headers.getSetCookie(), [
    "s=tok; Path=/; Max-Age=60; Secure; HttpOnly",
    "old=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ]);
});

test("a sign-out's expiries all come back", async () => {
  const headers = new Headers();
  headers.append("set-cookie", "s=; Domain=encr.app; Path=/; Max-Age=0; Secure; HttpOnly");
  headers.append("set-cookie", "s=; Path=/; Max-Age=0; Secure; HttpOnly");
  const { f } = upstream(new Response("{}", { status: 200, headers }));
  const res = await call("/api/auth/sign-out", undefined, f);
  assert.deepEqual(res.headers.getSetCookie(), [
    "s=; Path=/; Max-Age=0; Secure; HttpOnly",
    "s=; Path=/; Max-Age=0; Secure; HttpOnly",
  ]);
});

test("helpers", () => {
  assert.equal(hostOnlyCookie("s=1; domain=.x.com; Path=/"), "s=1; Path=/");
  assert.equal(
    localLocation("https://accounts.google.com/o", API, SELF),
    "https://accounts.google.com/o",
  );
  assert.equal(localLocation(`${API}.evil.com/x`, API, SELF), `${API}.evil.com/x`);
  assert.equal(localLocation(API, API, SELF), `${SELF}/api`);
});

test("no API origin configured answers 503", async () => {
  const res = await sameOriginApi(
    new Request(`${SELF}/api/x`),
    new URL(`${SELF}/api/x`),
    undefined,
  );
  assert.equal(res.status, 503);
});

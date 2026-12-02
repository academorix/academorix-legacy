#!/usr/bin/env node
/* The OAuth machine endpoints on the sign-in host (ACA-2714): the Worker forwards exactly the
 * discovery document, the keys, registration, token and revocation to the API, never a cookie. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { OAUTH_PROXY_ROUTES, oauthProxy } from "../../src/worker/oauth-proxy.ts";

const API = "https://api.academorix.com";
const SELF = "https://auth.academorix.com";

function upstream(res) {
  const seen = [];
  const f = async (url, init) => {
    seen.push({ url: String(url), init });
    return res;
  };
  return { f, seen };
}

const call = (path, init, f, proof) =>
  oauthProxy(new Request(`${SELF}${path}`, init), new URL(`${SELF}${path}`), API, proof, f);

test("the consent page and every other path stay with the SPA", async () => {
  const { f, seen } = upstream(new Response("x"));
  for (const p of [
    "/oauth/authorize",
    "/oauth",
    "/oauth/token/x",
    "/.well-known/openid-configuration",
    "/sign-in",
  ])
    assert.equal(await call(p, undefined, f), null, p);
  assert.equal(seen.length, 0);
});

test("the discovery document comes from the API's metadata endpoint", async () => {
  const { f, seen } = upstream(
    new Response('{"issuer":"x"}', {
      headers: { "content-type": "application/json", "set-cookie": "a=b" },
    }),
  );
  const res = await call("/.well-known/oauth-authorization-server", undefined, f);
  assert.equal(seen[0].url, `${API}/oauth/metadata`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
});

test("a token request goes up with its body and client credentials, never a cookie", async () => {
  const { f, seen } = upstream(
    new Response("{}", { headers: { "content-type": "application/json" } }),
  );
  await call(
    "/oauth/token",
    {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: "Basic eDp5",
        cookie: "academorix_session=secret",
        "cf-connecting-ip": "203.0.113.9",
        "x-forwarded-for": "10.0.0.1",
      },
      body: "grant_type=refresh_token&refresh_token=r",
    },
    f,
    "edge-proof-value-for-tests-only-0000000000",
  );
  const sent = seen[0];
  assert.equal(sent.url, `${API}/oauth/token`);
  assert.equal(sent.init.headers.get("cookie"), null);
  assert.equal(sent.init.headers.get("authorization"), "Basic eDp5");
  assert.equal(sent.init.headers.get("x-forwarded-for"), "203.0.113.9");
  assert.equal(
    new TextDecoder().decode(sent.init.body),
    "grant_type=refresh_token&refresh_token=r",
  );
});

test("without the edge proof no client address is vouched for", async () => {
  const { f, seen } = upstream(new Response("{}"));
  await call(
    "/oauth/register",
    { method: "POST", headers: { "cf-connecting-ip": "203.0.113.9" }, body: "{}" },
    f,
  );
  assert.equal(seen[0].init.headers.get("x-forwarded-for"), null);
});

test("a wrong method is 405 and a preflight 204, neither reaching the API", async () => {
  const { f, seen } = upstream(new Response("{}"));
  assert.equal((await call("/oauth/token", { method: "GET" }, f)).status, 405);
  assert.equal((await call("/oauth/token", { method: "OPTIONS" }, f)).status, 204);
  assert.equal(seen.length, 0);
});

test("an oversized body is refused", async () => {
  const { f, seen } = upstream(new Response("{}"));
  const res = await call("/oauth/register", { method: "POST", body: "x".repeat(70 * 1024) }, f);
  assert.equal(res.status, 413);
  assert.equal(seen.length, 0);
});

test("no API configured: temporarily unavailable", async () => {
  const res = await oauthProxy(
    new Request(`${SELF}/oauth/jwks`),
    new URL(`${SELF}/oauth/jwks`),
    undefined,
  );
  assert.equal(res.status, 503);
});

test("exactly five paths are forwarded", () => {
  assert.deepEqual(Object.keys(OAUTH_PROXY_ROUTES).sort(), [
    "/.well-known/oauth-authorization-server",
    "/oauth/jwks",
    "/oauth/register",
    "/oauth/revoke",
    "/oauth/token",
  ]);
});

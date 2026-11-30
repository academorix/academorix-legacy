import assert from "node:assert/strict";
import { test } from "node:test";

import { proxy, rewriteSetCookie, upstreamCookie } from "../index.ts";

test("an upstream cookie becomes host-only, strict and prefixed; Domain and SameSite are dropped", () => {
  assert.equal(
    rewriteSetCookie(
      "__Secure-better-auth.session_token=abc; Domain=academorix.com; Path=/; Max-Age=60; SameSite=Lax; Secure; HttpOnly",
    ),
    "__Host-ops.__Secure-better-auth.session_token=abc; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=60",
  );
});

test("only ops cookies go upstream: an academy cookie on academorix.com is never forwarded", () => {
  assert.equal(
    upstreamCookie(
      "__Secure-better-auth.session_token=academy; __Host-ops.better-auth.session_token=op",
    ),
    "better-auth.session_token=op",
  );
  assert.equal(upstreamCookie("__Secure-better-auth.session_token=academy"), null);
  assert.equal(upstreamCookie(null), null);
});

test("proxy strips /api, swaps cookies both ways and drops the session-token header", async () => {
  let seen: { url: string; cookie: string | null } | null = null;
  const upstream = (async (url: URL, init: RequestInit) => {
    seen = { url: String(url), cookie: new Headers(init.headers).get("cookie") };
    const h = new Headers({ "content-type": "application/json", "set-auth-token": "secret" });
    h.append("set-cookie", "better-auth.session_token=new; Domain=academorix.com; Path=/");
    return new Response("{}", { status: 200, headers: h });
  }) as unknown as typeof fetch;
  const res = await proxy(
    new Request("https://ops.academorix.com/api/support/session?x=1", {
      headers: { cookie: "academy=1; __Host-ops.better-auth.session_token=op" },
    }),
    "https://api.academorix.com",
    upstream,
  );
  assert.deepEqual(seen, {
    url: "https://api.academorix.com/support/session?x=1",
    cookie: "better-auth.session_token=op",
  });
  assert.equal(res.headers.get("set-auth-token"), null);
  assert.deepEqual(res.headers.getSetCookie(), [
    "__Host-ops.better-auth.session_token=new; Path=/; Secure; HttpOnly; SameSite=Strict",
  ]);
});

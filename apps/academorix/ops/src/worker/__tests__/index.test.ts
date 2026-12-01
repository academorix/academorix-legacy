import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  COOKIE_PREFIX,
  proxy,
  rewriteSetCookie,
  rewriteSetCookies,
  upstreamCookie,
  type Upstream,
} from "../index.ts";
import { cookieName, removesCookie, setsCookie } from "../set-cookie.ts";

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

// ACA-2707: one answer never sets and deletes the same `__Host-ops.` cookie.

const TOKEN = "__Secure-better-auth.session_token";
const OPS_TOKEN = `${COOKIE_PREFIX}${TOKEN}`;
const NOW = Date.parse("2026-11-29T12:00:00Z");
const LEGACY_EXPIRY = (name: string) =>
  `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax`;
/** What identity answered a passkey-first sign-in with at a69f0d87c1: the set, then legacy expiries. */
const PROD_PASSKEY_SIGN_IN = [
  `${TOKEN}=tok.sig; Max-Age=604800; Domain=academorix.com; Path=/; HttpOnly; Secure; SameSite=Lax`,
  "better-auth.passkey_challenge=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
  LEGACY_EXPIRY(TOKEN),
  LEGACY_EXPIRY("__Secure-better-auth.dont_remember"),
  LEGACY_EXPIRY("better-auth.session_token"),
];

/** A browser applying an answer's cookies in order (all host-only on ops.: keyed by name). */
function apply(jar: Map<string, string>, cookies: readonly string[]): Map<string, string> {
  const next = new Map(jar);
  for (const c of cookies) {
    if (setsCookie(c, NOW)) next.set(cookieName(c), c.split(";", 1)[0] ?? "");
    else if (removesCookie(c, NOW)) next.delete(cookieName(c));
  }
  return next;
}

/** An API stand-in that answers `cookies` as its `Set-Cookie` list. */
function apiAnswering(cookies: readonly string[]): Upstream {
  return async () => {
    const h = new Headers({ "content-type": "application/json" });
    for (const c of cookies) h.append("set-cookie", c);
    return new Response("{}", { status: 200, headers: h });
  };
}

const opsCall = (path: string, upstream: Upstream, cookie?: string) =>
  proxy(
    new Request(`https://ops.academorix.com/api${path}`, {
      method: "POST",
      headers: cookie ? { cookie } : {},
      body: "{}",
    }),
    "https://api.academorix.com",
    upstream,
  );

test("a response that sets and expires the same name keeps only the set", () => {
  const out = rewriteSetCookies(
    [`${TOKEN}=tok.sig; Domain=academorix.com; Path=/; Max-Age=60`, LEGACY_EXPIRY(TOKEN)],
    NOW,
  );
  assert.deepEqual(out, [
    `${OPS_TOKEN}=tok.sig; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=60`,
  ]);
  // Whatever the order: a delete or an empty value before the set is dropped as well.
  assert.deepEqual(
    rewriteSetCookies(
      [
        LEGACY_EXPIRY(TOKEN),
        `${TOKEN}=; Path=/`,
        `${TOKEN}=tok.sig; Domain=academorix.com; Max-Age=60`,
      ],
      NOW,
    ),
    [`${OPS_TOKEN}=tok.sig; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=60`],
  );
});

test("an expiry with no matching set still passes through", () => {
  const out = rewriteSetCookies(
    [`${TOKEN}=tok.sig; Max-Age=60`, LEGACY_EXPIRY("better-auth.session_token")],
    NOW,
  );
  assert.equal(out.length, 2);
  assert.equal(cookieName(out[1] ?? ""), `${COOKIE_PREFIX}better-auth.session_token`);
  assert.equal(removesCookie(out[1] ?? "", NOW), true);
  // An already-expired Expires (no Max-Age) is an expiry too, and passes when nothing sets its name.
  const expired = `${TOKEN}=; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  assert.deepEqual(rewriteSetCookies([expired], NOW), [rewriteSetCookie(expired)]);
});

test("passkey-first sign-in through Ops ends with a session cookie (prod a69f0d87c1 answer)", async () => {
  // The flaw: renaming alone collapses the set and the legacy expiry into one cookie, set then deleted.
  assert.equal(apply(new Map(), PROD_PASSKEY_SIGN_IN.map(rewriteSetCookie)).has(OPS_TOKEN), false);
  const res = await opsCall(
    "/auth/passkey/verify-authentication",
    apiAnswering(PROD_PASSKEY_SIGN_IN),
  );
  const sent = res.headers.getSetCookie();
  assert.equal(sent.filter((c) => cookieName(c) === OPS_TOKEN).length, 1);
  assert.equal(apply(new Map(), sent).get(OPS_TOKEN), `${OPS_TOKEN}=tok.sig`);
  // The other legacy names are still cleaned up.
  assert.ok(
    sent.some(
      (c) => cookieName(c) === `${COOKIE_PREFIX}better-auth.session_token` && removesCookie(c, NOW),
    ),
  );
});

test("a genuine sign-out still expires the Ops session cookie", async () => {
  const signOut = [
    `${TOKEN}=; Max-Age=0; Domain=academorix.com; Path=/; HttpOnly; Secure; SameSite=Lax`,
    "__Secure-better-auth.session_data=; Max-Age=0; Domain=academorix.com; Path=/",
    LEGACY_EXPIRY(TOKEN),
    LEGACY_EXPIRY("__Secure-better-auth.session_data"),
  ];
  const res = await opsCall("/auth/sign-out", apiAnswering(signOut), `${OPS_TOKEN}=tok.sig`);
  const sent = res.headers.getSetCookie();
  assert.equal(sent.length, signOut.length);
  const after = apply(new Map([[OPS_TOKEN, `${OPS_TOKEN}=tok.sig`]]), sent);
  assert.equal(after.has(OPS_TOKEN), false);
  assert.equal(after.size, 0);
});

test("the passkey step-up answer sets no cookie through Ops", async () => {
  const res = await opsCall(
    "/identity/me/step-up/passkey/verify",
    apiAnswering([]),
    `${OPS_TOKEN}=tok.sig`,
  );
  assert.deepEqual(res.headers.getSetCookie(), []);
});

test("every cookie Ops sends stays __Host-: host-only, Secure, Path=/, no Domain", async () => {
  const res = await opsCall(
    "/auth/passkey/verify-authentication",
    apiAnswering(PROD_PASSKEY_SIGN_IN),
  );
  const sent = res.headers.getSetCookie();
  assert.ok(sent.length > 0);
  for (const c of sent) {
    assert.ok(c.startsWith(COOKIE_PREFIX), c);
    assert.match(c, /; Path=\/;/);
    assert.match(c, /; Secure;/);
    assert.doesNotMatch(c, /domain=/i);
  }
});

test("the Ops and console Workers carry the same set-cookie rules", () => {
  const ops = readFileSync(new URL("../set-cookie.ts", import.meta.url), "utf8");
  const consoleCopy = readFileSync(
    new URL("../../../../console/src/worker/set-cookie.ts", import.meta.url),
    "utf8",
  );
  assert.equal(consoleCopy, ops);
});

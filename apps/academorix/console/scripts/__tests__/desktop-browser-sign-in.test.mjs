#!/usr/bin/env node
/* Sign-in for the desktop app through the system browser: the page's rules and the app's wait. */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";

import {
  DESKTOP_AUTHORIZE_NEXT,
  authorizePath,
  authorizeRefusal,
  authorizeView,
  callbackScheme,
  createPkce,
  desktopCallbackUrl,
  parseAuthorizeRequest,
  sameState,
  signInWithBrowser,
} from "../../src/functions/desktop-browser-sign-in.function.ts";

const b64 = (n) => randomBytes(n).toString("base64url");
const request = () => ({ state: b64(32), codeChallenge: b64(32) });

test("a verifier, its S256 challenge and a state are made fresh each time", async () => {
  const a = await createPkce();
  const b = await createPkce();
  for (const v of [a.verifier, a.challenge, a.state]) assert.match(v, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(a.challenge, createHash("sha256").update(a.verifier).digest("base64url"));
  assert.notEqual(a.verifier, b.verifier);
  assert.notEqual(a.state, b.state);
  assert.notEqual(a.state, a.verifier);
});

test("the page reads exactly the app's request and nothing else", () => {
  const r = request();
  const ok = `?state=${r.state}&code_challenge=${r.codeChallenge}&code_challenge_method=S256`;
  assert.deepEqual(parseAuthorizeRequest(ok), r);
  for (const bad of [
    "",
    `?state=${r.state}&code_challenge=${r.codeChallenge}`,
    `?state=${r.state}&code_challenge=${r.codeChallenge}&code_challenge_method=plain`,
    `?state=short&code_challenge=${r.codeChallenge}&code_challenge_method=S256`,
    `?state=${r.state}&code_challenge=short&code_challenge_method=S256`,
    `${ok}&redirect_uri=https://evil.example`,
    `${ok}&state=${r.state}`,
    `?state=${r.state}&state=${r.state}&code_challenge=${r.codeChallenge}&code_challenge_method=S256`,
    `?state=${r.state}%20&code_challenge=${r.codeChallenge}&code_challenge_method=S256`,
  ])
    assert.equal(parseAuthorizeRequest(bad), null, bad);
});

test("sign-in returns to the page only with the request's exact shape", () => {
  const r = request();
  const path = authorizePath(r);
  assert.match(path, DESKTOP_AUTHORIZE_NEXT);
  assert.deepEqual(parseAuthorizeRequest(path.slice(path.indexOf("?"))), r);
  for (const bad of [
    `${path}&next=//evil.example`,
    `//evil.example${path}`,
    path.replace("S256", "plain"),
    "/desktop/authorize",
    `${path}#x`,
  ])
    assert.doesNotMatch(bad, DESKTOP_AUTHORIZE_NEXT, bad);
});

test("the page opens the callback the server bound the code to, and only an app's (ACA-2854)", () => {
  assert.equal(callbackScheme("academorix://auth/callback"), "academorix");
  assert.equal(callbackScheme("academorix-staging://auth/callback"), "academorix-staging");
  for (const bad of [
    undefined,
    null,
    "",
    "academorix://auth/callback/",
    "academorix://auth/callback?code=x",
    "ACADEMORIX://auth/callback",
    "https://evil.example/auth/callback",
    "javascript:alert(1)",
    "evil://auth/callback",
    42,
  ])
    assert.equal(callbackScheme(bad), null, String(bad));
});

test("the only place a code is sent is the app's own callback", () => {
  const code = b64(32);
  const state = b64(32);
  assert.equal(
    desktopCallbackUrl({ code, state }, "academorix"),
    `academorix://auth/callback?code=${code}&state=${state}`,
  );
  // The staging console opens the staging app, never the production one.
  assert.equal(
    desktopCallbackUrl({ code, state }, "academorix-staging"),
    `academorix-staging://auth/callback?code=${code}&state=${state}`,
  );
  for (const scheme of ["https", "javascript", "academorix-staging://evil.example/", ""])
    assert.equal(desktopCallbackUrl({ code, state }, scheme), null, scheme);
  for (const bad of [
    { code: "short", state },
    { code, state: "short" },
    { code: `${code.slice(0, 42)}&`, state },
    { code, state: `${state}&to=https://evil.example` },
    { code: "", state: "" },
  ])
    assert.equal(desktopCallbackUrl(bad, "academorix"), null);
});

test("a signed-in browser always stops at Continue; nothing is minted on load", () => {
  const r = request();
  const view = (status, phase = "idle", req = r) => authorizeView({ request: req, status, phase });
  assert.equal(view("ready", "idle", null), "invalid");
  assert.equal(view("signed_out", "idle", null), "invalid");
  assert.equal(view("loading"), "loading");
  assert.equal(view("signed_out"), "sign_in");
  assert.equal(view("ready"), "confirm");
  assert.equal(view("ready", "second_factor"), "second_factor");
  assert.equal(view("ready", "sign_in_again"), "sign_in_again");
  assert.equal(view("ready", "opened"), "opened");
  // Signed out while a step was open: sign in first.
  assert.equal(view("signed_out", "second_factor"), "sign_in");
});

test("a refused Continue says what to do next", () => {
  assert.equal(authorizeRefusal({ code: "second_factor_required" }), "second_factor");
  assert.equal(authorizeRefusal({ code: "unauthenticated" }), "sign_in_again");
  assert.equal(authorizeRefusal({ code: "rate_limited" }), "rate_limited");
  assert.equal(authorizeRefusal({ code: "unknown" }), "failed");
  assert.equal(authorizeRefusal(new Error("x")), "failed");
  assert.equal(authorizeRefusal(null), "failed");
});

test("states are compared whole", () => {
  assert.equal(sameState("abc", "abc"), true);
  assert.equal(sameState("abc", "abd"), false);
  assert.equal(sameState("abc", "ab"), false);
  assert.equal(sameState("", ""), true);
});

/** A wired attempt whose pieces the test drives. */
function attempt(over = {}) {
  const seen = { opened: null, exchanged: [], unlistened: 0, handler: null };
  const pkce = { verifier: b64(32), challenge: b64(32), state: b64(32) };
  const deps = {
    pkce: async () => pkce,
    open: async (input) => {
      seen.opened = input;
    },
    onCallback: async (handler) => {
      seen.handler = handler;
      return () => {
        seen.unlistened++;
      };
    },
    exchange: async (input) => {
      seen.exchanged.push(input);
    },
    ...over,
  };
  return { deps, seen, pkce };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test("the app opens the browser with the challenge and state, never the verifier", async () => {
  const { deps, seen, pkce } = attempt();
  const done = signInWithBrowser(deps);
  await settle();
  assert.deepEqual(seen.opened, { state: pkce.state, codeChallenge: pkce.challenge });
  assert.ok(!JSON.stringify(seen.opened).includes(pkce.verifier));
  seen.handler({ code: "c".repeat(43), state: pkce.state });
  assert.deepEqual(await done, { ok: true });
  assert.deepEqual(seen.exchanged, [
    { code: "c".repeat(43), codeVerifier: pkce.verifier, state: pkce.state },
  ]);
  assert.equal(seen.unlistened, 1);
});

test("a callback with another state is ignored and the wait goes on", async () => {
  const { deps, seen, pkce } = attempt();
  const done = signInWithBrowser(deps);
  await settle();
  seen.handler({ code: "x".repeat(43), state: b64(32) });
  seen.handler({ code: "x".repeat(43), state: `${pkce.state}x` });
  await settle();
  assert.deepEqual(seen.exchanged, []);
  seen.handler({ code: "c".repeat(43), state: pkce.state });
  assert.deepEqual(await done, { ok: true });
  assert.equal(seen.exchanged.length, 1);
});

test("the matching callback is used once", async () => {
  let release;
  const { deps, seen, pkce } = attempt({
    exchange: (input) =>
      new Promise((r) => {
        seenExchange.push(input);
        release = r;
      }),
  });
  const seenExchange = [];
  const done = signInWithBrowser(deps);
  await settle();
  seen.handler({ code: "c".repeat(43), state: pkce.state });
  seen.handler({ code: "d".repeat(43), state: pkce.state });
  release();
  assert.deepEqual(await done, { ok: true });
  assert.equal(seenExchange.length, 1);
  assert.equal(seenExchange[0].code, "c".repeat(43));
});

test("a refused exchange, a browser that won't open, a timeout and a cancel each end the attempt", async () => {
  const refused = attempt({
    exchange: async () => {
      throw new Error("expired");
    },
  });
  const a = signInWithBrowser(refused.deps);
  await settle();
  refused.seen.handler({ code: "c".repeat(43), state: refused.pkce.state });
  const ra = await a;
  assert.equal(ra.ok, false);
  assert.equal(ra.reason, "failed");
  assert.equal(refused.seen.unlistened, 1);

  const closed = attempt({
    open: async () => {
      throw new Error("no browser");
    },
  });
  assert.equal((await signInWithBrowser(closed.deps)).reason, "failed");
  assert.equal(closed.seen.unlistened, 1);

  const slow = attempt({ timeoutMs: 5 });
  assert.deepEqual(await signInWithBrowser(slow.deps), { ok: false, reason: "timed_out" });
  assert.equal(slow.seen.unlistened, 1);

  const cancelled = attempt();
  const stop = new AbortController();
  const c = signInWithBrowser(cancelled.deps, stop.signal);
  await settle();
  stop.abort();
  assert.deepEqual(await c, { ok: false, reason: "cancelled" });
  // A callback after the cancel is not exchanged.
  cancelled.seen.handler({ code: "c".repeat(43), state: cancelled.pkce.state });
  await settle();
  assert.deepEqual(cancelled.seen.exchanged, []);
});

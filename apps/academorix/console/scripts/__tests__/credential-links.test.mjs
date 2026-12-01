#!/usr/bin/env node
/*
 * ACA-2952: an old console link with its credential in the path or query gets ONE no-store,
 * no-referrer redirect to the fragment form, before any page is served; every page that receives a
 * credential sends no Referer; nothing else is touched.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import worker from "../../src/worker/index.ts";
import {
  CREDENTIAL_PAGE,
  legacyCredentialParts,
  legacyCredentialRedirect,
  legacyCredentialResponse,
} from "../../src/worker/credential-links.ts";
import { referrerPolicyFor } from "../../src/worker/hosts.ts";

const at = (u) => legacyCredentialRedirect(new URL(u));

test("an old invite path moves its code to the fragment", () => {
  assert.equal(at("https://console.academorix.com/i/K7QM-4XPA"), "/invite/accept#code=K7QM-4XPA");
  assert.equal(at("https://console.academorix.com/i/k7qm4xpa/"), "/invite/accept#code=k7qm4xpa");
  assert.equal(at("https://console.academorix.com/i/"), null);
  assert.equal(at("https://console.academorix.com/i/a/b"), null);
});

test("every old query credential moves to the fragment; other keys stay", () => {
  for (const [from, to] of [
    ["/invite/accept?token=ten_ab.cd", "/invite/accept#token=ten_ab.cd"],
    ["/reset-password?token=abc&lang=ar", "/reset-password?lang=ar#token=abc"],
    ["/security/wasnt-me?token=wm1.x.y", "/security/wasnt-me#token=wm1.x.y"],
    ["/email/undo?token=u1", "/email/undo#token=u1"],
    ["/authority-invite?token=ai1", "/authority-invite#token=ai1"],
    [
      "/authority-invitation?token=ai2&return=oversight.uaefa.example",
      "/authority-invitation?return=oversight.uaefa.example#token=ai2",
    ],
    ["/ai/approve?c=ap.1&s=sig", "/ai/approve?c=ap.1#s=sig"],
    ["/ai/brief/stop?t=bs.1", "/ai/brief/stop#t=bs.1"],
    ["/connect/wordpress?code=c1", "/connect/wordpress#code=c1"],
    ["/connect/shopify/?code=c2", "/connect/shopify#code=c2"],
  ])
    assert.equal(at(`https://console.academorix.com${from}`), to, from);
});

test("a page without a credential, and any other page, is left alone", () => {
  for (const u of [
    "/reset-password",
    "/reset-password?error=INVALID_TOKEN",
    "/ai/approve?c=ap.1",
    "/auth/callback?code=abc&state=s",
    "/custom-host?return=x&state=s&code_challenge=c",
    "/teams?token=x",
    "/connect?code=x",
  ])
    assert.equal(at(`https://console.academorix.com${u}`), null, u);
});

test("the redirect is one 302, never cached, sends no referrer", () => {
  const res = legacyCredentialResponse(
    new URL("https://console.academorix.com/reset-password?token=abc"),
  );
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("Location"), "/reset-password#token=abc");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
});

test("the Worker answers it before any page, and logs nothing", async () => {
  const logged = [];
  const restore = ["log", "info", "warn", "error", "debug"].map((m) => {
    const orig = console[m];
    console[m] = (...a) => logged.push(a.map(String).join(" "));
    return () => (console[m] = orig);
  });
  let assetsAsked = false;
  try {
    const res = await worker.fetch(new Request("https://console.academorix.com/i/K7QM-4XPA"), {
      APEX: "academorix.com",
      ASSETS: {
        fetch: async () => {
          assetsAsked = true;
          return new Response("<html></html>", { headers: { "content-type": "text/html" } });
        },
      },
    });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("Location"), "/invite/accept#code=K7QM-4XPA");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
    assert.equal(assetsAsked, false);
  } finally {
    for (const undo of restore) undo();
  }
  assert.ok(!logged.join("\n").includes("K7QM-4XPA"));
});

/*
 * ACA-2952 v1 (adversarial verify; F9 widened): a host move in front of the page (the retired app.
 * host's 301, an academy's old slug, the auth / console host map) used to keep the path and query, so
 * its Location carried the credential and a second redirect took it out. Now the first and only
 * redirect already has the credential in the fragment, and it is never cached.
 */
test("a host move never carries the credential in its Location (F9, v1)", async () => {
  const realFetch = globalThis.fetch;
  // The slug-move lookup: "old-acme" moved to "acme"; every other label has not moved.
  globalThis.fetch = async (u) =>
    String(u).endsWith("/old-acme")
      ? new Response(JSON.stringify({ slug: "acme" }), { status: 200 })
      : new Response("{}", { status: 404 });
  const env = {
    APEX: "academorix.com",
    ASSETS: {
      fetch: async () =>
        new Response("<html></html>", { headers: { "content-type": "text/html" } }),
    },
  };
  try {
    for (const [from, to] of [
      [
        "https://app.academorix.com/i/K7QM-4XPA",
        "https://console.academorix.com/invite/accept#code=K7QM-4XPA",
      ],
      [
        "https://app.academorix.com/reset-password?token=SECRET1",
        "https://console.academorix.com/reset-password#token=SECRET1",
      ],
      [
        "https://acme.academorix.com/reset-password?token=SECRET2",
        "https://auth.academorix.com/reset-password?workspace=acme#token=SECRET2",
      ],
      [
        "https://auth.academorix.com/security/wasnt-me?token=SECRET3",
        "https://console.academorix.com/security/wasnt-me#token=SECRET3",
      ],
      [
        "https://auth.academorix.com/email/undo?token=SECRET4",
        "https://console.academorix.com/email/undo#token=SECRET4",
      ],
      [
        "https://old-acme.academorix.com/ai/approve?c=ap.1&s=SECRET5",
        "https://acme.academorix.com/ai/approve?c=ap.1#s=SECRET5",
      ],
      // Matched in lower case, so the host map sends it on to the sign-in host like the real page.
      [
        "https://console.academorix.com/RESET-PASSWORD?token=SECRET6",
        "https://auth.academorix.com/reset-password#token=SECRET6",
      ],
      ["https://auth.academorix.com/Reset-Password?token=SECRET7", "/reset-password#token=SECRET7"],
    ]) {
      const res = await worker.fetch(new Request(from), env);
      assert.equal(res.status, 302, from);
      const location = res.headers.get("Location");
      assert.equal(location, to, from);
      const before = location.split("#")[0];
      assert.ok(!/SECRET|K7QM/.test(before), `${from}: ${before}`);
      assert.equal(res.headers.get("Cache-Control"), "no-store", from);
      assert.equal(res.headers.get("Referrer-Policy"), "no-referrer", from);
    }
    // A host move without a credential is as before (the retired host's permanent move).
    const plain = await worker.fetch(new Request("https://app.academorix.com/teams?x=1"), env);
    assert.equal(plain.status, 301);
    assert.equal(plain.headers.get("Location"), "https://console.academorix.com/teams?x=1");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("an old link's parts: the clean address and the fragment (v1)", () => {
  const moved = legacyCredentialParts(new URL("https://app.academorix.com/i/K7QM-4XPA?x=1"));
  assert.equal(moved.clean.href, "https://app.academorix.com/invite/accept?x=1");
  assert.equal(moved.fragment, "code=K7QM-4XPA");
  assert.equal(
    legacyCredentialParts(new URL("https://console.academorix.com/teams?token=x")),
    null,
  );
});

test("every credential page sends no referrer", () => {
  for (const p of [
    "/i/K7QM-4XPA",
    "/invite/accept",
    "/reset-password",
    "/security/wasnt-me",
    "/email/undo",
    "/authority-invite",
    "/authority-invitation",
    "/ai/approve",
    "/ai/brief/stop",
    "/connect/wordpress",
  ]) {
    assert.ok(CREDENTIAL_PAGE.test(p), p);
    assert.equal(referrerPolicyFor(p), "no-referrer", p);
  }
  assert.equal(referrerPolicyFor("/teams"), "strict-origin-when-cross-origin");
});

test("the service worker never stores a redirect under an old link's address (v1)", async () => {
  const { readFileSync } = await import("node:fs");
  const cfg = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
  // The one runtime route (navigations) keeps pages (200) only, not the opaque redirect (status 0).
  assert.match(cfg, /cacheName: "console-shell", cacheableResponse: \{ statuses: \[200\] \}/);
  assert.equal((cfg.match(/urlPattern:/g) ?? []).length, 1);
});

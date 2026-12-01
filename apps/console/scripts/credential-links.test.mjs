#!/usr/bin/env node
/*
 * ACA-2952: an old console link with its credential in the path or query gets ONE no-store,
 * no-referrer redirect to the fragment form, before any page is served; every page that receives a
 * credential sends no Referer; nothing else is touched.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import worker from "../worker/index.ts";
import {
  CREDENTIAL_PAGE,
  legacyCredentialRedirect,
  legacyCredentialResponse,
} from "../worker/credential-links.ts";
import { referrerPolicyFor } from "../worker/hosts.ts";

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

test("every credential page sends no referrer", () => {
  for (const p of [
    "/i/K7QM-4XPA",
    "/invite/accept",
    "/reset-password",
    "/security/wasnt-me",
    "/email/undo",
    "/ai/approve",
    "/ai/brief/stop",
    "/connect/wordpress",
  ]) {
    assert.ok(CREDENTIAL_PAGE.test(p), p);
    assert.equal(referrerPolicyFor(p), "no-referrer", p);
  }
  assert.equal(referrerPolicyFor("/teams"), "strict-origin-when-cross-origin");
});

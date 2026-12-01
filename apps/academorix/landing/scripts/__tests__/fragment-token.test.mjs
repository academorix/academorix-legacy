#!/usr/bin/env node
/*
 * ACA-2952: a credential link to the site carries its token in the fragment; the page reads it in the
 * browser and takes it out of the address bar before anything else reads the address. The deletion and
 * the app's magic link pages read it there; an older path link redirects once to that form.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { fragmentTokenOf, takeFragmentToken } from "../../src/functions/fragment-token.ts";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the fragment's token is read and the rest of the fragment kept", () => {
  assert.deepEqual(fragmentTokenOf("#token=abc"), { token: "abc", rest: "" });
  assert.deepEqual(fragmentTokenOf("#x=1&token=abc"), { token: "abc", rest: "x=1" });
  assert.deepEqual(fragmentTokenOf(""), { token: null, rest: "" });
});

test("in the browser the token leaves the address bar, the router's state handed back", () => {
  const calls = [];
  const state = { __NA: true };
  globalThis.window = {
    location: { pathname: "/delete-account", search: "", hash: "#token=abc" },
    history: { state, replaceState: (s, _u, url) => calls.push([s, url]) },
  };
  try {
    assert.equal(takeFragmentToken(), "abc");
    assert.deepEqual(calls, [[state, "/delete-account"]]);
  } finally {
    delete globalThis.window;
  }
});

test("the deletion page reads the fragment; an old path link redirects once to it", () => {
  const form = read("components/account-deletion/confirm-form.tsx");
  assert.match(form, /takeFragmentToken\(\)/);
  const route = read("components/account-deletion/confirm-route.tsx");
  assert.match(
    route,
    /redirect\(\s*`\$\{localePath\("\/delete-account", locale\)\}#\$\{new URLSearchParams\(\{ token \}\)/,
  );
  assert.match(route, /token=\{null\}/);
  const cfg = read("next.config.mjs");
  assert.ok(cfg.includes('"/delete-account",'));
});

test("the app's magic link page reads the fragment in the browser only", () => {
  const route = read("src/components/auth/magic-link-route.tsx");
  assert.match(route, /<MagicLinkOpen/);
  const open = read("src/components/auth/magic-link-open.tsx");
  assert.match(open, /takeFragmentToken\(\)/);
  assert.match(open, /academorix:\/\/magic-link#/);
});

/*
 * ACA-2952 v1 (adversarial verify): the fragment forms `/join#token=…` and `/delete-account#token=…` are
 * private pages, like `/auth/magic`: no destination library (GA4, Meta, PostHog, …) boots there, since it
 * would read `location.href`, fragment included, before the page takes the token out of the address bar.
 * The error report and the click href keep the bare page only.
 */
test("the fragment-form pages are private: no destination boots there (v1)", async () => {
  const { isPrivatePath, maskPrivatePath, maskPrivateUrl } =
    await import("../../src/functions/recognition/private-path.function.ts");
  for (const p of [
    "/join#token=abcdefgh12",
    "/join",
    "/join/",
    "/ar/join#token=abcdefgh12",
    "/ru/join?ref=AB12#token=abcdefgh12",
    "/delete-account#token=fake-deletion-1",
    "/fr/delete-account",
    "/auth/magic#token=abcdefgh12",
  ])
    assert.equal(isPrivatePath(p), true, p);
  assert.equal(maskPrivatePath("/join#token=abcdefgh12"), "/join");
  assert.equal(maskPrivatePath("/ar/delete-account#token=x"), "/ar/delete-account");
  assert.equal(
    maskPrivateUrl("https://academorix.com/join?ref=AB12#token=abcdefgh12"),
    "https://academorix.com/join",
  );
  // Not a fragment-form page: still public.
  for (const p of ["/joinery", "/join-us", "/delete-accounts", "/legal/delete-account"])
    assert.equal(isPrivatePath(p), false, p);
});

#!/usr/bin/env node
/*
 * ACA-2952: a credential link to the site carries its token in the fragment; the page reads it in the
 * browser and takes it out of the address bar before anything else reads the address. The deletion and
 * the app's magic link pages read it there; an older path link redirects once to that form.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { fragmentTokenOf, takeFragmentToken } from "../lib/fragment-token.ts";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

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
  const route = read("components/auth/magic-link-route.tsx");
  assert.match(route, /<MagicLinkOpen/);
  const open = read("components/auth/magic-link-open.tsx");
  assert.match(open, /takeFragmentToken\(\)/);
  assert.match(open, /academorix:\/\/magic-link#/);
});

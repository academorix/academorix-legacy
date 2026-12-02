#!/usr/bin/env node
/*
 * ACA-2952: a credential link to the site carries its token in the fragment; the page reads it in the
 * browser and takes it out of the address bar before anything else reads the address. The deletion and
 * the app's magic link pages read it there; an older path link redirects once to that form.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { fragmentTokenOf, takeFragmentToken } from "../../src/functions/fragment-token.function.ts";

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
  const form = read("src/components/account-deletion/confirm-form/confirm-form.tsx");
  assert.match(form, /takeFragmentToken\(\)/);
  const route = read("src/components/account-deletion/confirm-route/confirm-route.tsx");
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

/** A fake browser: an address with a fragment, a history that records replaceState, a sessionStorage. */
function fakeBrowser(hash, store = new Map()) {
  const calls = [];
  globalThis.window = {
    location: { pathname: "/live", search: "", hash },
    history: { state: null, replaceState: (_s, _u, url) => calls.push(url) },
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  return { calls, store };
}

/*
 * ACA-2952 u5: the live score keeps its token past a reload (it refreshes for a whole match) and the
 * pay page past Stripe's return trip, for THIS TAB only: never in the address, a cookie or a URL.
 */
test("heldFragmentToken takes the fragment out of the address, holds it for the tab, and expires", async () => {
  const { heldFragmentToken, dropHeldToken } =
    await import("../../src/functions/fragment-token.function.ts");
  let now = 1_000;
  const clock = () => now;
  try {
    const { calls, store } = fakeBrowser("#token=abc");
    assert.equal(heldFragmentToken("k", 60_000, "token", clock), "abc");
    assert.deepEqual(calls, ["/live"]);
    // A reload: no fragment any more, the held token answers.
    globalThis.window.location.hash = "";
    assert.equal(heldFragmentToken("k", 60_000, "token", clock), "abc");
    // A newer link wins over the held one.
    globalThis.window.location.hash = "#token=def";
    assert.equal(heldFragmentToken("k", 60_000, "token", clock), "def");
    globalThis.window.location.hash = "";
    // Past its time: gone, and the stale entry is dropped.
    now += 60_001;
    assert.equal(heldFragmentToken("k", 60_000, "token", clock), null);
    assert.equal(store.has("k"), false);
    // Dropped on purpose (a dead link).
    globalThis.window.location.hash = "#token=ghi";
    assert.equal(heldFragmentToken("k", 60_000, "token", clock), "ghi");
    dropHeldToken("k");
    globalThis.window.location.hash = "";
    assert.equal(heldFragmentToken("k", 60_000, "token", clock), null);
  } finally {
    delete globalThis.window;
  }
});

test("heldFragmentToken without storage still takes the fragment's token for this view", async () => {
  const { heldFragmentToken } = await import("../../src/functions/fragment-token.function.ts");
  const calls = [];
  globalThis.window = {
    location: { pathname: "/pay", search: "", hash: "#token=abc" },
    history: { state: null, replaceState: (_s, _u, url) => calls.push(url) },
    get sessionStorage() {
      throw new Error("blocked");
    },
  };
  try {
    assert.equal(heldFragmentToken("k", 60_000), "abc");
    assert.deepEqual(calls, ["/pay"]);
  } finally {
    delete globalThis.window;
  }
});

test("the live score: fragment link, the token POSTed in a body, an old path link redirects once (u5)", async () => {
  const route = read("src/components/scoreboard/scoreboard-route/scoreboard-route.tsx");
  // One redirect to the fragment form, and the metadata never reads a token.
  assert.match(
    route,
    /redirect\(`\$\{localePath\("\/live", locale\)\}#\$\{new URLSearchParams\(\{ token \}\)\.toString\(\)\}`\)/,
  );
  assert.doesNotMatch(route, /resolveScoreboard/);
  assert.match(route, /path: "\/live",/);
  assert.doesNotMatch(route, /path: `\/live\/\$\{token\}`/);
  // The browser part takes the fragment first, then POSTs the token in the body.
  const open = read("src/components/scoreboard/live-scoreboard/live-scoreboard.tsx");
  assert.match(open, /heldFragmentToken\(LIVE_HOLD_KEY, LIVE_HOLD_MS\)/);
  assert.match(open, /f\("\/api\/live", \{\s*method: "POST",/);
  assert.match(open, /body: JSON\.stringify\(\{ token \}\)/);
  assert.doesNotMatch(open, /\/api\/live\/\$\{|\?token=/);
  // The site's route forwards it to the API in a body as well, never a path.
  const api = read("src/app/api/live/route.ts");
  assert.match(api, /export async function POST/);
  assert.doesNotMatch(api, /export async function GET/);
  const resolve = read("src/functions/scoreboard/resolve.function.ts");
  assert.match(resolve, /`\$\{mode\.baseURL\}\/public\/scoreboard`, \{\s*method: "POST",/);
  assert.match(resolve, /body: JSON\.stringify\(\{ token \}\)/);
  // The fragment form and the old path are private: no destination boots, no Referer, no caching.
  const { isPrivatePath, maskPrivatePath } =
    await import("../../src/functions/recognition/private-path.function.ts");
  for (const p of ["/live#token=abc", "/live", "/ar/live#token=abc", "/live/abc"])
    assert.equal(isPrivatePath(p), true, p);
  assert.equal(maskPrivatePath("/ru/live#token=abc"), "/ru/live");
  assert.equal(isPrivatePath("/lively"), false);
  const cfg = read("next.config.mjs");
  assert.ok(cfg.includes('"/live",') && cfg.includes('"/live/:token",'));
});

test("the pay link: fragment link, the token POSTed in a body, an old path link redirects once (u5)", async () => {
  const route = read("src/components/pay/pay-route.tsx");
  // One redirect to the fragment form (Stripe's return query kept); /pay/inv_… stays the app's.
  assert.match(
    route,
    /if \(token\?\.startsWith\("inv_"\)\) return openInApp\.Page\(\{ params \}\);/,
  );
  assert.match(
    route,
    /redirect\(\s*`\$\{localePath\("\/pay", locale\)\}\$\{q \? `\?\$\{q\}` : ""\}#\$\{new URLSearchParams\(\{ token \}\)\.toString\(\)\}`,?\s*\)/,
  );
  // The server part never resolves a token: it renders the browser part only.
  assert.doesNotMatch(route, /resolvePayLink|createPayIntent/);
  // The browser part takes the fragment first, POSTs the token in the body, and mounts the card
  // step (Stripe.js) only once it holds it.
  const open = read("src/components/pay/pay-open.tsx");
  assert.match(open, /heldFragmentToken\(PAY_HOLD_KEY, PAY_HOLD_MS\)/);
  assert.match(open, /f\("\/api\/pay\/view", \{\s*method: "POST",/);
  assert.match(open, /body: JSON\.stringify\(\{ token \}\)/);
  assert.match(open, /if \(!loaded\) return head;/);
  const form = read("src/components/pay/pay-form.tsx");
  assert.match(form, /fetch\("\/api\/pay\/intent", \{\s*method: "POST",/);
  assert.match(form, /body: JSON\.stringify\(\{ token \}\)/);
  assert.doesNotMatch(form, /\/api\/pay\/\$\{/);
  // The site's routes forward it to commerce in a body, never a path.
  for (const f of ["src/app/api/pay/view/route.ts", "src/app/api/pay/intent/route.ts"]) {
    const src = read(f);
    assert.match(src, /export async function POST/);
    assert.doesNotMatch(src, /export async function GET/);
  }
  const api = read("src/functions/pay/api.function.ts");
  assert.match(api, /fetch\(`\$\{origin\}\/commerce\/pay-links\$\{path\}`, \{\s*method: "POST",/);
  assert.match(api, /body: JSON\.stringify\(\{ token \}\)/);
  assert.doesNotMatch(api, /encodeURIComponent\(token\)/);
  // The fragment form is private: no destination boots, no Referer, no caching.
  const { isPrivatePath, maskPrivatePath } =
    await import("../../src/functions/recognition/private-path.function.ts");
  for (const p of ["/pay#token=abc", "/pay", "/ar/pay?redirect_status=succeeded#token=abc"])
    assert.equal(isPrivatePath(p), true, p);
  assert.equal(maskPrivatePath("/pay?redirect_status=failed#token=abc"), "/pay");
  assert.equal(isPrivatePath("/payroll"), false);
  assert.ok(read("next.config.mjs").includes('"/pay",'));
});

/*
 * ACA-2990 (F20): the website's older `/auth/magic?token=` and `/join/<token>` links get ONE redirect to
 * the fragment form, behind the build switch NEXT_PUBLIC_LINKS_IN_FRAGMENT, which is OFF unless it says
 * `on` (production leaves it unset). The pages then take the fragment out of the address bar.
 */
test("the website switch is off unless it says on (F20)", async () => {
  const { websiteLinksInFragment, LINKS_IN_FRAGMENT_ENV } =
    await import("../../src/functions/fragment-links.function.ts");
  assert.equal(LINKS_IN_FRAGMENT_ENV, "NEXT_PUBLIC_LINKS_IN_FRAGMENT");
  for (const v of [undefined, "", "off", "0", "false", "true", "1", "yes"])
    assert.equal(websiteLinksInFragment(v), false, String(v));
  for (const v of ["on", "ON", " on "]) assert.equal(websiteLinksInFragment(v), true, v);
});

test("the fragment form keeps only the token in the fragment (F20)", async () => {
  const { fragmentLocation, FRAGMENT_JOIN_TOKEN } =
    await import("../../src/functions/fragment-links.function.ts");
  assert.equal(fragmentLocation("/auth/magic", "abc_123-xyz"), "/auth/magic#token=abc_123-xyz");
  assert.equal(
    fragmentLocation("/ar/join", "abcdefgh12", { ref: "ABCDEFGH" }),
    "/ar/join?ref=ABCDEFGH#token=abcdefgh12",
  );
  // A value the fragment page would call incomplete stays on its path page.
  assert.equal(FRAGMENT_JOIN_TOKEN.test("abcdefgh"), true);
  assert.equal(FRAGMENT_JOIN_TOKEN.test("short"), false);
  assert.equal(FRAGMENT_JOIN_TOKEN.test("with.dot12"), false);
});

test("the magic and join pages redirect an older link only behind the switch (F20)", () => {
  for (const [file, target] of [
    [
      "src/components/auth/magic-link-route.tsx",
      /fragmentLocation\(\s*localePath\("\/auth\/magic"/,
    ],
    [
      "src/components/join/join-route.tsx",
      /redirect\(fragmentLocation\(localePath\("\/join", locale\)/,
    ],
  ]) {
    const src = read(file);
    assert.match(src, /process\.env\.NEXT_PUBLIC_LINKS_IN_FRAGMENT/, file);
    assert.match(src, target, file);
    // The redirect sits behind the switch: the switch test comes first, the redirect after it.
    assert.ok(src.indexOf("websiteLinksInFragment(") < src.indexOf("redirect("), file);
  }
  // Only the join page's own kind redirects (a pay or sign link is another page's business).
  assert.match(read("src/components/join/join-route.tsx"), /kind === "join" &&\s*token &&/);
  // Both pages already take the fragment out of the address bar in the browser.
  assert.match(read("src/components/auth/magic-link-open.tsx"), /takeFragmentToken\(\)/);
  assert.match(read("src/components/join/join-open.tsx"), /takeFragmentToken\(\)/);
});

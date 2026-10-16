#!/usr/bin/env node
/*
 * Ads and the landing link to `/sign-up?lang=ar`: index.html's pre-paint script saves the
 * language once (`academorix.console.locale`, read by src/lib/i18n.tsx), sets lang/dir before
 * first paint and drops the parameter from the URL. Runs the real inline script in a sandbox.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1])
  .find((s) => s.includes("academorix.console.locale"));

/** Runs the script at `href` with `stored` in localStorage; returns what it left behind. */
function boot(href, stored = {}) {
  const store = new Map(Object.entries(stored));
  const html = { dir: "", lang: "", setAttribute() {} };
  let url = href;
  vm.runInNewContext(script, {
    URL,
    location: { href },
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
    },
    history: { state: null, replaceState: (_s, _t, next) => (url = new URL(next, href).href) },
    document: { documentElement: html },
  });
  return { locale: store.get("academorix.console.locale"), dir: html.dir, lang: html.lang, url };
}

test("?lang=ar saves Arabic, sets rtl before first paint and leaves the URL", () => {
  const r = boot("https://console.academorix.com/sign-up?plan=pro&lang=ar&utm_source=google#x");
  assert.deepEqual(r, {
    locale: "ar",
    dir: "rtl",
    lang: "ar",
    url: "https://console.academorix.com/sign-up?plan=pro&utm_source=google#x",
  });
});

test("?lang=en overrides an earlier Arabic choice", () => {
  const r = boot("https://console.academorix.com/sign-up?lang=en", {
    "academorix.console.locale": "ar",
  });
  assert.equal(r.locale, "en");
  assert.equal(r.dir, "");
});

test("an unknown or QA language is ignored but still dropped from the URL", () => {
  for (const q of ["fr", "ar-XB", ""]) {
    const r = boot(`https://console.academorix.com/sign-up?lang=${q}`);
    assert.equal(r.locale, undefined);
    assert.equal(r.url, "https://console.academorix.com/sign-up");
  }
});

test("no parameter: the stored choice stands and the URL is untouched", () => {
  const r = boot("https://console.academorix.com/sign-up?plan=pro", {
    "academorix.console.locale": "ar",
  });
  assert.deepEqual(r, {
    locale: "ar",
    dir: "rtl",
    lang: "ar",
    url: "https://console.academorix.com/sign-up?plan=pro",
  });
});

/** ADR-0021: the pure helpers behind host lookup, language routing and safe brand values. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  dirFor,
  httpsUrl,
  localeFor,
  localizeHref,
  normalizeHost,
  paragraphs,
  pathFrom,
  safeColor,
} from "../lib/site-url.ts";

test("normalizeHost lowercases and drops the port and trailing dot; rejects junk", () => {
  assert.equal(normalizeHost("Falcons.Academorix.Site:443"), "falcons.academorix.site");
  assert.equal(normalizeHost("www.falcons-fc.com."), "www.falcons-fc.com");
  assert.equal(normalizeHost(""), null);
  assert.equal(normalizeHost(null), null);
  assert.equal(normalizeHost("evil.com/path"), null);
  assert.equal(normalizeHost("a".repeat(254)), null);
});

test("localeFor: `_` is the site default, known languages pass, anything else is a 404", () => {
  assert.equal(localeFor("_", "ar"), "ar");
  assert.equal(localeFor("ru", "en"), "ru");
  assert.equal(localeFor("de", "en"), null);
  assert.equal(localeFor("programs", "en"), null);
});

test("pathFrom joins catch-all segments into a page path", () => {
  assert.equal(pathFrom(undefined), "/");
  assert.equal(pathFrom([]), "/");
  assert.equal(pathFrom(["about", "coaches"]), "/about/coaches");
});

test("localizeHref prefixes internal links outside the default language only", () => {
  assert.equal(localizeHref("/programs", "en", "en"), "/programs");
  assert.equal(localizeHref("/programs", "ar", "en"), "/ar/programs");
  assert.equal(localizeHref("/", "ru", "en"), "/ru");
  assert.equal(localizeHref("https://x.test/a", "ar", "en"), "https://x.test/a");
  assert.equal(localizeHref("mailto:a@b.test", "ar", "en"), "mailto:a@b.test");
});

test("dirFor mirrors Arabic only", () => {
  assert.equal(dirFor("ar"), "rtl");
  assert.equal(dirFor("en"), "ltr");
  assert.equal(dirFor("ru"), "ltr");
});

test("httpsUrl keeps https addresses only", () => {
  assert.equal(httpsUrl("https://cdn.test/logo.png"), "https://cdn.test/logo.png");
  assert.equal(httpsUrl("http://cdn.test/logo.png"), null);
  assert.equal(httpsUrl("javascript:alert(1)"), null);
  assert.equal(httpsUrl("fil_123"), null);
  assert.equal(httpsUrl('https://x.test/a"onerror=1'), null);
  assert.equal(httpsUrl(null), null);
});

test("safeColor accepts hex and oklch(), never anything that could carry CSS", () => {
  assert.equal(safeColor("#1a2b3c"), "#1a2b3c");
  assert.equal(safeColor("oklch(0.62 0.19 259)"), "oklch(0.62 0.19 259)");
  assert.equal(safeColor("red; background: url(https://x)"), null);
  assert.equal(safeColor("url(https://x)"), null);
  assert.equal(safeColor(""), null);
});

test("paragraphs split on blank lines and drop empty ones", () => {
  assert.deepEqual(paragraphs("One\nstill one\n\n  Two  \n\n\n"), ["One\nstill one", "Two"]);
  assert.deepEqual(paragraphs(""), []);
});

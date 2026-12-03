/** ADR-0021: the pure helpers behind host lookup, language routing and safe brand values. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  dirFor,
  httpsUrl,
  isOwnHost,
  joinParts,
  localeFor,
  localizeHref,
  normalizeHost,
  OWN_DOMAINS,
  OWN_IMAGE_HOSTS,
  paragraphs,
  pathFrom,
  safeColor,
} from "../../src/functions/site-url.function.ts";
// The one source of truth for our domains (ACA-3137 FLAG 9), read from its source file.
import { PLATFORM_DOMAINS } from "../../../../../packages/academorix/domain/src/core/platform/platform-hosts.ts";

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
  // the fifteen, by their exact codes
  for (const code of [
    "hi",
    "ur",
    "bn",
    "ml",
    "fil",
    "fa",
    "zh-Hans",
    "fr",
    "es",
    "pt-BR",
    "de",
    "tr",
  ])
    assert.equal(localeFor(code, "en"), code, code);
  for (const bad of ["zh-hans", "pt-br", "xx", "zh", "pt", "EN"])
    assert.equal(localeFor(bad, "en"), null, bad);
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

test("an academy image never points at one of our own hosts (review S4)", () => {
  // The browser would fetch it with the visitor's session cookie while sites are under academorix.com.
  for (const url of [
    "https://api.academorix.com/auth/sign-out",
    "https://console.academorix.com/logo.png",
    "https://app.academorix.com/logo.png",
    "https://auth.academorix.com/x.png",
    "https://academorix.com/logo.png",
    "https://falcons.academorix.com/a.png",
    "https://other.sites.academorix.com/a.png",
    // The sites' own domain (ACA-2095) is ours too.
    "https://academorix.site/a.png",
    "https://falcons.academorix.site/a.png",
    "https://API.Academorix.com/a.png",
    "https://api.academorix.com./a.png",
    "https://x.academorix.app/a.png",
    "https://staging.api.academorix.com/a.png",
    "https://user:pw@cdn.test/a.png",
  ])
    assert.equal(httpsUrl(url), null, url);
  assert.equal(isOwnHost("api.academorix.com"), true);
  // ACA-3137 FLAG 9: the copy is the one platform list, staging-aws's .online included.
  assert.deepEqual([...OWN_DOMAINS], [...PLATFORM_DOMAINS]);
  for (const host of [
    "api.academorix.online",
    "falcons.sites.academorix.online",
    "academorix.site",
  ])
    assert.equal(isOwnHost(host), true, host);
  assert.equal(httpsUrl("https://api.academorix.online/a.png"), null);
  // Look-alikes and other people's hosts are still fine.
  for (const url of [
    "https://cdn.test/logo.png",
    "https://notacademorix.com/logo.png",
    "https://academorix.com.cdn.test/logo.png",
    "https://storage.example/brand-assets/fil_1",
  ])
    assert.equal(httpsUrl(url), url, url);
  // No file host under our domains is allowed today.
  assert.deepEqual([...OWN_IMAGE_HOSTS], []);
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

test("address parts are joined with the language's own comma", () => {
  assert.equal(
    joinParts(["12 Al Wasl Road", "Dubai", "", "AE"], "en"),
    "12 Al Wasl Road, Dubai, AE",
  );
  assert.equal(joinParts(["شارع الوصل", "دبي", "الإمارات"], "ar"), "شارع الوصل، دبي، الإمارات");
  assert.equal(joinParts(["ул. Ленина", " Москва "], "ru"), "ул. Ленина, Москва");
  // No Latin comma in an Arabic line.
  assert.equal(joinParts(["أ", "ب"], "ar").includes(","), false);
  assert.equal(joinParts([], "ar"), "");
});

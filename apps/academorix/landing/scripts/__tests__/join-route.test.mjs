/**
 * Backlog 11.2 / 11.21: academy (family) invites are `${siteUrl}/join/<token>`, the academy link
 * staff share from the app is `${siteUrl}/join/<slug>`, and `/join/*` is claimed for universal
 * links (app/.well-known/apple-app-site-association). Without the app the web serves
 * `app/[locale]/join/[token]`, which must stay a personal-data-free page: it never resolves the
 * token, its metadata is generic and `noindex`, and its card is the generic download card.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "app");
const WEB = join(APP, "..", "..");
const LOCALE_DIR = join(APP, "[locale]");
const read = (...p) => readFileSync(join(...p), "utf8");

test("/join/[token] is a generic, noindex page that never looks the token up", () => {
  const page = read(LOCALE_DIR, "join", "[token]", "page.tsx");
  assert.match(page, /joinRoute\(\)/);
  assert.match(page, /dynamicParams = true/);
  const route = read(WEB, "src", "components", "join", "join-route.tsx");
  assert.match(route, /robots: \{ index: false, follow: false \}/);
  assert.match(route, /referrer: "no-referrer"/);
  // No API call, no snapshot: nothing personal can reach the HTML or the meta tags.
  assert.equal(/fetch\(|@academorix\/api|resolve\w*\(/.test(route), false);
  // Metadata is built from the locale's labels only; it never interpolates the token.
  const meta = route.slice(route.indexOf("generateMetadata"), route.indexOf("async Page"));
  assert.equal(/token/.test(meta), false);
  assert.equal(/openGraph/.test(meta), false, "og:* comes from the layout's brand card");
});

test("a referral link (?ref=, row 15.25) shows only a normalised code and hands it to the app", () => {
  const route = read(WEB, "src", "components", "join", "join-route.tsx");
  assert.match(route, /normalizeReferralCode\(/);
  assert.match(route, /kind === "join" \? \(await searchParams\)\?\.ref/);
  assert.match(route, /\?ref=\$\{ref\}/);
  // The meta tags stay generic: the code never reaches a preview.
  const meta = route.slice(route.indexOf("generateMetadata"), route.indexOf("async Page"));
  assert.equal(/\bref\b|searchParams/.test(meta), false);
  const block = route.slice(route.indexOf("const REFERRAL"));
  for (const l of ["en", "ar", "ru"]) assert.match(block, new RegExp(`\\n  ${l}: \\{`));
  // The app's share sheet mints the same link.
  const lib = read(WEB, "..", "mobile", "src", "functions", "referral.function.ts");
  assert.match(lib, /siteUrl\(`\/join\/\$\{encodeURIComponent\(slug\)\}\?ref=/);
});

test("/join/[token] card is the generic download card", () => {
  const og = read(LOCALE_DIR, "join", "[token]", "opengraph-image.tsx");
  assert.match(og, /pageOgImage\("download"\)/);
});

test("labels exist for every kind and locale", () => {
  const route = read(WEB, "src", "components", "join", "join-route.tsx");
  for (const k of ["join", "pay", "sign"]) {
    const block = route.slice(route.indexOf(`\n  ${k}: {`));
    for (const l of ["en", "ar", "ru"]) assert.match(block, new RegExp(`\\n    ${l}: \\{`));
  }
});

test("without the app, /documents/sign/<id> and /pay/inv_… get the same generic page (11.21)", () => {
  const sign = read(LOCALE_DIR, "documents", "sign", "[id]", "page.tsx");
  assert.match(sign, /joinRoute\("sign"\)/);
  assert.match(sign, /dynamicParams = true/);
  const og = read(LOCALE_DIR, "documents", "sign", "[id]", "opengraph-image.tsx");
  assert.match(og, /pageOgImage\("download"\)/);
  const pay = read(WEB, "src", "components", "pay", "pay-route.tsx");
  assert.match(pay, /joinRoute\("pay"\)/);
  // The invoice id is handed over before anything is done with the token: since ACA-2952 u5 the
  // pay page no longer looks a link up on the server (the browser POSTs the fragment token to
  // /api/pay/view), so the first thing that touches a path token is the redirect to the fragment form.
  const page = pay.slice(pay.indexOf("async Page"));
  assert.ok(page.indexOf('startsWith("inv_")') >= 0, "the invoice id check is there");
  assert.ok(page.indexOf('startsWith("inv_")') < page.indexOf("redirect("));
  assert.ok(!pay.includes("resolvePayLink("), "no server-side pay-link lookup in the page");
});

test("pay and sign e-mails link the site host the app claims, not the console", () => {
  const core = read(
    WEB,
    "..",
    "..",
    "..",
    "services",
    "platform",
    "notifications",
    "src",
    "modules",
    "notifications",
    "services",
    "core.service.ts",
  );
  assert.match(core, /startsWith\("\/pay\/inv_"\) \|\| path\.startsWith\("\/documents\/sign\/"\)/);
  assert.match(core, /envConfig\(\)\.siteUrl : APP_URL/);
  assert.match(core, /notificationLink\(`\/pay\/\$\{String\(d\.invoiceId\)\}`\)/);
});

test("the locale layout metadata is the generic brand card, from the locale alone", () => {
  const layout = read(LOCALE_DIR, "layout.tsx");
  assert.match(layout, /return siteMetadata\(locale\)/);
  assert.match(layout, /generateMetadata\(\{ params \}: Pick<Props, "params">\)/);
});

test("one invite host: email and the app's share sheet both mint <site>/join/…", () => {
  const invites = read(
    WEB,
    "..",
    "..",
    "..",
    "services",
    "academorix",
    "people",
    "src",
    "modules",
    "family_invites",
    "actions",
    "invites.action.ts",
  );
  assert.match(invites, /joinLink\(envConfig\(\)\.siteUrl, token,/);
  // ACA-2952: the fragment form behind identity.appLinksInFragment, the path form while it is off.
  const link = read(
    WEB,
    "..",
    "..",
    "..",
    "services",
    "academorix",
    "people",
    "src",
    "modules",
    "athletes",
    "actions",
    "join-link.ts",
  );
  assert.match(link, /\$\{site\}\/join#\$\{new URLSearchParams\(\{ token \}\)/);
  assert.match(link, /\$\{site\}\/join\/\$\{encodeURIComponent\(token\)\}/);
  const share = read(WEB, "..", "mobile", "src", "app", "share-academy.tsx");
  assert.match(share, /siteUrl\(`\/join\//);
  assert.equal(/consoleUrl\(`\/join/.test(share), false);
});

test("universal links claim /join, invoice /pay and /documents/sign on iOS and Android", () => {
  const aasa = read(APP, ".well-known", "apple-app-site-association", "route.ts");
  for (const p of ["/join/*", "/pay/inv_*", "/documents/sign/*"])
    assert.ok(aasa.includes(`"${p}"`), p);
  // A hosted payment-link token (`/pay/<token>`, row 2.59) must reach the web, not the app.
  assert.equal(aasa.includes(`"/pay/*"`), false);
  const appJson = JSON.parse(read(WEB, "..", "mobile", "app.json"));
  const prefixes = appJson.expo.android.intentFilters
    .flatMap((f) => f.data)
    .map((d) => d.pathPrefix ?? d.path);
  for (const p of ["/join/", "/pay/inv_", "/documents/sign/"]) assert.ok(prefixes.includes(p), p);
  assert.equal(prefixes.includes("/pay/"), false);
});

/*
 * ACA-2990 (F18): `/join#token=…` (the fragment form, ACA-2952) is the bare `/join` page, so both stores
 * claim it, and the Arabic and Russian pages too. Android's `pathPrefix "/join/"` never matched `/join`.
 */
test("the app links claim /join (bare and with a token) in every locale, iOS and Android (F18)", () => {
  const aasa = read(APP, ".well-known", "apple-app-site-association", "route.ts");
  for (const p of ["/join", "/ar/join", "/ru/join", "/join/*", "/ar/join/*", "/ru/join/*"])
    assert.ok(aasa.includes(`"/": "${p}"`), `iOS ${p}`);
  const appJson = JSON.parse(read(WEB, "..", "mobile", "app.json"));
  const data = appJson.expo.android.intentFilters.flatMap((f) => f.data);
  const has = (key, value) => data.some((d) => d.host === "academorix.com" && d[key] === value);
  for (const p of ["/join", "/ar/join", "/ru/join"]) assert.ok(has("path", p), `Android path ${p}`);
  for (const p of ["/join/", "/ar/join/", "/ru/join/"])
    assert.ok(has("pathPrefix", p), `Android pathPrefix ${p}`);
});

test("site metadata carries the Smart App Banner for the shipped App Store app (11.6)", () => {
  const seo = read(WEB, "src", "functions", "marketing", "seo.function.ts");
  const eas = JSON.parse(read(WEB, "..", "mobile", "eas.json"));
  const id = eas.submit.production.ios.ascAppId;
  assert.match(seo, new RegExp(`APP_STORE_ID = "${id}"`));
  assert.match(seo, /itunes: \{ appId: APP_STORE_ID \}/);
});

test("a link without a usable token says it is incomplete, in every kind and language", () => {
  const route = read(WEB, "src", "components", "join", "join-route.tsx");
  const table = route.slice(route.indexOf("const LABELS"), route.indexOf("// Invite tokens"));
  // Nine `missing` lines (three kinds, three languages), each in its own script.
  const lines = [...table.matchAll(/\n      missing: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(lines.length, 9);
  assert.equal(lines.filter((l) => /[؀-ۿ]{3,}/.test(l)).length, 3);
  assert.equal(lines.filter((l) => /[Ѐ-ӿ]{3,}/.test(l)).length, 3);
  // The page says it in place of the lede; the app button is not drawn without a token.
  assert.match(route, /lede=\{token \|\| fragmentForm \? labels\.body : labels\.missing\}/);
  assert.match(route, /\{token \? \(\s*<OpenInApp/);
  // ACA-2952: the fragment form's button says it in the browser when the fragment has no token.
  assert.match(route, /<JoinOpen\s+missing=\{labels\.missing\}/);
  // The magic-link page has the same state for a missing or malformed token (read in the browser).
  const magic = read(WEB, "src", "components", "auth", "magic-link-route.tsx");
  assert.match(magic, /<MagicLinkOpen\s+missing=\{labels\.missing\}/);
});

test("one invite host in every environment: the app's origin is the origin the invite emails use (11.21)", () => {
  // The services' `siteUrl` per environment (services/platform/service-kit/env-config.ts) and the app's own copy
  // (apps/academorix/mobile/src/functions/site-url.function.ts) must name the same site for production and staging, or a link the
  // app shares would open a different host than the one the invite email (and the universal-link
  // claim) uses.
  const services = read(
    WEB,
    "..",
    "..",
    "..",
    "services",
    "platform",
    "service-kit",
    "env-config.ts",
  );
  const mobile = read(WEB, "..", "mobile", "src", "functions", "site-url.function.ts");
  for (const origin of ["https://academorix.com", "https://staging.academorix.com"]) {
    assert.ok(services.includes(`siteUrl: "${origin}"`), `services name ${origin}`);
    assert.ok(mobile.includes(`"${origin}"`), `the app names ${origin}`);
  }
  // The app's staging and production answers are picked by APP_ENV, in that order.
  assert.match(
    mobile,
    /APP_ENV === "production"\s*\?\s*"https:\/\/academorix\.com"\s*:\s*APP_ENV === "staging"\s*\?\s*"https:\/\/staging\.academorix\.com"/,
  );
  // The share sheet and the referral link mint join links through that one origin, never the console's.
  const share = read(WEB, "..", "mobile", "src", "app", "share-academy.tsx");
  assert.match(share, /siteUrl\(`\/join\/\$\{tenant\.slug\}`\)/);
  const referral = read(WEB, "..", "mobile", "src", "functions", "referral.function.ts");
  assert.match(referral, /siteUrl\(`\/join\//);
  // The invite email builds the same path on the services' site origin.
  const invites = read(
    WEB,
    "..",
    "..",
    "..",
    "services",
    "academorix",
    "people",
    "src",
    "modules",
    "family_invites",
    "actions",
    "invites.action.ts",
  );
  assert.match(invites, /joinLink\(envConfig\(\)\.siteUrl, token, await appLinksInFragment\(\)\)/);
});

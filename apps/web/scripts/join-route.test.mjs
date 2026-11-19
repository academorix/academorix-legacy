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

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..", "app");
const WEB = join(APP, "..");
const LOCALE_DIR = join(APP, "[locale]");
const read = (...p) => readFileSync(join(...p), "utf8");

test("/join/[token] is a generic, noindex page that never looks the token up", () => {
  const page = read(LOCALE_DIR, "join", "[token]", "page.tsx");
  assert.match(page, /joinRoute\(\)/);
  assert.match(page, /dynamicParams = true/);
  const route = read(WEB, "components", "join", "join-route.tsx");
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
  const route = read(WEB, "components", "join", "join-route.tsx");
  assert.match(route, /normalizeReferralCode\(/);
  assert.match(route, /kind === "join" \? \(await searchParams\)\?\.ref/);
  assert.match(route, /\?ref=\$\{ref\}/);
  // The meta tags stay generic: the code never reaches a preview.
  const meta = route.slice(route.indexOf("generateMetadata"), route.indexOf("async Page"));
  assert.equal(/\bref\b|searchParams/.test(meta), false);
  const block = route.slice(route.indexOf("const REFERRAL"));
  for (const l of ["en", "ar", "ru"]) assert.match(block, new RegExp(`\\n  ${l}: \\{`));
  // The app's share sheet mints the same link.
  const lib = read(WEB, "..", "mobile", "lib", "referral.ts");
  assert.match(lib, /siteUrl\(`\/join\/\$\{encodeURIComponent\(slug\)\}\?ref=/);
});

test("/join/[token] card is the generic download card", () => {
  const og = read(LOCALE_DIR, "join", "[token]", "opengraph-image.tsx");
  assert.match(og, /pageOgImage\("download"\)/);
});

test("labels exist for every kind and locale", () => {
  const route = read(WEB, "components", "join", "join-route.tsx");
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
  const pay = read(WEB, "components", "pay", "pay-route.tsx");
  assert.match(pay, /joinRoute\("pay"\)/);
  // The invoice id is handed over before any pay-link lookup.
  const page = pay.slice(pay.indexOf("async Page"));
  assert.ok(page.indexOf('startsWith("inv_")') < page.indexOf("resolvePayLink("));
});

test("pay and sign e-mails link the site host the app claims, not the console", () => {
  const core = read(WEB, "..", "..", "services", "platform", "notifications", "core.ts");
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
  const invites = read(WEB, "..", "..", "services", "academy", "people", "invites.ts");
  assert.match(invites, /envConfig\(\)\.siteUrl\}\/join\//);
  const share = read(WEB, "..", "mobile", "app", "share-academy.tsx");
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

test("site metadata carries the Smart App Banner for the shipped App Store app (11.6)", () => {
  const seo = read(WEB, "lib", "marketing", "seo.ts");
  const eas = JSON.parse(read(WEB, "..", "mobile", "eas.json"));
  const id = eas.submit.production.ios.ascAppId;
  assert.match(seo, new RegExp(`APP_STORE_ID = "${id}"`));
  assert.match(seo, /itunes: \{ appId: APP_STORE_ID \}/);
});

test("a link without a usable token says it is incomplete, in every kind and language", () => {
  const route = read(WEB, "components", "join", "join-route.tsx");
  const table = route.slice(route.indexOf("const LABELS"), route.indexOf("// Invite tokens"));
  // Nine `missing` lines (three kinds, three languages), each in its own script.
  const lines = [...table.matchAll(/\n      missing: "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(lines.length, 9);
  assert.equal(lines.filter((l) => /[؀-ۿ]{3,}/.test(l)).length, 3);
  assert.equal(lines.filter((l) => /[Ѐ-ӿ]{3,}/.test(l)).length, 3);
  // The page says it in place of the lede; the app button is not drawn without a token.
  assert.match(route, /lede=\{token \? labels\.body : labels\.missing\}/);
  assert.match(route, /\{token \? \(\s*<OpenInApp/);
  // The magic-link page has the same state for a missing or malformed token.
  const magic = read(WEB, "components", "auth", "magic-link-route.tsx");
  assert.match(magic, /lede=\{token \? labels\.body : labels\.missing\}/);
});

test("the token pages (join, sign, magic link, share) are drawn in the plain public shell, like pay (owner item 22)", () => {
  for (const f of [
    ["components", "join", "join-route.tsx"],
    ["components", "auth", "magic-link-route.tsx"],
    ["components", "share", "share-route.tsx"],
    ["components", "pay", "pay-route.tsx"],
  ]) {
    const src = read(WEB, ...f);
    assert.match(
      src,
      /import \{ PlainShell \} from "@\/components\/land\/shell\/plain-shell";/,
      f.join("/"),
    );
    assert.match(src, /<PlainShell \/>/, `${f.join("/")} renders the marker`);
  }
});

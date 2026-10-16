/**
 * Backlog 11.2: academy (family) invites are `${siteUrl}/join/<token>` and `/join/*` is claimed
 * for universal links (app/.well-known/apple-app-site-association). On the web it must stay a
 * personal-data-free page: there is no `join` route, so the path falls to the catch-all, which
 * is `notFound()` (Next sends `noindex` for it) inside the locale layout, whose metadata is the
 * generic brand title and description from `siteMetadata(locale)`.
 * A real `/join/[token]` page would need its own test proving og:* and robots stay generic.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..", "app");
const LOCALE_DIR = join(APP, "[locale]");

function* dirs(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (!statSync(path).isDirectory()) continue;
    yield name;
    yield* dirs(path);
  }
}

test("no route claims /join: it falls through to the catch-all 404", () => {
  assert.equal(
    [...dirs(APP)].some((n) => /^\[?join\b/.test(n)),
    false,
  );
  const missing = readFileSync(join(LOCALE_DIR, "[...missing]", "page.tsx"), "utf8");
  assert.match(missing, /notFound\(\)/);
  assert.equal(/generateMetadata/.test(missing), false);
});

test("the locale layout metadata is the generic brand card, from the locale alone", () => {
  const layout = readFileSync(join(LOCALE_DIR, "layout.tsx"), "utf8");
  assert.match(layout, /return siteMetadata\(locale\)/);
  assert.match(layout, /generateMetadata\(\{ params \}: Pick<Props, "params">\)/);
});

test("site metadata carries the Smart App Banner for the shipped App Store app (11.6)", () => {
  const seo = readFileSync(join(APP, "..", "lib", "marketing", "seo.ts"), "utf8");
  const eas = JSON.parse(readFileSync(join(APP, "..", "..", "mobile", "eas.json"), "utf8"));
  const id = eas.submit.production.ios.ascAppId;
  assert.match(seo, new RegExp(`APP_STORE_ID = "${id}"`));
  assert.match(seo, /itunes: \{ appId: APP_STORE_ID \}/);
});

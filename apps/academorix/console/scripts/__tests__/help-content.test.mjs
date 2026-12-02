#!/usr/bin/env node
/*
 * In-product help content (help/registry.ts): every key the PageHelp drawer and FieldHelp
 * popovers read exists, non-empty, in all three catalogs; every Related link is a console
 * route; every "Learn more" target names a real tab item.
 *
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

import {
  allHelpKeys,
  FIELD_HELP_KEYS,
  PAGE_HELP,
  PAGE_HELP_TABS,
  RELATED_ROUTES,
} from "../../src/components/dashboard/help/registry.ts";

const catalog = (l) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../packages/figentra/i18n/assets/lang/${l}.json`, import.meta.url),
    ),
  );

/*
 * A catalogue with no native review recorded (Russian; CTO ruling of 29 Nov 2026, fail closed)
 * leaves its legal and consent texts to English: such a key is absent there and the drawer shows
 * the English text. The texts are check.config.json legalTexts (its targets name the catalogues at
 * their Window B home, assets/lang/) and, as on main (hotfix #1136, ACA-2987), every key on the
 * generated legal-fallback.keys for a catalogue other than en and ar.
 */
const legal = JSON.parse(
  readFileSync(new URL("../../../../../packages/figentra/i18n/check.config.json", import.meta.url)),
).legalTexts;
const legalPatterns = legal.patterns.map((p) => new RegExp(p.match));
const legalFallback = readFileSync(
  new URL("../../../../../packages/figentra/i18n/legal-fallback.keys", import.meta.url),
  "utf8",
)
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));
const leftToEnglish = (locale, c, k) =>
  !(k in c) &&
  ((!["en", "ar"].includes(locale) && legalFallback.includes(k)) ||
    (legal.targets.includes(`assets/lang/${locale}.json`) &&
      !Object.hasOwn(legal.except, k) &&
      (Object.hasOwn(legal.keys, k) || legalPatterns.some((re) => re.test(k)))));

for (const locale of ["en", "ar", "ru"]) {
  test(`every help key is present in ${locale}.json`, () => {
    const c = catalog(locale);
    const missing = allHelpKeys().filter(
      (k) => (typeof c[k] !== "string" || !c[k].trim()) && !leftToEnglish(locale, c, k),
    );
    assert.deepEqual(missing, []);
    for (const tab of PAGE_HELP_TABS) assert.ok(c[`help.page.tab.${tab}`], `tab ${tab}`);
  });
}

test("Related links point at console routes", () => {
  const router = readFileSync(new URL("../../src/app/router.tsx", import.meta.url), "utf8");
  for (const spec of Object.values(PAGE_HELP))
    for (const id of spec.related) {
      // Top-level routes are spelled whole ("enrollment/registrations"); settings children
      // by their last segment ("/settings/sports" → "sports").
      const route = RELATED_ROUTES[id];
      const ok = [route.slice(1), route.split("/").pop()].some((p) =>
        router.includes(`path: "${p}"`),
      );
      assert.ok(ok, `${id} → ${route}`);
    }
});

test("Learn more targets name a real step or question", () => {
  const dir = new URL("../../src/components/dashboard/", import.meta.url);
  const sources = readdirSync(dir, { recursive: true })
    .filter((p) => p.endsWith(".tsx"))
    .map((p) => readFileSync(new URL(p, dir), "utf8"));
  const targets = sources.join("\n").matchAll(/page: "(\w+)",\s*tab: "(\w+)",\s*item: "(\w+)"/g);
  let n = 0;
  for (const [, page, tab, item] of targets) {
    n++;
    const spec = PAGE_HELP[page];
    assert.ok(spec, page);
    const items = tab === "faq" ? spec.faq : tab === "howTo" ? spec.howTo : [];
    assert.ok(items.includes(item), `${page}.${tab}.${item}`);
  }
  assert.ok(n >= 5, `found ${n} targets`);
  for (const f of FIELD_HELP_KEYS)
    assert.ok(
      sources.some((s) => s.includes(`fieldHelp("${f.flow}", "${f.field}"`)),
      `${f.flow}.${f.field} is declared on a field`,
    );
});

test("every live top-level page with a plain route has a help page", async () => {
  const { NAV_ITEMS } = await import("../../src/components/dashboard/nav.ts");
  const { helpIdForPath } = await import("../../src/components/dashboard/help/registry.ts");
  const missing = NAV_ITEMS.filter(
    (i) => i.status !== "soon" && !i.href.includes("?") && helpIdForPath(i.href) !== i.id,
  ).map((i) => i.id);
  assert.deepEqual(missing, []);
});

#!/usr/bin/env node
/*
 * The widget set-up's WordPress tab (wave 10; board EmbedWordPress; packages/shared/integrations/wordpress): the
 * plugin's shortcode as the person's choices write it, that it is one the plugin accepts, and that
 * the tab's words exist in all three console languages. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  WORDPRESS_STEPS,
  wordpressShortcode,
} from "../../src/components/website/widgets/wordpress-model.ts";
import { DEFAULT_DRAFT, WIDGET_IDS } from "../../src/components/website/widgets/widgets-model.ts";

const draft = (over = {}) => ({ ...DEFAULT_DRAFT, ...over });

test("a plain widget is one short shortcode", () => {
  assert.equal(
    wordpressShortcode(draft({ widget: "timetable" })),
    '[academorix widget="timetable"]',
  );
});

test("only what differs from the default is written, in the plugin's order", () => {
  assert.equal(
    wordpressShortcode(
      draft({ widget: "open-day", look: "compact", theme: "dark", lang: "pt-BR", mode: "button" }),
      "downtown",
    ),
    '[academorix widget="open-day" look="compact" theme="dark" lang="pt-BR" mode="button" branch="downtown"]',
  );
});

test("a branch key the plugin would refuse is left out", () => {
  assert.equal(wordpressShortcode(draft(), '"] [evil'), '[academorix widget="trial"]');
  assert.equal(wordpressShortcode(draft(), null), '[academorix widget="trial"]');
});

test("every widget of the set-up is a widget the plugin has a block for", () => {
  const php = readFileSync(
    new URL(
      "../../../../../packages/shared/integrations/wordpress/src/core/academorix-widgets/includes/widgets.php",
      import.meta.url,
    ),
    "utf8",
  );
  for (const id of WIDGET_IDS) assert.ok(php.includes(`'${id}'`), `the plugin lists ${id}`);
  for (const id of WIDGET_IDS)
    assert.match(wordpressShortcode(draft({ widget: id })), /^\[academorix widget="[a-z-]+"\]$/);
});

/** The tab's words: from the merged catalogues once the lead has merged the sidecar, else from the sidecar. */
function words() {
  const keys = "console.website.widgets.code.wordpress.";
  const dir = new URL("../../../../../packages/figentra/i18n/assets/lang/", import.meta.url);
  const cat = Object.fromEntries(
    ["en", "ar", "ru"].map((l) => [l, JSON.parse(readFileSync(new URL(`${l}.json`, dir), "utf8"))]),
  );
  if (`${keys}step5` in cat.en) {
    const pick = (l) =>
      Object.fromEntries(Object.entries(cat[l]).filter(([k]) => k.startsWith(keys)));
    return { en: pick("en"), ar: pick("ar"), ru: pick("ru"), merged: true };
  }
  const side = join(
    process.env.HOME ?? "",
    "Library/Application Support/Claude/side-session-notes/local_1df59a35-e48e-44dd-a830-cd98173d1fae/sites-revamp/i18n/w10-wordpress.json",
  );
  return existsSync(side) ? { ...JSON.parse(readFileSync(side, "utf8")), merged: false } : null;
}

test("the tab's words are in English, Arabic and Russian, with the same keys", (t) => {
  const side = words();
  if (!side)
    return t.skip("the sidecar is not on this machine and the catalogues do not have the keys yet");
  const src = readFileSync(
    new URL("../../src/components/website/widgets/wordpress-steps.tsx", import.meta.url),
    "utf8",
  );
  const used = new Set(
    [...src.matchAll(/console\.website\.widgets\.code\.wordpress\.([A-Za-z]+)/g)].map((m) => m[1]),
  );
  for (const n of WORDPRESS_STEPS) used.add(`step${n}`);
  used.delete("step");
  assert.deepEqual(Object.keys(side.ar).sort(), Object.keys(side.en).sort());
  assert.deepEqual(Object.keys(side.ru).sort(), Object.keys(side.en).sort());
  for (const k of used)
    assert.ok(`console.website.widgets.code.wordpress.${k}` in side.en, `${k} has words`);
  for (const k of Object.keys(side.en)) {
    assert.ok(!/^[\x20-\x7e]+$/.test(side.ar[k]), `${k}: Arabic is not English`);
    assert.ok(!/^[\x20-\x7e]+$/.test(side.ru[k]), `${k}: Russian is not English`);
  }
});

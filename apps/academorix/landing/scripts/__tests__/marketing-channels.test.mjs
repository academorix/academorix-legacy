/**
 * Guardrail (ACA-2970, CTO 1 Dec 2026, landing truth): the Marketing page never names WhatsApp,
 * Meta ads or social posting as a Marketing channel.
 *
 * What is true: a campaign goes by email, push, text and in-app (`MARKETING_CHANNELS`,
 * `@academorix/domain` marketing.ts). WhatsApp marketing is phase 2 and production has no WhatsApp
 * number; the Ads connector (Meta, TikTok) is off sale until it connects something, so the page
 * shows it as Coming; the one social share in the product is Community's, through the academy's own
 * Buffer key, and it is not Marketing. Held here:
 *
 *   1. no string of /product/marketing names WhatsApp, Meta, Facebook, Instagram or TikTok, or says
 *      social or posting, outside a Coming context (a section or figure with `status: "coming"`, a
 *      tile with `coming: true`, the hero's "Coming" group, a figure whose words start "Coming"):
 *      in English, and in every one of the fourteen other languages as the site renders them (the
 *      Arabic and Russian dictionaries, and the twelve on-demand files in `public/i18n`);
 *   2. the page's meta description and hero name the four channels: email, push, text and in-app;
 *   3. the product bar's Marketing topics have no "Social" topic and each one lands on an anchor
 *      of the page;
 *   4. the guard fails on a planted claim (a WhatsApp promotion, a Meta tile, social posting, in
 *      English and in Arabic) and passes a Meta tile marked Coming.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const C = "../../src/constants/marketing/content";
const { DOCS: GROW_DOCS } = await import(`${C}/docs/land/tours-grow.constant.ts`);
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { PRODUCT_BAR_PAGES } = await import("../../src/functions/marketing/product-bar.function.ts");

const PATH = "/product/marketing";
const MARKETING = GROW_DOCS.find((d) => d.path === PATH);
const TWELVE = ["hi", "ur", "bn", "ml", "fil", "fa", "zh-hans", "fr", "es", "pt-br", "de", "tr"];

/** A provider the Marketing page must not offer today, by any of its names. */
const PROVIDER = /whats\s?app|واتس\s?اب|\b(?:meta|facebook|instagram|tiktok)\b/i;
/** Social posting, in the words of English, Arabic and Russian. */
const SOCIAL = {
  en: /\bsocial\b|\bpost(?:s|ed|ing)?\b/i,
  ar: /اجتماعي|منشور|النشر/,
  ru: /соцсет|публикац/i,
};

/** True when this object marks its own words, and everything under it, as Coming. */
const isComing = (o) =>
  o.status === "coming" ||
  o.coming === true ||
  o.label === "Coming" ||
  (typeof o.body === "string" && /^Coming\b/.test(o.body));

/**
 * Every string of `doc` outside a Coming context, with its path. `en` is the English document the
 * translated `doc` came from (the same shape): Coming is read from the English, so a translated
 * "قريباً" counts as Coming like its source.
 */
function served(doc, en = doc, path = "", coming = false, out = []) {
  if (typeof doc === "string") {
    if (!coming) out.push({ path, text: doc });
    return out;
  }
  if (Array.isArray(doc)) {
    doc.forEach((v, i) => served(v, en?.[i], `${path}[${i}]`, coming, out));
    return out;
  }
  if (doc && typeof doc === "object") {
    const here = coming || isComing(en ?? doc);
    for (const [k, v] of Object.entries(doc)) {
      // Ids, keys, types, links and picture files are not words on the page.
      if (
        ["_type", "_key", "_id", "href", "src", "anchor", "id", "icon", "path", "slug"].includes(k)
      )
        continue;
      served(v, en?.[k], path ? `${path}.${k}` : k, here, out);
    }
  }
  return out;
}

/** The claims in one rendering of the page: `[path, text]` for each string that names one. */
function claims(doc, en, lang) {
  const social = SOCIAL[lang] ?? SOCIAL.en;
  return served(doc, en)
    .filter(({ text }) => PROVIDER.test(text) || social.test(text) || SOCIAL.en.test(text))
    .map(({ path, text }) => `${lang} ${path}: ${text}`);
}

const dictionaryOf = (lang) =>
  JSON.parse(readFileSync(resolve(WEB, "public/i18n", `${lang}.json`), "utf8"));

test("the Marketing page exists in the snapshot", () => {
  assert.ok(MARKETING, `no document at ${PATH}`);
});

test("English: no WhatsApp, Meta ads or social posting outside Coming", () => {
  assert.deepEqual(claims(MARKETING, MARKETING, "en"), []);
});

test("Arabic and Russian: no WhatsApp, Meta ads or social posting outside Coming", () => {
  for (const [lang, dict] of [
    ["ar", AR],
    ["ru", RU],
  ])
    assert.deepEqual(claims(translate(MARKETING, dict).value, MARKETING, lang), [], lang);
});

test("the twelve on-demand languages: none either", () => {
  for (const lang of TWELVE) {
    const dict = dictionaryOf(lang);
    assert.deepEqual(claims(translate(MARKETING, dict).value, MARKETING, lang), [], lang);
  }
});

test("the meta description and the hero name email, push, text and in-app", () => {
  const four = "email, push, text and in-app";
  assert.ok(MARKETING.seo.description.includes(four), MARKETING.seo.description);
  const hero = MARKETING.sections.find((s) => s._key === "hero");
  assert.ok(hero.body.includes(four), hero.body);
});

test("the product bar: no Social topic, and every topic lands on the page", () => {
  const bar = PRODUCT_BAR_PAGES.find((p) => p.address === PATH);
  assert.ok(bar, "no product bar for the Marketing page");
  const anchors = new Set();
  (function collect(v) {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") {
      if (typeof v.anchor === "string") anchors.add(v.anchor);
      Object.values(v).forEach(collect);
    }
  })(MARKETING.sections);
  for (const t of bar.topics) {
    assert.doesNotMatch(`${t.label} ${t.id}`, /social/i);
    assert.ok(anchors.has(t.id), `topic ${t.id} has no anchor on ${PATH}`);
  }
});

test("the guard fails on a planted claim and passes a Coming tile", () => {
  const plant = (mutate) => {
    const doc = structuredClone(MARKETING);
    mutate(doc);
    return doc;
  };
  const checklist = (doc) => doc.sections.find((s) => s._type === "moduleChecklist");
  const hero = (doc) => doc.sections.find((s) => s._key === "hero");

  const whatsapp = plant((d) => checklist(d).groups[1].items.push({ text: "WhatsApp promotions" }));
  assert.equal(claims(whatsapp, whatsapp, "en").length, 1);
  const meta = plant((d) => hero(d).works[0].tiles.push({ name: "Meta" }));
  assert.equal(claims(meta, meta, "en").length, 1);
  const posting = plant((d) =>
    checklist(d).groups[3].items.push({ text: "Posting to your social channels from Academorix" }),
  );
  assert.equal(claims(posting, posting, "en").length, 1);
  const arabic = plant((d) => checklist(d).groups[1].items.push({ text: "Plan posts" }));
  const arDict = { strings: { ...AR.strings, "Plan posts": "خطط للمنشورات" }, marks: AR.marks };
  assert.equal(claims(translate(arabic, arDict).value, arabic, "ar").length, 1);

  const coming = plant((d) => hero(d).works[0].tiles.push({ name: "Meta", coming: true }));
  assert.deepEqual(claims(coming, coming, "en"), []);
});

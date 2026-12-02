/**
 * Guardrail (owner ruling, CTO 1 Dec 2026; ACA-2946, ACA-2970): our working week is Monday to
 * Friday, the weekend Saturday and Sunday. Held here:
 *
 *   1. no served string says Sunday to Thursday, Sun to Thu, or a Friday and Saturday weekend: every
 *      snapshot document, the navigation and the site settings, in English and as each of the
 *      fourteen other languages renders them (the Arabic and Russian dictionaries, the twelve
 *      on-demand files in `public/i18n`), with the English, Arabic and Russian forms;
 *   2. no Arabic or Russian dictionary entry says it, used or not;
 *   3. the Contact page draws the week Monday first, Monday to Friday on, Saturday and Sunday off,
 *      and says Monday to Friday in its words;
 *   4. the guard fails on each form, planted.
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
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

const TWELVE = ["hi", "ur", "bn", "ml", "fil", "fa", "zh-hans", "fr", "es", "pt-br", "de", "tr"];

/** The old working week and its Friday and Saturday weekend, in English, Arabic and Russian. */
const OLD_WEEK = [
  /sunday\s+(?:to|through|until|[-–])\s+thursday/i,
  /\bsun\s*[-–]\s*thu\b/i,
  /friday\s+(?:and|to|[-–])\s+saturday/i,
  /\bfri\s*[-–]\s*sat\b/i,
  /الأحد\s*(?:إلى|حتى|[-–])\s*الخميس/,
  /الجمعة\s*(?:و\s*|[-–]\s*)السبت/,
  /воскресень\S*\s+(?:по|до|[-–])\s+четверг/i,
  /пятниц\S*\s+и\s+суббот/i,
];
const sayOldWeek = (s) => OLD_WEEK.some((re) => re.test(s));

const ALL_DOCS = Object.values(LOCAL_DOCS).flat();
const ROOTS = [...ALL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS];

function strings(v, path = "", out = []) {
  if (typeof v === "string") out.push({ path, text: v });
  else if (Array.isArray(v)) v.forEach((x, i) => strings(x, `${path}[${i}]`, out));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) strings(x, path ? `${path}.${k}` : k, out);
  return out;
}

const idOf = (doc) => doc?._id ?? doc?.path ?? doc?._type ?? "?";

function hits(docs, dict, lang) {
  const out = [];
  for (const doc of docs) {
    const shown = dict ? translate(doc, dict).value : doc;
    for (const { path, text } of strings(shown))
      if (sayOldWeek(text)) out.push(`${lang} ${idOf(doc)} ${path}: ${text}`);
  }
  return out;
}

const dictionaryOf = (lang) =>
  JSON.parse(readFileSync(resolve(WEB, "public/i18n", `${lang}.json`), "utf8"));

test("English: no served string says Sunday to Thursday or a Friday and Saturday weekend", () => {
  assert.deepEqual(hits(ROOTS, null, "en"), []);
});

test("Arabic and Russian, as served: none either", () => {
  assert.deepEqual(hits(ROOTS, AR, "ar"), []);
  assert.deepEqual(hits(ROOTS, RU, "ru"), []);
});

test("the twelve on-demand languages, as served: none either", () => {
  for (const lang of TWELVE) assert.deepEqual(hits(ROOTS, dictionaryOf(lang), lang), [], lang);
});

test("no Arabic or Russian dictionary entry says it, used or not", () => {
  for (const [lang, dict] of [
    ["ar", AR],
    ["ru", RU],
  ]) {
    const bad = Object.entries(dict.strings).filter(([en, tr]) => sayOldWeek(en) || sayOldWeek(tr));
    assert.deepEqual(bad, [], lang);
  }
});

test("the Contact page draws Monday to Friday, the weekend Saturday and Sunday", () => {
  const contact = ALL_DOCS.find((d) => d.path === "/contact");
  assert.ok(contact, "no /contact document");
  const weeks = [];
  (function find(v) {
    if (Array.isArray(v)) v.forEach(find);
    else if (v && typeof v === "object") {
      if (v.week) weeks.push(v.week);
      Object.values(v).forEach(find);
    }
  })(contact.sections);
  assert.equal(weeks.length, 1);
  const [week] = weeks;
  assert.deepEqual(
    week.days.map((d) => [d.name, Boolean(d.on)]),
    [
      ["Mon", true],
      ["Tue", true],
      ["Wed", true],
      ["Thu", true],
      ["Fri", true],
      ["Sat", false],
      ["Sun", false],
    ],
  );
  assert.match(week.label, /Monday to Friday/);
  const hero = contact.sections.find((s) => s._type === "contactHero");
  assert.match(hero.reply, /Monday to Friday/);
});

test("the guard fails on each form, planted", () => {
  for (const s of [
    "We reply within one working day, Sunday to Thursday",
    "Open Sun–Thu",
    "Closed Friday and Saturday",
    "نردّ خلال يوم عمل واحد، من الأحد إلى الخميس",
    "عطلة نهاية الأسبوع الجمعة والسبت",
    "Рабочие дни: с воскресенья по четверг",
    "Выходные: пятница и суббота",
  ]) {
    const doc = { _id: "plant", _type: "page", sections: [{ _type: "x", body: s }] };
    assert.equal(hits([doc], null, "plant").length, 1, s);
  }
  assert.equal(hits([{ _id: "ok", body: "Monday to Friday" }], null, "ok").length, 0);
});

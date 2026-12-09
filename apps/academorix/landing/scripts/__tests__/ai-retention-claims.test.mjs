/**
 * Guardrail (ACA-2892, CTO 30 Nov 2026): the public trust and help content never says an AI
 * provider stores or keeps nothing. Anthropic declined zero data retention on 30 Nov 2026, so the
 * Claude API keeps requests for its standard retention period; Amazon Bedrock (the default) does not
 * pass a request to the company that makes the model, which is not the same as "nothing is stored".
 * Held here, in English, Arabic and Russian:
 *
 *   1. the website snapshot (every document, as English) and the Arabic and Russian dictionaries
 *      carry no provider no-retention line ("nothing is stored there", "keeps nothing",
 *      "Processed, not stored", "does not keep it" and their ar / ru drafts);
 *   2. no entry of the fourteen `public/i18n` JSON dictionaries does either, judged by its English
 *      key and, for Arabic and Russian, by its translation too;
 *   3. the Help Centre articles (apps/academorix/docs/src/content/docs, English and Arabic) and the assistant's
 *      help corpora (services/academorix/assistant/src/modules/assistant/generated) say it nowhere;
 *   4. the approved lines are there, and no line names a number of days next to a provider.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ROOT = resolve(WEB, "../../..");
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS } = await import(`${C}/local.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

/** Arabic without its vowel marks, shadda and tatweel, and without Markdown bold, so a mark never hides a match. */
const plainAr = (s) => s.replace(/[ً-ْٰـ]/g, "").replace(/\*\*/g, "");
const plain = (s) => s.replace(/\*\*/g, "").replace(/\s+/g, " ");

/** A provider no-retention promise, per language (the last test proves each old line is caught). */
const PROMISES = {
  en: [
    /nothing is stored there/i,
    /\bkeeps nothing\b/i,
    /Processed, not stored/i,
    /\bdoes not keep it\b/i,
    /\b(provider|model|Anthropic|Claude API|Bedrock)\b[^.;]{0,80}\b(stores|keeps|retains) nothing\b/i,
    /\b(provider|Anthropic|Claude API|Bedrock)\b[^.;]{0,60}\b(does not|doesn't|never) (keep|store|retain)s? (it|them|the request|requests|anything)\b/i,
    // No number of days next to a provider (CTO rule): its retention period is never counted here.
    /\b(provider|Anthropic|Claude API|Bedrock)\b[^.;]{0,120}\b\d+\s*(-\s*)?days?\b/i,
  ],
  ar: [
    /لا يخزن هناك شيء/,
    /لا يحتفظ بشيء/,
    /تعالج ولا تخزن/,
    /المزود الطلب ولا يحتفظ به/,
    /(Anthropic|Claude API|Bedrock|المزود)[^.؛]{0,120}[0-9٠-٩]+\s*(يوما|يوم|أيام)/,
  ],
  ru: [
    /там ничего не сохраняется/i,
    /(модель|провайдер|поставщик|Anthropic|Claude API|Bedrock)[^.;]{0,80}ничего не (сохраняет|хранит)/i,
    /Обрабатывается, но не хранится/i,
    /(Anthropic|Claude API|Bedrock|провайдер|поставщик)[^.;]{0,120}\d+\s*(дн|день)/i,
  ],
};

const hits = (lang, text) => {
  const t = lang === "ar" ? plainAr(plain(text)) : plain(text);
  return PROMISES[lang].filter((re) => re.test(t)).map(String);
};

const strings = (dict) => Object.entries(dict.strings ?? dict);

/** Every string in a value (each one judged alone, so no match runs across two fields). */
function leaves(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) for (const x of v) leaves(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) leaves(x, out);
  return out;
}

test("the website snapshot (English) promises no provider no-retention", () => {
  const bad = leaves(LOCAL_DOCS).filter((s) => hits("en", s).length);
  assert.deepEqual(bad, []);
});

for (const [lang, dict] of [
  ["ar", AR],
  ["ru", RU],
]) {
  test(`${lang}: no dictionary entry promises provider no-retention (English or translation)`, () => {
    const bad = strings(dict)
      .filter(([en, tr]) => hits("en", en).length || hits(lang, String(tr)).length)
      .map(([en]) => en.slice(0, 120));
    assert.deepEqual(bad, []);
  });
}

test("no public/i18n dictionary entry promises provider no-retention", () => {
  const dir = join(WEB, "public", "i18n");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 14, `expected the fourteen dictionaries, found ${files.length}`);
  const bad = [];
  for (const f of files) {
    const lang = f.replace(/\.json$/, "");
    for (const [en, tr] of Object.entries(JSON.parse(readFileSync(join(dir, f), "utf8")).strings)) {
      const byTranslation = lang === "ar" || lang === "ru" ? hits(lang, String(tr)) : [];
      if (hits("en", en).length || byTranslation.length) bad.push(`${f}: ${en.slice(0, 100)}`);
    }
  }
  assert.deepEqual(bad, []);
});

/** Every .mdx under a folder. */
function mdx(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...mdx(p));
    else if (name.endsWith(".mdx")) out.push(p);
  }
  return out;
}

test("the Help Centre articles promise no provider no-retention (English and Arabic)", () => {
  const bad = [];
  for (const p of mdx(join(ROOT, "apps", "academorix", "docs", "src", "content", "docs"))) {
    const text = readFileSync(p, "utf8");
    const lang = p.endsWith(".ar.mdx") ? "ar" : p.endsWith(".ru.mdx") ? "ru" : "en";
    for (const h of hits(lang, text)) bad.push(`${p.slice(ROOT.length + 1)}: ${h}`);
  }
  assert.deepEqual(bad, []);
});

test("the assistant's help corpora promise no provider no-retention", () => {
  const dir = join(
    ROOT,
    "services",
    "academorix",
    "assistant",
    "src",
    "modules",
    "assistant",
    "generated",
  );
  const bad = [];
  for (const f of ["help-corpus.ts", "public-help-corpus.ts"]) {
    const text = readFileSync(join(dir, f), "utf8").replace(/\\n/g, " ");
    for (const lang of ["en", "ar", "ru"]) for (const h of hits(lang, text)) bad.push(`${f}: ${h}`);
  }
  assert.deepEqual(bad, []);
});

/** The approved wording (CTO, 30 Nov 2026), where it must appear. */
const APPROVED = [
  {
    file: "apps/academorix/landing/src/constants/marketing/content/docs/land/trust.constant.ts",
    lines: [
      "The answer comes back; Anthropic keeps the request for its standard retention period.",
      "Processed in the EU or the US",
      "The model reads the facts it needs. Amazon Bedrock doesn't pass them to the model maker; the Claude API keeps requests for its standard retention period.",
    ],
  },
  {
    file: "apps/academorix/docs/src/content/docs/start/privacy/ai.mdx",
    lines: [
      "Amazon Bedrock, the default, does not pass the request to the company that makes the model.",
      "If your academy chooses the Claude API, Anthropic keeps requests for its standard retention period.",
      "Requests are not used to train AI models by Anthropic or Amazon.",
    ],
  },
  {
    file: "apps/academorix/docs/src/content/docs/start/privacy/where-data-is-stored.mdx",
    lines: [
      "United States or the EU (Sweden). How long the provider keeps a request is explained in [AI features and your data](/start/privacy/ai).",
    ],
  },
];

test("the approved lines are in place and name no number of days", () => {
  for (const { file, lines } of APPROVED) {
    const text = plain(readFileSync(join(ROOT, file), "utf8"));
    for (const line of lines) {
      assert.ok(text.includes(line), `${file} lacks: ${line}`);
      assert.doesNotMatch(line, /\d/, `${file}: a number in "${line}"`);
    }
  }
  // Bedrock's line is never strengthened to "nothing is stored" (CTO rule).
  const ai = plain(readFileSync(join(ROOT, APPROVED[1].file), "utf8"));
  assert.doesNotMatch(ai, /Bedrock[^.]{0,80}(nothing is stored|stores nothing|keeps nothing)/i);
});

test("the provider retention lines name no number of days, in any language", () => {
  const retention =
    /(standard retention period|стандартного срока хранения|مدة الاحتفاظ المعتادة|durée de conservation standard|periodo de conservación estándar|período de retenção padrão|üblichen Aufbewahrungszeitraum|standart saklama süresi|मानक अवधि|معیاری مدتِ محفوظ کاری|নিয়মিত সংরক্ষণকাল|സാധാരണ സൂക്ഷിപ്പുകാലം|karaniwang panahon ng pagtatago|دورهٔ نگهداری استاندارد|标准保留期)/;
  const dir = join(WEB, "public", "i18n");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")))
    for (const [en, tr] of Object.entries(JSON.parse(readFileSync(join(dir, f), "utf8")).strings))
      if (retention.test(en) || retention.test(String(tr))) {
        assert.doesNotMatch(String(tr), /\d|[٠-٩۰-۹०-९০-৯൦-൯]/, `${f}: a number in "${tr}"`);
        assert.doesNotMatch(en, /\d/, `${f}: a number in "${en}"`);
      }
});

test("the patterns catch the old lines (mutation check: each old line is a hit)", () => {
  const OLD = {
    en: [
      "The answer comes back and nothing is stored there.",
      "Processed, not stored",
      "The model reads the facts it needs in the US or EU, and keeps nothing.",
      "The provider processes the request and **does not keep it**, and it is **not used to train AI models**.",
      "Qatar. Nothing is stored there.",
      "If your academy chooses the Claude API, Anthropic keeps requests for 30 days.",
    ],
    ar: [
      "تعود الإجابة ولا يخزن هناك شيء.",
      "تعالج ولا تخزن",
      "يقرأ النموذج الوقائع التي يحتاجها في الولايات المتحدة أو الاتحاد الأوروبي، ولا يحتفظ بشيء.",
      "يعالج المزوّد الطلب و**لا يحتفظ به**",
      "قطر. ولا يُخزَّن هناك شيء.",
      "تحتفظ Anthropic بالطلبات 30 يوما.",
    ],
    ru: [
      "Ответ возвращается, и там ничего не сохраняется.",
      "Обрабатывается, но не хранится",
      "Модель читает нужные ей факты в США или ЕС и ничего не сохраняет.",
      "Anthropic хранит запросы 30 дней.",
    ],
  };
  for (const [lang, lines] of Object.entries(OLD))
    for (const line of lines) assert.ok(hits(lang, line).length > 0, `${lang} not caught: ${line}`);
});

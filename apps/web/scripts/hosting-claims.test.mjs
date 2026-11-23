/**
 * Guardrail (ACA-2108): the website never says academy data is stored in the UAE. Academy data is
 * hosted on Google Cloud in Doha, Qatar (DPA v1.0 §8); AWS in the UAE is a planned move. Held here,
 * in English, Arabic and Russian:
 *
 *   1. no string of the snapshot (every document, the navigation, the site settings), as English or
 *      drafted into Arabic and Russian by their dictionaries, claims storage in the UAE;
 *   2. no Arabic or Russian dictionary entry, used or not, claims it (a dead entry is removed, not kept);
 *   3. nothing that says "stored" or "hosted" sits next to a UAE flag (`flag` / `country` "ae");
 *   4. the landing's components, the share pictures' words and the product bar say it nowhere, and
 *      the residency line, the founding benefit and the demo privacy line draw the Qatar flag.
 *
 * Allowed, each by its words with a reason (`ALLOW`): the UAE's WPS, VAT, TRN, UAE PASS and "UAE
 * time", and the alt text of console screenshots that still show the UAE region (retaken once the
 * console says Doha; not blocking per the Head of Engineering). Generated live shots
 * (`lib/marketing/live-shots/generated`) are screenshots too and are not scanned.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const C = "../lib/marketing/content";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { translate } = await import(`${C}/translate.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

/** A storage claim, and the words that make a match about Doha or the planned move instead. */
const CLAIMS = [
  {
    re: /(stored|kept|hosted|stay|stays|backed up|analysed|keeps|lives|store them)[^.;]{0,60}\b(in|inside) the (UAE|United Arab Emirates)\b/i,
    not: /Doha|Qatar|planned|move/i,
  },
  { re: /Stored in the UAE|UAE hosting|Hosting region: UAE/i, not: null },
  {
    re: /(مخزن|مخزّن|محفوظ|تُخزَّن|تخزن|يُحفظ|تُحفظ|نخزّن|يخزن|تبقى|يبقى|يُحلَّل|تُنسخ|مستضاف|تُستضاف)[^.؛]{0,50}(في الإمارات|داخل الإمارات)/,
    not: /الدوحة|قطر|مخطّط|نقل/,
  },
  {
    re: /(хран|остаю|остаёт|анализир|резервн|размещ)[^.;]{0,50}(в ОАЭ|в Объединённых Арабских Эмиратах)/i,
    not: /Дох|Катар|планир|перен/i,
  },
];

/** Words that mention the UAE for another reason: [pattern, reason]. */
const ALLOW = [
  [/\bWPS\b|ВПС|نظام حماية الأجور/, "WPS is the UAE wage protection system (payroll), not hosting"],
  [/\bVAT\b|\bTRN\b|НДС|ضريبة القيمة المضافة/, "VAT and TRN are UAE tax terms, not hosting"],
  [/UAE PASS/, "UAE PASS is the national sign-in, not hosting"],
  [/UAE time|بتوقيت الإمارات|по времени ОАЭ/, "a time zone, not hosting"],
  [
    /checked today/,
    "alt text of a console screenshot that still shows the UAE region; retaken once the console says Doha (screenshots are not blocking)",
  ],
];

/** Paths whose words describe a screenshot rather than make a claim: [pattern, reason]. */
const ALLOW_PATHS = [
  [
    /^page-(data-residency|enterprise|trust|security)\..*\.alt$/,
    "alt text of a console screenshot that still shows the UAE region; retaken once the console says Doha (screenshots are not blocking)",
  ],
];

const claimOf = (text, path = "") => {
  if (ALLOW.some(([re]) => re.test(text))) return null;
  if (ALLOW_PATHS.some(([re]) => re.test(path))) return null;
  for (const { re, not } of CLAIMS) {
    const m = text.match(re);
    if (m && !(not && not.test(text))) return m[0];
  }
  return null;
};

function walk(value, path, visit) {
  if (typeof value === "string") return visit(value, path);
  if (Array.isArray(value)) return value.forEach((v, i) => walk(v, `${path}[${i}]`, visit));
  if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k, visit);
}

const snapshot = () => [
  ...Object.values(LOCAL_DOCS)
    .flat()
    .map((d) => [`${d._type}-${d.slug}`, d]),
  ["navigation", LOCAL_NAVIGATION],
  ["siteSettings", LOCAL_SITE_SETTINGS],
];
const LOCALES = { en: null, ar: AR, ru: RU };

for (const [locale, dict] of Object.entries(LOCALES)) {
  test(`${locale}: no page, menu or setting claims storage in the UAE`, () => {
    const found = [];
    for (const [id, doc] of snapshot()) {
      const value = dict ? translate(doc, dict).value : doc;
      walk(value, id, (text, path) => {
        const c = claimOf(text, path);
        if (c) found.push(`${path}: "${c}"`);
      });
    }
    assert.deepEqual(found, []);
  });

  test(`${locale}: nothing stored or hosted sits next to a UAE flag`, () => {
    const found = [];
    const STORED = /stored|hosted|kept|stays|مخزن|محفوظ|مستضاف|хран|размещ/i;
    const PLANNED = /planned|مخطّط|планир/i;
    for (const [id, doc] of snapshot()) {
      const value = dict ? translate(doc, dict).value : doc;
      const visit = (v, path) => {
        if (Array.isArray(v)) return v.forEach((x, i) => visit(x, `${path}[${i}]`));
        if (!v || typeof v !== "object") return;
        const code = String(v.flag ?? v.country ?? "").toLowerCase();
        if (code === "ae")
          for (const [k, s] of Object.entries(v))
            // the planned AWS UAE region (Annex C) carries the UAE flag with "planned" in its words
            if (typeof s === "string" && STORED.test(s) && !PLANNED.test(s))
              found.push(`${path}.${k}: "${s}"`);
        for (const [k, x] of Object.entries(v)) visit(x, `${path}.${k}`);
      };
      visit(value, id);
    }
    assert.deepEqual(found, []);
  });
}

test("no Arabic or Russian dictionary entry claims storage in the UAE, used or not", () => {
  const found = [];
  for (const [locale, dict] of [
    ["ar", AR],
    ["ru", RU],
  ])
    for (const [en, tr] of Object.entries(dict.strings)) {
      if (ALLOW.some(([re]) => re.test(en))) continue;
      const c = claimOf(en) ?? claimOf(tr);
      if (c) found.push(`${locale}: "${en.slice(0, 80)}" (${c})`);
    }
  assert.deepEqual(found, []);
});

const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });

test("the landing's components, share pictures and product bar claim it nowhere", () => {
  const found = [];
  for (const file of [
    ...files(join(WEB, "components/land")),
    join(WEB, "lib/marketing/og/words.ts"),
    join(WEB, "lib/marketing/product-bar.ts"),
  ])
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        const c = claimOf(line);
        if (c) found.push(`${file.slice(WEB.length + 1)}:${i + 1}: "${c}"`);
      });
  assert.deepEqual(found, []);
});

test("the residency line, the founding benefit and the demo privacy line draw the Qatar flag", () => {
  for (const file of [
    "components/land/shell/footer.tsx",
    "components/land/sections/founding/benefits.tsx",
    "components/land/sections/founding/apply-form.tsx",
    "components/land/sections/demo/form.tsx",
  ]) {
    const src = readFileSync(join(WEB, file), "utf8");
    assert.match(src, /<QA\b/, file);
    assert.doesNotMatch(src, /<AE\b/, file);
  }
  assert.equal(LOCAL_SITE_SETTINGS.land.hostingFlag, "Flag of Qatar");
  assert.equal(LOCAL_SITE_SETTINGS.land.uaeFlag, undefined);
});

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
 * Allowed, each by its words with a reason (`ALLOW`), and nothing else: the UAE's VAT and TRN (tax)
 * and UAE PASS (sign-in). No path is exempt: a screenshot's alt text is held like any other string.
 * Generated live shots (`lib/marketing/live-shots/generated`) are not scanned.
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
  // A screenshot's words are claims too: backups, files or records "in the UAE", "Your region: UAE",
  // and apps "outside the UAE" (the console's switch is about the hosting region).
  {
    re: /\b(backups?|files)\b[^.;]{0,80}\bin the (UAE|United Arab Emirates)\b|\b(Your|Hosting) region: (the )?(UAE|United Arab Emirates)|outside the (UAE|United Arab Emirates)/i,
    not: /Doha|Qatar|planned|move/i,
  },
  {
    re: /(نسخ احتياطي|النسخ الاحتياطية)[^.؛]{0,80}في الإمارات|منطقتك: الإمارات|خارج الإمارات/,
    not: /الدوحة|قطر|مخطّط|نقل/,
  },
  {
    re: /копии[^.;]{0,80}в ОАЭ|Ваш регион: (ОАЭ|Объединённые Арабские Эмираты)|(вне|за пределами) ОАЭ/i,
    not: /Дох|Катар|планир|перен/i,
  },
];

/** Words that mention the UAE for another reason, and nothing else: [pattern, reason]. */
const ALLOW = [
  [/\bVAT\b|\bTRN\b|НДС|ضريبة القيمة المضافة/, "VAT and TRN are UAE tax terms, not hosting"],
  [/UAE PASS/, "UAE PASS is the national sign-in, not hosting"],
];

const claimOf = (text) => {
  if (ALLOW.some(([re]) => re.test(text))) return null;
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
        const c = claimOf(text);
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

/** The UAE in each language of the twelve JSON dictionaries (and English). */
const UAE_WORDS =
  /UAE|United Arab Emirates|VAE|Vereinigte Arabische|EAU|Émirats|Emiratos|Emirados|BAE|Birleşik Arap|अमीरात|امارات|আমিরাত|എമിറേറ്റ്|യുഎഇ|阿联酋/;
const I18N = join(WEB, "public/i18n");

test("no translation in the twelve JSON languages names the UAE where its English does not", () => {
  const found = [];
  for (const f of readdirSync(I18N).filter((f) => f.endsWith(".json"))) {
    const { strings } = JSON.parse(readFileSync(join(I18N, f), "utf8"));
    for (const [en, tr] of Object.entries(strings))
      if (UAE_WORDS.test(tr) && !/UAE|United Arab Emirates|Emirate/.test(en))
        found.push(`${f}: "${en.slice(0, 80)}"`);
  }
  assert.deepEqual(found, []);
});

const NOT_STATED = "Not stated in our DPA";
const ANNEX_C = readFileSync(join(WEB, "../../docs/legal/v1.0/dpa.en.md"), "utf8")
  .split("## 17. Annex C")[1]
  .split("## 18.")[0];
/** The locations DPA v1.0 Annex C states, by provider (no other provider has one). */
const STATED = {
  "Google Cloud": [/Doha, Qatar region \(me-central1\)/, /Doha, Qatar/],
  "Amazon Web Services": [/planned hosting in its UAE region \(me-central-1\)/, /UAE .*planned/],
  PostHog: [/Hosted in the EU/, /European Union/],
  Anthropic: [/Processed in the United States/, /United States/],
  "Amazon Bedrock": [/Processed in the EU \(Sweden\)/, /Sweden/],
};
/**
 * A location stated beyond Annex C, each with its reason, and nothing else (ACA-2163): Resend keeps
 * account data, logs and API records in the United States whatever the sending region, and sends
 * academy mail from Ireland (eu-west-1), which only chooses where the mail leaves from. Annex C
 * names Resend without a location; the page states the US for storage and never claims EU storage.
 */
const STATED_BEYOND_ANNEX = {
  Resend: /^United States \(email sent from Ireland\)$/,
};
const pageDoc = (slug) => LOCAL_DOCS.page.find((d) => d.slug === slug);
const named = (provider) =>
  ANNEX_C.includes(`- ${provider} — `) || ANNEX_C.includes(`(${provider}) — `);

test("the Trust centre names each sub-processor as Annex C does, with a location only where Annex C states one", () => {
  for (const [provider, [inAnnex]] of Object.entries(STATED))
    assert.match(ANNEX_C.split("\n").find((l) => l.includes(provider)) ?? "", inAnnex, provider);
  const table = pageDoc("trust").sections.find((s) => s._type === "subProcessorTable");
  const rows = table.groups.flatMap((g) => g.rows);
  assert.ok(
    rows.some((r) => r.provider === "Encore Cloud"),
    "Encore Cloud, by its Annex C name",
  );
  for (const r of rows) {
    assert.ok(named(r.provider), `${r.provider}: not named so in Annex C`);
    if (STATED[r.provider]) assert.match(r.location, STATED[r.provider][1], r.provider);
    else if (STATED_BEYOND_ANNEX[r.provider])
      assert.match(r.location, STATED_BEYOND_ANNEX[r.provider], r.provider);
    else {
      assert.equal(r.location, NOT_STATED, r.provider);
      assert.equal(r.country, undefined, r.provider);
    }
  }
  // The hero's helpers carry a flag only for providers whose location Annex C states.
  const hero = pageDoc("trust").sections.find((s) => s._type === "trustHero");
  for (const h of hero.scene.helpers)
    if (h.flag) for (const p of h.providers) assert.ok(STATED[p], `${p} under a flag`);
  // The map places providers only where Annex C does (AI and sub-processor places).
  const residency = pageDoc("trust").sections.find((s) => s._type === "dataResidency");
  for (const pl of residency.map.places.filter((p) => p.kind === "sub"))
    assert.ok(
      STATED[pl.where] || STATED_BEYOND_ANNEX[pl.where],
      `map place ${pl.key}: ${pl.where}`,
    );
  // /trust/data-residency's ledger: a place only for providers Annex C locates.
  const ledger = pageDoc("data-residency").sections.find((s) => s._type === "trustProviders");
  for (const r of ledger.rows)
    if (!r.providers.every((p) => STATED[p])) assert.equal(r.where, NOT_STATED, r.title);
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

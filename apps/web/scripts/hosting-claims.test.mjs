/**
 * Guardrail (ACA-2108): the website never says academy data is stored in the UAE. Academy data is
 * hosted on Google Cloud in Doha, Qatar (DPA v1.0 §8); AWS in the UAE is a planned move. Held here,
 * in English, Arabic and Russian:
 *
 *   1. no string of the snapshot (every document, the navigation, the site settings), as English or
 *      drafted into Arabic and Russian by their dictionaries, claims storage in the UAE;
 *   2. no Arabic or Russian dictionary entry, used or not, claims it (a dead entry is removed, not kept),
 *      and no entry of the fourteen `public/i18n` JSON dictionaries does either, judged by its English
 *      (stored, kept or backed up in the UAE, leaving the UAE, or on AWS me-central-1 today);
 *   3. nothing that says "stored" or "hosted" sits next to a UAE flag (`flag` / `country` "ae"),
 *      and no dictionary entry or served string names a provider other than Google Cloud as where
 *      data is stored, hosted or deployed (`providerHostingClaim`: "Stored here: AWS", Neon's
 *      databases, Encore deploying into AWS);
 *   4. the landing's components, the share pictures' words and the product bar say it nowhere, and
 *      the residency line, the founding benefit and the demo privacy line draw the Qatar flag.
 *
 * Allowed, each by its words with a reason (`ALLOW`), and nothing else: the UAE's VAT and TRN (tax)
 * and UAE PASS (sign-in). No path is exempt: a screenshot's alt text is held like any other string.
 * Every live product screen is held too, as the site draws it (with `kit/live-shot-hosting.ts`, the
 * screens retaken with the corrected console's words, ACA-2137).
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
    // "move" as the planned move, never "Nothing moves" (the data staying put, in the UAE)
    not: /Doha|Qatar|planned|\bmove\b/i,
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
    re: /\b(backups?|files)\b[^.;]{0,80}\bin the (UAE|United Arab Emirates)\b|\b(Your|Hosting) region: (the )?(UAE|United Arab Emirates)|outside the (UAE|United Arab Emirates)|\b(leaves?|leaving) the (UAE|United Arab Emirates)\b|\bservers in the (UAE|United Arab Emirates)\b/i,
    not: /Doha|Qatar|planned|move/i,
  },
  // AWS me-central-1 (the UAE region) named as where records, files or backups are kept today
  {
    re: /\b(stored|hosted|kept|keeps|records|files|backups?)\b[^;]{0,80}\bme-central-1\b|\bme-central-1\b[.:,]?\s*(Records|Files|Backups|Video)\b/i,
    not: /Doha|Qatar|planned|move|intend|opens|opening/i,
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

test("no public/i18n dictionary entry claims storage in the UAE, used or not", () => {
  const found = [];
  const names = readdirSync(I18N).filter((n) => n.endsWith(".json"));
  assert.equal(names.length, 14, "the twelve on-demand languages, Arabic and Russian");
  for (const f of names) {
    const { strings } = JSON.parse(readFileSync(join(I18N, f), "utf8"));
    for (const [en, tr] of Object.entries(strings)) {
      if (ALLOW.some(([re]) => re.test(en))) continue;
      const c = claimOf(en) ?? claimOf(tr);
      if (c) found.push(`${f}: "${en.slice(0, 80)}" (${c})`);
    }
  }
  assert.deepEqual(found, []);
});

test("the storage check catches the dictionaries' old UAE and me-central-1 wording", () => {
  for (const text of [
    "Personal data is stored in the UAE.",
    "Your application reaches our team as a request in our own system, stored in the UAE.",
    "We use these details only to arrange your demo, and store them in the UAE.",
    "No. They sign in with the same account. Nothing moves, and the data stays where it is, in the UAE.",
    "Email addresses and ID numbers are stripped before anything leaves the UAE.",
    "Our own support chat, which runs on our servers in the UAE. Hosted in the EU.",
    "Stored on Amazon Web Services in me-central-1.",
    "AWS me-central-1. Records, files, video and backups.",
    "Records, files, photos, video and backups. AWS me-central-1.",
  ])
    assert.ok(claimOf(text), text);
  for (const text of [
    "Records, files and backups are hosted on Google Cloud in Doha, Qatar.",
    "Amazon Web Services, me-central-1, opening {{opensOn:uae}}",
    "Hosting in Qatar means that academy data is stored outside the UAE.",
    "An invitation you received before the places ran out still works until {date}, UAE time.",
    "Let adults sign in with their UAE PASS.",
    "Built in the UAE",
  ])
    assert.equal(claimOf(text), null, text);
});

/**
 * A provider named as where academy data is kept or deployed (ACA-2623): stored data is on Google
 * Cloud in Doha, Qatar, so a storage, hosting or deploy word beside any other provider (AWS, Neon,
 * Encore Cloud deploying into AWS, Supabase, Vercel …) is false. Judged clause by clause: Google
 * Cloud itself passes, and Encore Cloud passes only where the same clause deploys into Google Cloud.
 */
const NOT_THE_HOST =
  /\b(AWS|Amazon Web Services|Amazon S3|Neon|Encore Cloud|Encore|Amazon Bedrock|Bedrock|Supabase|Vercel|Azure|Heroku|Fly\.io|Railway|DigitalOcean|PlanetScale|Firebase|MongoDB)\b/i;
const HOSTING_WORD =
  /\b(stored|stores?|storing|storage|hosted|hosting|hosts?|deploy|deploys|deployed|deploying|deployment|provision\w*|databases?|backups?|backed up|data cent(re|er)s?|servers?|accounts?)\b/i;
const PROVIDER_HOSTING = new RegExp(
  `${NOT_THE_HOST.source}[^.;]{0,60}?${HOSTING_WORD.source}|${HOSTING_WORD.source}[^.;]{0,60}?${NOT_THE_HOST.source}`,
  "i",
);

/** The provider-hosting words of `text`, or null. */
export function providerHostingClaim(text) {
  for (const clause of text.split(/[.;](?=\s|$)/)) {
    const m = clause.match(PROVIDER_HOSTING);
    if (!m) continue;
    const names = [...clause.matchAll(new RegExp(NOT_THE_HOST.source, "gi"))].map((n) => n[0]);
    if (names.every((n) => /^Encore( Cloud)?$/i.test(n)) && /\bGoogle Cloud\b/.test(clause))
      continue;
    return m[0];
  }
  return null;
}

/**
 * Served lines that state the planned move to AWS in the UAE, by exact English and nothing else,
 * waiting for a ruling on that wording (ACA-2623): the DPA v1.0 Annex C line (legal text, which
 * changes only with a new DPA version) and the data-residency page's description. Exact both ways:
 * each must still trip the check, and a reworded line leaves the list.
 */
const PLANNED_MOVE = new Map([
  [
    "Amazon Web Services — our planned hosting in its UAE region (me-central-1). It receives academy data only after we move, with the notice our DPA sets out.",
    "DPA v1.0 Annex C names AWS as planned hosting; legal text, changed only by a new DPA version",
  ],
  [
    "Academy records, files, video and backups are hosted on Google Cloud in Doha, Qatar, moving to AWS in the UAE {{opensOn:uae}}. What leaves the hosting region, and why.",
    "the /trust/data-residency description states the planned move; reworded with the region rollout copy",
  ],
]);

test("no public/i18n dictionary entry or served string names a provider other than Google Cloud as the host", () => {
  const found = [];
  const planned = new Set();
  const check = (text, where) => {
    const c = providerHostingClaim(text);
    if (!c) return;
    if (PLANNED_MOVE.has(text)) planned.add(text);
    else found.push(`${where}: "${text.slice(0, 80)}" (${c})`);
  };
  const names = readdirSync(I18N).filter((n) => n.endsWith(".json"));
  assert.equal(names.length, 14, "the twelve on-demand languages, Arabic and Russian");
  for (const f of names)
    for (const en of Object.keys(JSON.parse(readFileSync(join(I18N, f), "utf8")).strings))
      check(en, f);
  for (const [id, doc] of snapshot()) walk(doc, id, check);
  assert.deepEqual(found, []);
  assert.deepEqual([...planned].sort(), [...PLANNED_MOVE.keys()].sort());
});

test("the provider-hosting check fails on AWS, Neon or Encore as the host and passes Google Cloud", () => {
  for (const text of [
    "Stored here: AWS, {cloudRegion}",
    "Neon — the application's databases and their backups, provisioned through Encore Cloud.",
    "Encore deploys into Figentra's own AWS accounts",
    "Encore Cloud, deploying into Figentra's own AWS accounts",
    "Records, files and backups are hosted on Amazon Web Services in me-central-1.",
    "Academy data is stored in Supabase.",
    "The website is deployed on Vercel and files are kept in Amazon S3 storage.",
    "Data centre: Google Cloud in Doha, Qatar. Backups on AWS.",
  ])
    assert.ok(providerHostingClaim(text), text);
  for (const text of [
    "Hosted here: Google Cloud, Doha (me-central1)",
    "Records, files and backups are hosted on Google Cloud in Doha, Qatar.",
    "Google Cloud — application hosting, databases, file storage and backups, in its Doha, Qatar region (me-central1).",
    "Encore Cloud deploys the application into our Google Cloud project",
    "Encore Cloud — provisions and deploys the application into our Google Cloud project and receives tracing metadata. It stores no academy data.",
    "Amazon Web Services (Amazon Textract) — reading scanned documents an academy imports. Processed in the EU (Ireland).",
    "Assistant questions are processed by Amazon Bedrock in the EU (Sweden).",
    "Staff calendar sync with Google and Microsoft",
  ])
    assert.equal(providerHostingClaim(text), null, text);
});

test("no translation in the twelve JSON languages names the UAE where its English does not", () => {
  const found = [];
  for (const f of readdirSync(I18N).filter((n) => n.endsWith(".json"))) {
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
  // the planned move reads "planned" or carries its opening date (`{{opens:uae}}`, ACA-2318)
  "Amazon Web Services": [
    /planned hosting in its UAE region \(me-central-1\)/,
    /UAE .*(planned|\{\{opens:uae\}\})/,
  ],
  PostHog: [/Hosted in the EU/, /European Union/],
  Sentry: [/Hosted in the EU/, /European Union/],
  Anthropic: [/Processed in the United States/, /United States/],
  "Amazon Bedrock": [/Processed in the EU \(Sweden\)/, /Sweden/],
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
    assert.ok(STATED[pl.where], `map place ${pl.key}: ${pl.where}`);
  // /trust/data-residency's ledger: a place only for providers Annex C locates.
  const ledger = pageDoc("data-residency").sections.find((s) => s._type === "trustProviders");
  for (const r of ledger.rows)
    if (!r.providers.every((p) => STATED[p])) assert.equal(r.where, NOT_STATED, r.title);
});

/**
 * Every public page that puts a provider next to a location (`provider` / `vendor` / `providers`
 * beside `location` / `region` / `where` / `providerRegion`) states one only where Annex C does
 * (ACA-2163). Scanned: the snapshot, which is all the site and the seed serve (every document as
 * `local.ts` merges it, so the trust centre, /trust/data-residency and any later page, plus the
 * navigation and the site settings). A document the redesign replaced by slug is not in it and is
 * not public. Arabic and Russian are held through their dictionaries: an unstated provider's
 * location translates to a non-statement.
 */
const NO_LOCATION = new Set([NOT_STATED, "To be confirmed"]);
/** Annex C's words for a provider as pages name it ("Anthropic (Claude API)", "Twilio, Unifonic"). */
const annexNames = (provider) =>
  (Array.isArray(provider) ? provider : [provider]).flatMap((p) =>
    /Bedrock/.test(p)
      ? ["Amazon Bedrock"]
      : p
          .replace(/\s*\([^)]*\)/g, "")
          .split(/,\s*|\s+and\s+/)
          .filter(Boolean),
  );
/** A stated location, in the forms the pages use (Annex C's "Hosted in the EU" reads "EU" too). */
const STATED_AS = {
  "Google Cloud": /Doha, Qatar/,
  "Amazon Web Services": /UAE.*(planned|\{\{opens:uae\}\})/,
  PostHog: /European Union|^EU$/,
  Sentry: /European Union|^EU$/,
  Anthropic: /United States/,
  "Amazon Bedrock": /Sweden|Stockholm/,
};

/** Where a page states a provider location Annex C does not: `id path: provider @ location`. */
export function unstatedLocations(docs, dict = null) {
  const found = [];
  const visit = (v, id, path) => {
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, id, `${path}[${i}]`));
    if (!v || typeof v !== "object") return;
    const provider = v.provider ?? v.vendor ?? v.providers;
    const location = v.location ?? v.region ?? v.where ?? v.providerRegion;
    if (provider && typeof location === "string") {
      const names = annexNames(provider);
      const ok = NO_LOCATION.has(location)
        ? !dict || dict.strings[location] !== undefined
        : names.every((n) => STATED_AS[n]) && names.some((n) => STATED_AS[n].test(location));
      if (!ok) found.push(`${id} ${path}: ${names.join(", ")} @ ${location}`);
    }
    for (const [k, x] of Object.entries(v)) visit(x, id, `${path}.${k}`);
  };
  for (const [id, doc] of docs) visit(doc, id, "");
  return found;
}
const publicDocs = () => snapshot();
/** The trust centre's sub-processor rows (the table the guard must reach). */
const subProcessorRows = (trust) =>
  trust.sections.find((s) => s._type === "subProcessorTable").groups.flatMap((g) => g.rows);

test("every public page states a provider location only where Annex C does", () => {
  for (const name of Object.keys(STATED_AS)) assert.ok(STATED[name], `${name}: not in STATED`);
  for (const [locale, dict] of Object.entries(LOCALES))
    assert.deepEqual(unstatedLocations(publicDocs(), dict), [], locale);
  // the scan reaches the trust centre's sub-processor table, Resend's row among them
  const trust = publicDocs().find(([id]) => id === "page-trust")?.[1];
  assert.ok(
    trust && subProcessorRows(trust).some((r) => r.provider === "Resend"),
    "trust centre sub-processors scanned",
  );
});

test("the guard fails on an unstated Resend location planted on the public trust centre", () => {
  const planted = publicDocs().map(([id, doc]) => [id, structuredClone(doc)]);
  const trust = planted.find(([id]) => id === "page-trust")[1];
  const row = subProcessorRows(trust).find((r) => r.provider === "Resend");
  row.location = "United States (account data and logs); sent from Ireland (eu-west-1)";
  const found = unstatedLocations(planted);
  assert.equal(found.length, 1);
  assert.match(found[0], /^page-trust .*: Resend @ United States/);
});

const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });

test("the landing's components, share pictures and product bar claim it nowhere", () => {
  const found = [];
  // the retaken screens' correction table holds the grabs' old words on purpose: what it draws is
  // held by the live-screen tests below
  const RETAKEN = join(WEB, "components/land/kit/live-shot-hosting.ts");
  for (const file of [
    ...files(join(WEB, "components/land")).filter((f) => f !== RETAKEN),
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
    // the site's one flag set (kit/country-flag.tsx, ACA-2321)
    assert.match(src, /<CountryFlag\b[^>]*code="QA"/, file);
    assert.doesNotMatch(src, /<AE\b|code="AE"/, file);
  }
  assert.equal(LOCAL_SITE_SETTINGS.land.hostingFlag, "Flag of Qatar");
  assert.equal(LOCAL_SITE_SETTINGS.land.uaeFlag, undefined);
});

/**
 * The product screens say it nowhere either (ACA-2318, ACA-2137): a live shot's own words ("Stored …
 * UAE", "Your region United Arab Emirates", "files, in the UAE", "Outside the UAE") would contradict
 * the Doha heading beside them. Every screen is scanned as the site draws it: the grab, with the
 * corrected console's words of `kit/live-shot-hosting.ts` over it. A screen's academy address in the
 * UAE (a branch, an invoice) and UAE PASS are not hosting and are not matched.
 */
const { LIVE_SHOTS } = await import("../lib/marketing/live-shots/index.ts");
const { HOSTING_SWAPS, hostedHere } = await import("../components/land/kit/live-shot-hosting.ts");
const SHOT_CLAIM =
  /\b(Stored|kept|Your region|Hosting region|Records|Backups)\b.{0,200}?\b(UAE|United Arab Emirates)\b|\bin the (UAE|United Arab Emirates)\b|\boutside the (UAE|United Arab Emirates)\b|Outside-UAE|UAE · stored/i;
const shotText = (html) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ");
const shotClaim = (html) => shotText(html).match(SHOT_CLAIM)?.[0] ?? null;
const drawn = async (key) => hostedHere(key, (await LIVE_SHOTS[key]()).default.html);
const TRUST_PAGES = ["trust", "security", "data-residency", "enterprise"];

test("no live product screen on any page stores data in the UAE", async () => {
  const found = [];
  const keys = Object.keys(LIVE_SHOTS);
  assert.ok(keys.length > 300, `scanned ${keys.length} live shots`);
  for (const key of keys) {
    const c = shotClaim(await drawn(key));
    if (c) found.push(`${key}: "${c.slice(0, 80)}"`);
  }
  assert.deepEqual(found, []);
});

test("the trust and Enterprise pages show their retaken data screens again", () => {
  const keys = new Set(
    TRUST_PAGES.flatMap((slug) => {
      const doc = pageDoc(slug);
      assert.ok(doc, slug);
      return [...JSON.stringify(doc).matchAll(/\/shots\/([a-z0-9-]+)\/([a-z0-9-]+)\.webp/g)].map(
        ([, area, name]) => `${area}/${name}`,
      );
    }),
  );
  for (const key of [
    "trust/security-data-settings",
    "trust/residency-data-where",
    "trust/residency-data-region",
    "orgs/level-residency",
  ])
    assert.ok(keys.has(key), key);
});

test("every retaken screen's correction still matches its grab", async () => {
  for (const [key, swaps] of Object.entries(HOSTING_SWAPS)) {
    assert.ok(LIVE_SHOTS[key], `${key}: no such live shot`);
    const html = (await LIVE_SHOTS[key]()).default.html;
    // a grab that no longer holds these words was retaken: remove its entry
    for (const [from] of swaps) assert.ok(html.includes(from), `${key}: "${from.slice(0, 60)}"`);
    assert.ok(shotClaim(html), `${key}: the grab claims nothing; remove its entry`);
    assert.equal(shotClaim(hostedHere(key, html)), null, key);
  }
});

test("the screen guard catches the grabs' UAE wording", () => {
  for (const html of [
    "<th>Stored</th><th>Processed</th><td>Records</td><td><i></i>UAE</td>",
    "<span>Your region</span> <b>United Arab Emirates</b>",
    "<p>Automatic backups</p><p>Databases and files, in the UAE</p>",
    "<li>Records, files and video <i></i>UAE</li>",
    '<span class="st">Outside the UAE</span>',
    '<span class="db-lab">UAE · stored</span>',
  ])
    assert.ok(shotClaim(html), html);
  assert.equal(shotClaim("<p>Records</p><p>Doha, Qatar</p>"), null);
  assert.equal(shotClaim("<td>Al Wasl Road, Dubai</td><td>United Arab Emirates</td>"), null);
  assert.equal(shotClaim("<b>Google</b><b>UAE PASS</b>"), null);
});

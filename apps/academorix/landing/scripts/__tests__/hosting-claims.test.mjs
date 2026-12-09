/**
 * Guardrail (ACA-2108): the website never says academy data is stored in the UAE. Academy data is
 * hosted with Hetzner in Helsinki, Finland, for now (legal v1.0.5 DPA §8, the owner-signed
 * interim EU hosting of 3 Dec 2026, ACA-3137; Google Cloud in Doha, Qatar before it). Held here,
 * in English, Arabic and Russian:
 *
 *   1. no string of the snapshot (every document, the navigation, the site settings), as English or
 *      drafted into Arabic and Russian by their dictionaries, claims storage in the UAE;
 *   2. no dictionary entry, used or not, claims it: Arabic, Russian and the twelve on-demand JSON
 *      languages (a dead entry is removed, not kept), and no entry of the fourteen `public/i18n` JSON
 *      dictionaries does either, judged by its English (stored, kept or backed up in the UAE, leaving
 *      the UAE, or on AWS me-central-1 today);
 *   3. nothing that says "stored" or "hosted" sits next to a UAE flag (`flag` / `country` "ae"),
 *      and no dictionary entry or served string names a provider other than Amazon Web Services as where
 *      data is stored, hosted or deployed (`providerHostingClaim`: "Stored here: AWS", Neon's
 *      databases, Encore deploying into AWS);
 *   4. the landing's components, the share pictures' words and the product bar say it nowhere, and
 *      the residency line, the founding benefit and the demo privacy line draw the Italian flag.
 *
 * Allowed, each by its words with a reason (`ALLOW`), and nothing else: the UAE's VAT and TRN (tax)
 * and UAE PASS (sign-in). No path is exempt: a screenshot's alt text is held like any other string.
 * Every live product screen is held too, as the site draws it (with `kit/live-shot-hosting.ts`, the
 * screens retaken with the corrected console's words, ACA-2137).
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

/** A storage claim, and the words that make a match about Doha or the planned move instead. */
const CLAIMS = [
  {
    re: /(stored|kept|hosted|stay|stays|backed up|analysed|keeps|lives|store them)[^.;]{0,60}\b(in|inside) the (UAE|United Arab Emirates)\b/i,
    // "move" as the planned move, never "Nothing moves" (the data staying put, in the UAE)
    not: /Doha|Qatar|Milan|Italy|planned|\bmove\b/i,
  },
  { re: /Stored in the UAE|UAE hosting|Hosting region: UAE/i, not: null },
  {
    re: /(مخزن|مخزّن|محفوظ|تُخزَّن|تخزن|يُحفظ|تُحفظ|نخزّن|يخزن|تبقى|يبقى|يُحلَّل|تُنسخ|مستضاف|تُستضاف)[^.؛]{0,50}(في الإمارات|داخل الإمارات)/,
    not: /الدوحة|قطر|ميلانو|إيطاليا|مخطّط|نقل/,
  },
  {
    re: /(хран|остаю|остаёт|анализир|резервн|размещ)[^.;]{0,50}(в ОАЭ|в Объединённых Арабских Эмиратах)/i,
    not: /Дох|Катар|Милан|Итали|планир|перен/i,
  },
  // A screenshot's words are claims too: backups, files or records "in the UAE", "Your region: UAE",
  // and apps "outside the UAE" (the console's switch is about the hosting region).
  {
    re: /\b(backups?|files)\b[^.;]{0,80}\bin the (UAE|United Arab Emirates)\b|\b(Your|Hosting) region: (the )?(UAE|United Arab Emirates)|outside the (UAE|United Arab Emirates)|\b(leaves?|leaving) the (UAE|United Arab Emirates)\b|\bservers in the (UAE|United Arab Emirates)\b/i,
    not: /Doha|Qatar|Milan|Italy|planned|move/i,
  },
  // AWS me-central-1 (the UAE region) named as where records, files or backups are kept today
  {
    re: /\b(stored|hosted|kept|keeps|records|files|backups?)\b[^;]{0,80}\bme-central-1\b|\bme-central-1\b[.:,]?\s*(Records|Files|Backups|Video)\b/i,
    not: /Doha|Qatar|Milan|Italy|planned|move|intend|opens|opening|[Pp]aused/i,
  },
  {
    re: /(نسخ احتياطي|النسخ الاحتياطية)[^.؛]{0,80}في الإمارات|منطقتك: الإمارات|خارج الإمارات/,
    not: /الدوحة|قطر|ميلانو|إيطاليا|مخطّط|نقل/,
  },
  {
    re: /копии[^.;]{0,80}в ОАЭ|Ваш регион: (ОАЭ|Объединённые Арабские Эмираты)|(вне|за пределами) ОАЭ/i,
    not: /Дох|Катар|Милан|Итали|планир|перен/i,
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

const I18N = join(WEB, "public/i18n");
/** The twelve on-demand languages' JSON dictionaries (ar and ru are held from their TypeScript sources). */
const ON_DEMAND = ["bn", "de", "es", "fa", "fil", "fr", "hi", "ml", "pt-br", "tr", "ur", "zh-hans"];

test("no dictionary entry in any language claims storage in the UAE, used or not", () => {
  // the English key decides for the twelve (a dead "stored in the UAE" key is removed, not kept;
  // ACA-2523 dropped the last ones); Arabic and Russian are also held by their own words
  const dictionaries = [
    ["ar", AR],
    ["ru", RU],
    ...ON_DEMAND.map((code) => [
      `public/i18n/${code}.json`,
      JSON.parse(readFileSync(join(I18N, `${code}.json`), "utf8")),
    ]),
  ];
  const found = [];
  for (const [locale, dict] of dictionaries) {
    assert.ok(Object.keys(dict.strings).length > 1000, `${locale}: read`);
    for (const [en, tr] of Object.entries(dict.strings)) {
      if (ALLOW.some(([re]) => re.test(en))) continue;
      const c = claimOf(en) ?? claimOf(tr);
      if (c) found.push(`${locale}: "${en.slice(0, 80)}" (${c})`);
    }
  }
  assert.deepEqual(found, []);
});

test("the dictionary guard catches the dead UAE storage keys it was written for", () => {
  for (const en of [
    "Personal data is stored in the UAE. AI processing in the EU or US is the one exception.",
    "Stored in the UAE: records, files, backups",
    "Your data stays in the UAE",
    "Academorix keeps your records in the UAE. Xero processes what it receives in its own country, which an owner allows first.",
    "Apps outside the UAE need an owner's yes",
  ])
    assert.ok(claimOf(en), en);
  assert.equal(
    claimOf(
      "Personal data is hosted on Google Cloud in Doha, Qatar; a move to the UAE is planned.",
    ),
    null,
  );
});

/** The UAE in each language of the twelve JSON dictionaries (and English). */
const UAE_WORDS =
  /UAE|United Arab Emirates|VAE|Vereinigte Arabische|EAU|Émirats|Emiratos|Emirados|BAE|Birleşik Arap|अमीरात|امارات|আমিরাত|എമിറേറ്റ്|യുഎഇ|阿联酋/;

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
    // legal v1.0.5 (the owner-signed interim EU hosting, ACA-3137)
    "Today it is stored in Italy, outside the UAE and Saudi Arabia.",
    "United Arab Emirates (AWS region me-central-1) — Paused due to current circumstances.",
    "An invitation you received before the places ran out still works until {date}, UAE time.",
    "Let adults sign in with their UAE PASS.",
    "Built in the UAE",
  ])
    assert.equal(claimOf(text), null, text);
});

/**
 * A provider named as where academy data is kept or deployed (ACA-2623): stored data is on Amazon
 * Web Services in Helsinki, Finland, for now (legal v1.0.5, ACA-3137), so a storage, hosting or deploy
 * word beside any other provider (Google Cloud, retired; Neon, Encore Cloud, Supabase, Vercel …) is
 * false. Judged clause by clause: Amazon Web Services itself passes. A clause that names Encore Cloud
 * and no other provider, whose only hosting words are deploy or provision words, and that names no
 * place, project, account or region passes: legal v1.0.5's line (wave e5: "provides build and
 * deployment tooling"; e4's "provisions and deploys the application and receives tracing metadata"
 * passes too) and the Trust centre's (wave e5: "Encore Cloud deploys the application"). No wording is
 * kept as an exception any more: "into our Google Cloud project" fails wherever it is (wave e5, CTO,
 * 3 Dec 2026).
 */
const NOT_THE_HOST =
  /\b(Google Cloud|Neon|Encore Cloud|Encore|Amazon Bedrock|Bedrock|Supabase|Vercel|Azure|Heroku|Fly\.io|Railway|DigitalOcean|PlanetScale|Firebase|MongoDB)\b/i;
/** The deploy and provision words: what Encore Cloud does, said with no place. */
const DEPLOY_WORD = /^(?:deploy|deploys|deployed|deploying|deployment|provision\w*)$/i;
/** A place, project, account or region: what turns a deploy word into a hosting claim. */
const PLACE_WORD =
  /\b(?:in|into|on|onto|at|to|from|inside|within|projects?|regions?|accounts?|data cent(?:re|er)s?)\b/i;

/** Whether `clause` names Encore Cloud and no other provider, only deploy words, and no place. */
function encoreDeploysOnly(clause) {
  const providers = clause.match(new RegExp(NOT_THE_HOST.source, "gi")) ?? [];
  const words = clause.match(new RegExp(HOSTING_WORD.source, "gi")) ?? [];
  return (
    providers.length > 0 &&
    providers.every((p) => /^Encore(?: Cloud)?$/i.test(p)) &&
    words.every((w) => DEPLOY_WORD.test(w)) &&
    !PLACE_WORD.test(clause)
  );
}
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
    if (encoreDeploysOnly(clause)) continue;
    return m[0];
  }
  return null;
}

/**
 * Served lines that state the planned move to AWS in the UAE, by exact English and nothing else
 * (ACA-2623): the DPA v1.0 Annex C line, legal text, which changes only with a new DPA version.
 * Exact both ways: it must still trip the check, and a reworded line leaves the list. The
 * data-residency page's description left it when it was reworded (ACA-2543: "stored in Qatar
 * (Doha). What leaves Qatar, and why.").
 */
const PLANNED_MOVE = new Map(
  // Empty since legal v1.0.5 (ACA-3137): its Annex C names Amazon Web Services as the host, not as
  // planned hosting, and Google Cloud is gone from it.
  [],
);

test("no public/i18n dictionary entry or served string names a provider other than Amazon Web Services as the host", () => {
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

test("the provider-hosting check fails on Google Cloud, Neon or Encore as the host and passes Amazon Web Services", () => {
  for (const text of [
    "Stored here: Google Cloud, {cloudRegion}",
    "Neon — the application's databases and their backups, provisioned through Encore Cloud.",
    "Encore deploys into Figentra's own AWS accounts",
    "Encore Cloud, deploying into Figentra's own Google Cloud accounts",
    "Records, files and backups are hosted on Google Cloud in Doha, Qatar.",
    "Academy data is stored in Supabase.",
    "The website is deployed on Vercel and files are kept in Supabase storage.",
    "Data centre: Hetzner in Helsinki, Finland. Backups on Google Cloud.",
    "Google Cloud — application hosting, databases, file storage and backups, in its Doha, Qatar region (me-central1).",
    "Encore Cloud — provisions and deploys the application in Ireland and receives tracing metadata. It stores no academy data.",
    // The Trust centre's and legal v1.0.5's old Encore Cloud words, kept until wave e5, now fail.
    "Encore Cloud deploys the application into our Google Cloud project",
    "Encore Cloud, deploying the application into our Google Cloud project",
    "Encore Cloud — provisions and deploys the application into our Google Cloud project and receives tracing metadata. It stores no academy data.",
    "Encore Cloud deploys the application to its own servers",
    "Encore Cloud deploys the application in its region",
  ])
    assert.ok(providerHostingClaim(text), text);
  for (const text of [
    "Hosted here: Hetzner, Helsinki",
    "Records, files and backups are hosted with Hetzner in Helsinki, Finland.",
    "Amazon Web Services — application hosting, databases, file storage and backups, in the locations and with the status set out in section 8.",
    "Encore Cloud deploys the application",
    "Encore Cloud, deploying the application",
    "Encore Cloud — provisions and deploys the application and receives tracing metadata. It stores no academy data.",
    "Encore Cloud — provides build and deployment tooling. It stores no academy data.",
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
const ANNEX_C = readFileSync(
  join(WEB, "../docs/src/internal/policies/legal/v1.0.5/dpa.en.md"),
  "utf8",
)
  .split("## 17. Annex C")[1]
  .split("## 18.")[0];
/**
 * The locations DPA Annex C (v1.0.5, served) states, by provider (no other provider has one). Amazon
 * Web Services: the locations and their status in DPA section 8, Helsinki, Finland active for now (the
 * owner-signed interim EU hosting, ACA-3137).
 */
const STATED = {
  "Amazon Web Services": [
    /in the locations and with the status set out in section 8/,
    /Helsinki, Finland/,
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
  "Amazon Web Services": /Helsinki, Finland/,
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

/*
 * The Legal Framework v2.2 record (T01): the legacy claim that the application's databases are on
 * Neon is retired. No page, legal text or language dictionary (used or not) names it.
 */
test("no page, legal text or language dictionary says the data is on Neon", () => {
  const NEON = /\bNeon\b/;
  const bad = [];
  const visit = (v, where) => {
    if (typeof v === "string") {
      if (NEON.test(v)) bad.push(`${where}: ${v.slice(0, 100)}`);
    } else if (Array.isArray(v)) v.forEach((x) => visit(x, where));
    else if (v && typeof v === "object") Object.values(v).forEach((x) => visit(x, where));
  };
  for (const d of Object.values(LOCAL_DOCS).flat()) visit(d, `${d._type} ${d.slug ?? d._id}`);
  visit(LOCAL_NAVIGATION, "navigation");
  visit(LOCAL_SITE_SETTINGS, "site settings");
  const dir = join(WEB, "public", "i18n");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")))
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(join(dir, f), "utf8")).strings))
      if (NEON.test(k) || NEON.test(v)) bad.push(`public/i18n/${f}: ${k.slice(0, 100)}`);
  const legal = resolve(
    WEB,
    "..",
    "..",
    "..",
    "apps",
    "academorix",
    "docs",
    "src",
    "internal",
    "policies",
    "legal",
  );
  for (const v of ["v1.0", "v2.2"])
    for (const f of readdirSync(join(legal, v)).filter((x) => x.endsWith(".md")))
      if (NEON.test(readFileSync(join(legal, v, f), "utf8")))
        bad.push(`apps/academorix/docs/src/internal/policies/legal/${v}/${f}`);
  assert.deepEqual(bad, []);
});

test("the landing's components, share pictures and product bar claim it nowhere", () => {
  const found = [];
  // the retaken screens' correction table holds the grabs' old words on purpose: what it draws is
  // held by the live-screen tests below
  const RETAKEN = join(WEB, "src", "components", "land", "kit", "live-shot-hosting.ts");
  for (const file of [
    ...files(join(WEB, "src", "components", "land")).filter((f) => f !== RETAKEN),
    join(WEB, "src", "functions", "marketing", "og", "words.function.ts"),
    join(WEB, "src", "functions", "marketing", "product-bar.function.ts"),
  ])
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        const c = claimOf(line);
        if (c) found.push(`${file.slice(WEB.length + 1)}:${i + 1}: "${c}"`);
      });
  assert.deepEqual(found, []);
});

test("the residency line, the founding benefit and the demo privacy line draw the Italian flag", () => {
  for (const file of [
    "src/components/land/shell/footer.tsx",
    "src/components/land/sections/founding/benefits.tsx",
    "src/components/land/sections/founding/apply-form.tsx",
    "src/components/land/sections/demo/form.tsx",
  ]) {
    const src = readFileSync(join(WEB, file), "utf8");
    // the site's one flag set (kit/country-flag.tsx, ACA-2321)
    assert.match(src, /<CountryFlag\b[^>]*code="IT"/, file);
    assert.doesNotMatch(src, /<AE\b|code="AE"/, file);
  }
  assert.equal(LOCAL_SITE_SETTINGS.land.hostingFlag, "Flag of Finland");
  assert.equal(LOCAL_SITE_SETTINGS.land.uaeFlag, undefined);
});

/**
 * The product screens say it nowhere either (ACA-2318, ACA-2137): a live shot's own words ("Stored …
 * UAE", "Your region United Arab Emirates", "files, in the UAE", "Outside the UAE") would contradict
 * the Doha heading beside them. Every screen is scanned as the site draws it: the grab, with the
 * corrected console's words of `kit/live-shot-hosting.ts` over it. A screen's academy address in the
 * UAE (a branch, an invoice) and UAE PASS are not hosting and are not matched.
 */
const { LIVE_SHOTS } = await import("../../src/constants/marketing/live-shots/index.ts");
const { HOSTING_SWAPS, hostedHere } =
  await import("../../src/components/land/kit/live-shot-hosting.ts");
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

/**
 * The residency pages name the place (CTO ruling of 28 Nov 2026, ACA-2523), the same truthfulness
 * rule as the family consent's drift test (`packages/figentra/i18n`, "no vague place wording"):
 *
 *   1. /trust/data-residency says "Your data is stored in Finland (Helsinki)." in its hero, drafted into
 *      Arabic and Russian by their dictionaries;
 *   2. the trust, security, data-residency and Enterprise pages never let "our / the hosting region"
 *      stand for the place, in English, Arabic or Russian: the place is Helsinki, Finland (interim EU, ACA-3137);
 *   3. the home (/), AI, safety, trust, data-residency and Enterprise pages never mention a move of
 *      data to the UAE (CTO ruling of 28 Nov 2026, ACA-2543: data is stored in Doha, Qatar, and no
 *      move to the UAE is planned in served copy; "a move to the UAE is planned" fails too): no UAE
 *      rollout token (`{{opens:uae}}` turns into a date once the launch date is set), no wording of
 *      the move, and no storage in the UAE (the claims above). Every served string, in all fifteen
 *      languages, is held by `data-location-copy.test.mjs` (`termIn`).
 */
const STORED_IN_QATAR = {
  en: "Your data is stored in Finland (Helsinki).",
  ar: "تُخزَّن بياناتك في فنلندا (هلسنكي).",
  ru: "Ваши данные хранятся в Италии (Милан).",
};
const VAGUE_PLACE = {
  en: /\b(?:our|the|the same|one|its own) hosting region\b/i,
  // in a sentence; the map's label "Hosting region" sits over its title "Doha, Qatar"
  ar: /(?:في|إلى|يغادر|تغادر)\s+منطقة الاستضافة|منطقة الاستضافة\s+(?:لدينا|نفسها)|منطقة استضافة واحدة/,
  ru: /(?:наш[а-яё]*|том же|одном|в|из) регион[а-яё]* размещения/i,
};
const UAE_TOKEN = /\{\{opens(?:On)?:uae\}\}/;
const UAE_MOVE =
  /\b(?:mov(?:e|es|ed|ing)|relocat\w*|migrat\w*)\b[^.;]{0,80}\b(?:UAE|United Arab Emirates)\b/i;

/** Where a document lets a vague "hosting region" stand for the place: `id path: "words"`. */
export function vaguePlaces(docs, lang) {
  const found = [];
  for (const [id, doc] of docs)
    walk(doc, id, (text, path) => {
      const m = text.match(VAGUE_PLACE[lang]);
      if (m) found.push(`${path}: "${m[0]}"`);
    });
  return found;
}

/** Where a document dates or words a move of data to the UAE, in any form ("planned" too). */
export function datedUaeMoves(docs) {
  const found = [];
  for (const [id, doc] of docs)
    walk(doc, id, (text, path) => {
      if (UAE_TOKEN.test(text)) found.push(`${path}: a UAE rollout token`);
      else if (UAE_MOVE.test(text)) found.push(`${path}: "${text.match(UAE_MOVE)[0]}"`);
    });
  return found;
}

const RESIDENCY_PAGES = ["trust", "security", "data-residency", "enterprise"];
const UNDATED_MOVE_PAGES = ["home", "ai", "safety", "trust", "data-residency", "enterprise"];
const drafted = (slugs, dict) =>
  slugs.map((slug) => {
    const doc = pageDoc(slug);
    assert.ok(doc, slug);
    return [`page-${slug}`, dict ? translate(doc, dict).value : doc];
  });

for (const [locale, dict] of Object.entries(LOCALES)) {
  test(`${locale}: /trust/data-residency says the data is stored in Finland (Helsinki)`, () => {
    const [[, doc]] = drafted(["data-residency"], dict);
    const hero = doc.sections.find((s) => s._type === "residencyHero");
    assert.ok(hero.body.startsWith(STORED_IN_QATAR[locale]), hero.body);
  });

  test(`${locale}: the residency pages name Helsinki, Finland, never a vague hosting region`, () => {
    assert.deepEqual(vaguePlaces(drafted(RESIDENCY_PAGES, dict), locale), []);
  });

  test(`${locale}: the home, AI, safety, trust, data-residency and Enterprise pages never mention a UAE move`, () => {
    const docs = drafted(UNDATED_MOVE_PAGES, dict);
    assert.deepEqual(datedUaeMoves(docs), []);
    // and none of them says the data is stored in the UAE
    const stored = [];
    for (const [id, doc] of docs)
      walk(doc, id, (text, path) => {
        const c = claimOf(text);
        if (c) stored.push(`${path}: "${c}"`);
      });
    assert.deepEqual(stored, []);
  });
}

test("the residency guards catch the wording they were written for", () => {
  const page = (...texts) => [["planted", { texts }]];
  assert.equal(vaguePlaces(page("Every record stays in our hosting region."), "en").length, 1);
  assert.equal(vaguePlaces(page("Backed up in the same hosting region."), "en").length, 1);
  assert.equal(vaguePlaces(page("وكل سجل يبقى في منطقة الاستضافة لدينا."), "ar").length, 1);
  assert.equal(vaguePlaces(page("Записи остаются в нашем регионе размещения."), "ru").length, 1);
  assert.deepEqual(
    vaguePlaces(page("We give notice before we move their data to another hosting region."), "en"),
    [],
  );
  assert.deepEqual(vaguePlaces(page("Every record stays in Qatar (Doha)."), "en"), []);
  for (const text of [
    "Google Cloud today; moving to AWS in the UAE {{opensOn:uae}}",
    "UAE · me-central-1 · {{opens:uae}}",
    "We intend to move it to Amazon Web Services in the UAE (region me-central-1).",
    "We plan to migrate academy data to the UAE in December.",
    // the wordings the home, AI, safety and trust pages had (ACA-2523)
    "Personal data is hosted on Google Cloud in Doha, Qatar, moving to the UAE {{opensOn:uae}}.",
    "We plan to move them to the UAE {{opensOn:uae}} and will tell academies.",
    "Nothing is stored here yet. Our planned home for academy data, opening {{opensOn:uae}}.",
    "We plan to move it to the UAE and will tell academies at least 14 days before we do.",
  ])
    assert.equal(datedUaeMoves(page(text)).length, 1, text);
  for (const text of ["Records are stored in the UAE.", "Hosting region: UAE"])
    assert.ok(claimOf(text), text);
  // no wording of the move passes, an undated "planned" one included (CTO ruling 28 Nov, ACA-2543)
  for (const text of [
    "A move to the UAE is planned, with at least 14 days' written notice.",
    "Personal data is hosted on Google Cloud in Doha, Qatar; a move to the UAE is planned.",
  ])
    assert.equal(datedUaeMoves(page(text)).length, 1, text);
  for (const text of [
    "Elite Sports Academy, UAE, 3 branches",
    "Academy data is stored in Qatar (Doha).",
    "Built in the UAE for GCC academies",
    "Sign in with UAE PASS",
  ])
    assert.deepEqual(datedUaeMoves(page(text)), [], text);
});

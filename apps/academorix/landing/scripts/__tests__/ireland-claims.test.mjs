/**
 * Guardrail (ACA-2623): served copy names Ireland only for the one thing that runs there. Stored
 * data is hosted in Doha, Qatar (Google Cloud me-central1); Academorix AI runs on Anthropic's Claude
 * API in the United States or on Amazon Bedrock in the EU (Sweden, eu-north-1). Ireland is true only
 * for Amazon Textract, which reads scanned documents in eu-west-1
 * (`services/academorix/insights/ocr/src/modules/ocr/services/ocr-providers.service.ts`). Video analysis does not run in Ireland. So "Ireland", in
 * every language the site and the apps ship, fails anywhere else: hosting in Ireland, AI in Ireland,
 * video processed in Ireland, a region chip reading "EU (Ireland)" beside an AI provider.
 *
 * A mention passes only with a Textract / OCR / scanned-document word next to it: in the same string
 * within `NEAR` characters, or in a sibling field of the same object (a sub-processor row's `vendor`
 * beside its `region`). A dictionary entry is judged by its English key, so a translation that names
 * Ireland where its English does not fails too. Scanned, as served:
 *
 *   1. the site's snapshot (every document, the navigation, the site settings), in English and as
 *      Arabic and Russian draft it;
 *   2. every Arabic and Russian dictionary entry, used or not, and the fourteen `public/i18n` JSON
 *      dictionaries (the twelve on-demand languages, Arabic and Russian);
 *   3. the console and mobile catalogues (`packages/figentra/i18n/assets/lang`, every language);
 *   4. the pitch: the deck content (every locale) and every public HTML page;
 *   5. the landing's components, the share pictures' words and the product bar.
 *
 * One entry is allowed by its words with a reason (`ALLOW`): the bare region label "EU (Ireland)"
 * in the Arabic and Russian dictionaries, last used by Amazon Textract's row of the safety
 * sub-processor table. In the snapshot the same label is still held by its row's siblings.
 *
 * Pending, by exact catalogue key and nothing else (`PENDING`): empty since the data-location copy
 * merged (ACA-2543, 22c): the three video consent texts (video analysis, skills challenges) that
 * said "processed in Ireland (EU)" now say "on secure servers in the EU, or in the US if the EU is
 * unavailable", so they left the list. The list is exact both ways: a new Ireland line fails, and a
 * reworded key must leave the list. It also expires from the code, not a date (CTO ruling,
 * FIG-88): the guard parses `VIDEO_GPU_REGION` out of
 * `services/academorix/coaching/video-analysis/src/modules/match_analysis/services/batch-config.service.ts`, fails loudly when the file or the constant
 * moves (so the check never goes blind), and fails once the region reads "europe-west4" while any
 * pending entry remains.
 *
 * The pitch also states no planned move of data to the UAE (`uaePlanClaim`, en / ar / ru), softer
 * future lines included ("Coming soon: data hosted in the UAE", "Roadmap: UAE data residency",
 * "Coming in 2027: data hosting in the UAE", "العام المقبل: خوادمنا في الإمارات"):
 * data is hosted on Google Cloud in Doha, Qatar, and the deck promises no other place. "Built in
 * the UAE" passes.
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
const ROOT = resolve(WEB, "../..");
const C = "../../src/constants/marketing/content";
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { translate } = await import(`${C}/translate.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);

/** Ireland in English and in every language the site and the apps ship. */
export const IRELAND =
  /Ireland|Irland|Irlanda|Irlande|İrlanda|Ierland|[أاإ]يرلندا|ایرلند|آئرلینڈ|Ирланд|आयरलैंड|আয়ারল্যান্ড|അയർലൻഡ്|爱尔兰|愛爾蘭/u;

/** The words that make an Ireland mention true: Amazon Textract / OCR reading scanned documents. */
export const TRUE_CONTEXT =
  /Textract|\bOCR\b|scann|document reading|المسح الضوئي|ممسوح|قراءة المستندات|сканир|распознав/iu;

/**
 * Catalogue keys still naming Ireland, each pending a fact with its reason (`file key` -> reason);
 * exact both ways. Empty: the three video consent keys (en, ar, ru) it held were reworded without
 * Ireland in the data-location copy (ACA-2543, 22c), and a reworded key leaves the list.
 */
export const PENDING = new Map();

/** Where the video GPU region is declared, and the region at which `PENDING` expires. */
const BATCH_CONFIG = join(
  ROOT,
  "services/academorix/coaching/video-analysis/src/modules/match_analysis/services/batch-config.service.ts",
);
export const PENDING_EXPIRES_AT = "europe-west4";

/** The batch runner's source; fails loudly when the file moved, so the expiry never goes blind. */
export function readBatchConfig(path = BATCH_CONFIG) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(
      `${path} is gone (${error.code}): point the PENDING expiry at where VIDEO_GPU_REGION now lives`,
      { cause: error },
    );
  }
}

/** Where `GPU_REGIONS` (the GPU job's regions, by place) is declared. */
const CLOUD_RUN_CLIENT = join(
  ROOT,
  "services/academorix/coaching/video-analysis/src/modules/cloudrun/functions/cloudrun-client.function.ts",
);

/** The region `GPU_REGIONS.<place>` names in `client` (cloudrun-client.ts), or null. */
function gpuRegionOf(place, client) {
  const table = client.match(/^export const GPU_REGIONS = \{([^}]*)\} as const;$/m);
  const m = table?.[1].match(new RegExp(`(?:^|[\\s,])${place}:\\s*(["'])([a-z0-9-]+)\\1`));
  return m ? m[2] : null;
}

/**
 * `VIDEO_GPU_REGION`'s string literal in `source`, or the literal `GPU_REGIONS.<place>` names in
 * cloudrun-client.ts when the constant is that reference; fails loudly when the constant moved.
 */
export function videoGpuRegion(source, readClient = () => readFileSync(CLOUD_RUN_CLIENT, "utf8")) {
  const ref = source.match(/^export const VIDEO_GPU_REGION\s*=\s*GPU_REGIONS\.([a-z]+);$/m);
  const viaTable = ref ? gpuRegionOf(ref[1], readClient()) : null;
  if (viaTable) return viaTable;
  const m = source.match(
    /^export const VIDEO_GPU_REGION(?:\s*:\s*[^=]+)?\s*=\s*(["'])([a-z0-9-]+)\1(?:\s+as const)?;$/m,
  );
  if (!m)
    throw new Error(
      "batch-config.ts declares no VIDEO_GPU_REGION string: point the PENDING expiry at where the GPU region now lives",
    );
  return m[2];
}

/** Why `pending` has expired at `region`, or null. */
export function pendingExpiry(region, pending) {
  if (region !== PENDING_EXPIRES_AT || pending.size === 0) return null;
  return `VIDEO_GPU_REGION is ${region} and PENDING still holds ${pending.size} entries: the consent wording commit must land with the Vision change and remove PENDING`;
}

/** How far from the mention (in characters, either side) a context word may sit. */
const NEAR = 160;

/** Dictionary entries allowed by their English words: [exact English, reason]. */
const ALLOW = new Map([
  [
    "EU (Ireland)",
    "the region label of Amazon Textract's row (document reading) in the safety sub-processor table",
  ],
]);

/**
 * The Ireland mention of `text` that has no Textract / OCR / video-GPU word next to it (in the
 * string within `NEAR` characters, or in one of `siblings`), or null.
 */
export function irelandClaim(text, siblings = []) {
  const all = new RegExp(IRELAND.source, "gu");
  for (const m of text.matchAll(all)) {
    const near = text.slice(Math.max(0, m.index - NEAR), m.index + m[0].length + NEAR);
    if (TRUE_CONTEXT.test(near)) continue;
    if (siblings.some((s) => TRUE_CONTEXT.test(s))) continue;
    return near.trim();
  }
  return null;
}

/** A dictionary entry, judged by its English: why it fails, or null. */
export function entryClaim(en, tr) {
  if (IRELAND.test(en)) return ALLOW.has(en) ? null : irelandClaim(en);
  if (typeof tr === "string" && IRELAND.test(tr)) return `names Ireland where its English does not`;
  return null;
}

/** Every Ireland claim in a value: `path: "claim"`, with sibling fields as context. */
export function claimsIn(value, id) {
  const found = [];
  const visit = (v, path, siblings) => {
    if (typeof v === "string") {
      const c = irelandClaim(v, siblings);
      if (c) found.push(`${path}: "${c.slice(0, 120)}"`);
      return;
    }
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, `${path}[${i}]`, []));
    if (!v || typeof v !== "object") return;
    const strings = Object.values(v).filter((x) => typeof x === "string");
    for (const [k, x] of Object.entries(v))
      visit(
        x,
        path ? `${path}.${k}` : k,
        typeof x === "string" ? strings.filter((s) => s !== x) : [],
      );
  };
  visit(value, id, []);
  return found;
}

const snapshot = () => [
  ...Object.values(LOCAL_DOCS)
    .flat()
    .map((d) => [`${d._type}-${d.slug}`, d]),
  ["navigation", LOCAL_NAVIGATION],
  ["siteSettings", LOCAL_SITE_SETTINGS],
];

for (const [locale, dict] of Object.entries({ en: null, ar: AR, ru: RU })) {
  test(`${locale}: no page, menu or setting names Ireland outside Textract`, () => {
    const found = [];
    for (const [id, doc] of snapshot())
      found.push(...claimsIn(dict ? translate(doc, dict).value : doc, id));
    assert.deepEqual(found, []);
  });
}

test("no Arabic or Russian dictionary entry names Ireland outside Textract, used or not", () => {
  const found = [];
  for (const [locale, dict] of [
    ["ar", AR],
    ["ru", RU],
  ])
    for (const [en, tr] of Object.entries(dict.strings)) {
      const c = entryClaim(en, tr);
      if (c) found.push(`${locale}: "${en.slice(0, 80)}" (${c.slice(0, 80)})`);
    }
  assert.deepEqual(found, []);
});

const I18N = join(WEB, "public/i18n");

test("no public/i18n dictionary names Ireland outside Textract", () => {
  const found = [];
  const files = readdirSync(I18N).filter((n) => n.endsWith(".json"));
  assert.equal(files.length, 14, "the twelve on-demand languages, Arabic and Russian");
  let textract = 0;
  for (const f of files) {
    const { strings } = JSON.parse(readFileSync(join(I18N, f), "utf8"));
    for (const [en, tr] of Object.entries(strings)) {
      if (/Textract/.test(en) && IRELAND.test(en)) textract += 1;
      const c = entryClaim(en, tr);
      if (c) found.push(`${f}: "${en.slice(0, 80)}" (${c.slice(0, 80)})`);
    }
  }
  assert.deepEqual(found, []);
  // the scan reaches the Textract line it must let through (true: Textract runs in eu-west-1)
  assert.ok(textract >= 12, `Textract lines scanned: ${textract}`);
});

const flat = (value, prefix = "", out = {}) => {
  if (typeof value === "string") out[prefix] = value;
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) flat(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
};
const LOCALES = join(ROOT, "packages/figentra/i18n/assets/lang");
/** `[file, { key: text }]` for every catalogue, and its English (same folder layout). */
const catalogues = () => {
  const out = [];
  for (const name of readdirSync(LOCALES)) {
    const p = join(LOCALES, name);
    if (statSync(p).isDirectory())
      for (const f of readdirSync(p).filter((n) => n.endsWith(".json")))
        out.push([`${name}/${f}`, join(LOCALES, "en", f), join(p, f)]);
    else if (name.endsWith(".json") && name !== "oversight-coverage.json")
      out.push([name, join(LOCALES, "en.json"), p]);
  }
  return out.map(([file, en, p]) => [
    file,
    flat(JSON.parse(readFileSync(en, "utf8"))),
    flat(JSON.parse(readFileSync(p, "utf8"))),
  ]);
};

test("no console or mobile catalogue names Ireland outside Textract", () => {
  const found = [];
  const all = catalogues();
  assert.ok(all.length >= 16, `catalogues scanned: ${all.length}`);
  const pending = [];
  for (const [file, en, cat] of all)
    for (const [key, tr] of Object.entries(cat)) {
      const english = en[key] ?? "";
      const c = english ? entryClaim(english, tr) : irelandClaim(tr);
      if (!c) continue;
      const id = `${file} ${key}`;
      if (PENDING.has(id)) pending.push(id);
      else found.push(`${id} (${c.slice(0, 80)})`);
    }
  assert.deepEqual(found, []);
  // exact both ways: each pending key still names Ireland, and a reworded key leaves PENDING
  assert.deepEqual(pending.sort(), [...PENDING.keys()].sort());
});

test("PENDING expires when the video GPU region reads europe-west4 in batch-config.ts", () => {
  const region = videoGpuRegion(readBatchConfig());
  assert.equal(pendingExpiry(region, PENDING), null);
});

/** A batch-config.ts fixture declaring `region`, and two pending fixtures (not the live PENDING). */
const source = (region) =>
  `/** The GPU region. */\nexport const VIDEO_GPU_REGION = "${region}";\nexport const OTHER = 1;\n`;
const pending = new Map([
  ["en.json mobile.safety.consentKind.video_analysis.description", "fixture"],
  ["ar.json mobile.safety.consentKind.video_analysis.description", "fixture"],
]);
const none = new Map();

test("the end state passes: the fixture region reads europe-west4 and the fixture map is empty", () => {
  assert.equal(pendingExpiry(videoGpuRegion(source("europe-west4")), none), null);
});

test("the PENDING expiry reads the region from the code and fails loudly when it cannot", () => {
  // its own fixtures, not the live PENDING, so this passes today and once PENDING is emptied
  // today: me-central-1, a pending entry passes
  assert.equal(videoGpuRegion(source("me-central-1")), "me-central-1");
  assert.equal(pendingExpiry(videoGpuRegion(source("me-central-1")), pending), null);
  assert.equal(pendingExpiry(videoGpuRegion(source("me-central-1")), none), null);
  // the Vision change: europe-west4 with a pending entry still present fails, with the rule in the message
  assert.equal(videoGpuRegion(source("europe-west4")), "europe-west4");
  assert.match(
    pendingExpiry(videoGpuRegion(source("europe-west4")), pending) ?? "",
    /europe-west4 and PENDING still holds 2 entries: the consent wording commit must land with the Vision change and remove PENDING/,
  );
  // europe-west4 with an empty pending map passes (the end state)
  assert.equal(pendingExpiry(videoGpuRegion(source("europe-west4")), none), null);
  // a moved or renamed constant, or one no longer a string literal, fails loudly
  for (const moved of [
    "export const OTHER = 1;\n",
    'export const VIDEO_REGION = "europe-west4";\n',
    "export const VIDEO_GPU_REGION = envConfig.gpuRegion;\n",
  ])
    assert.throws(() => videoGpuRegion(moved), /declares no VIDEO_GPU_REGION string/);
  // a moved file fails loudly too
  assert.throws(
    () => readBatchConfig(join(ROOT, "services/academorix/coaching/video-analysis/no-such-batch-config.ts")),
    /is gone \(ENOENT\)/,
  );
});

const PITCH = join(ROOT, "apps/academorix/pitch");
const htmlFiles = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? htmlFiles(p) : f.endsWith(".html") ? [p] : [];
  });
const pageText = (html) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/g, " ")
    .replace(/\s+/g, " ");

test("the pitch names Ireland nowhere outside Textract, in any locale", () => {
  const found = [];
  const content = join(PITCH, "deck/content");
  const decks = readdirSync(content).filter((n) => n.endsWith(".json"));
  assert.ok(decks.length >= 3, "the deck content, every locale");
  for (const f of decks)
    found.push(...claimsIn(JSON.parse(readFileSync(join(content, f), "utf8")), f));
  const pages = htmlFiles(join(PITCH, "public"));
  assert.ok(pages.length >= 3, "the pitch pages, every locale");
  for (const p of pages) {
    const c = irelandClaim(pageText(readFileSync(p, "utf8")));
    if (c) found.push(`${p.slice(ROOT.length + 1)}: "${c.slice(0, 120)}"`);
  }
  assert.deepEqual(found, []);
});

/** A planned move of data to the UAE, or a "Planned: … in the UAE" line, in en / ar / ru. */
const UAE_PLAN = [
  /\b(planned|planning|plans? to|on the roadmap|moving|move|migrat\w*|will be (hosted|kept|stored))\b[^.;]{0,60}\b(UAE|United Arab Emirates|Emirates)\b/i,
  /\b(UAE|United Arab Emirates)\b[^.;]{0,40}\b(is planned|are planned|planned|to come|is coming)\b/i,
  /(مخطّط|مخطط|نقل|ننتقل|سننقل|الانتقال)[^.؛]{0,60}الإمارات/,
  /الإمارات[^.؛]{0,40}(مخطّط|مخطط)/,
  /(план|переезд|перенос|переход)[^.;]{0,60}(ОАЭ|Эмират)/i,
  /(ОАЭ|Эмират)[^.;]{0,40}(запланир|планир)/i,
];

/**
 * A softer future line ("Coming soon: data hosted in the UAE", "Roadmap: UAE data residency"): a
 * soon / next / later / roadmap word before the UAE, in a line that also speaks of data, hosting,
 * storage or video. Without that second word ("Next: academies in the UAE") the line passes.
 */
const UAE_SOON = [
  [
    // "Coming in 2027", "coming next year", "coming later" and "from 2027" are future lines too
    /\b(coming soon|soon|next|later|roadmap|upcoming|in the future|from next year|coming\b[^.;:]{0,20}?\b(20\d\d|next year|this year|later)|(from|by) (early |mid-|late )?20\d\d)\b[^.;]{0,60}\b(UAE|United Arab Emirates|Emirates)\b/i,
    /\b(data|host\w*|stor\w*|kept|keep\w*|video|residency|region|servers?|cloud)\b/i,
  ],
  [
    /(قريب|لاحق|القادم|المقبل|خارطة الطريق|خريطة الطريق|مستقبل|هذا العام|(بحلول|اعتباراً من|اعتبارًا من|ابتداءً من) (عام )?(20\d\d|٢٠[٠-٩]{2}))[^.؛]{0,60}الإمارات/,
    // servers (خوادم / خادم) are a hosting word too: "العام المقبل: خوادمنا في الإمارات"
    /(استضاف|مستضاف|بيانات|تخزين|مخزن|مخزّن|تُخزَّن|حفظ|يُحفظ|تُحفظ|فيديو|الفيديو|إقامة|خوادم|خادم)/,
  ],
  [
    /(скоро|вскоре|далее|дальше|позже|в будущем|в этом году|дорожн|следующ|появ\w*|ожида\w*|(с|к) 20\d\d)[^.;]{0,60}(ОАЭ|Эмират)/i,
    /(данн|хран|размещ|видео|хостинг|резидент|сервер|облак)/i,
  ],
];

/** The planned-UAE words of `text`, or null. */
export function uaePlanClaim(text) {
  for (const re of UAE_PLAN) {
    const m = text.match(re);
    if (m) return m[0];
  }
  for (const [re, about] of UAE_SOON) {
    const m = text.match(re);
    if (m && about.test(text)) return m[0];
  }
  return null;
}

/** Every text segment of a page (a tag ends a segment, as a slide's list item ends its line). */
const pageSegments = (html) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "\n")
    .replace(/<\/?(bdi|b|i|em|strong|span|a)\b[^>]*>/g, "")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&[a-z#0-9]+;/g, " ")
    .split("\n")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);

const stringsOf = (value) =>
  typeof value === "string"
    ? [value]
    : value && typeof value === "object"
      ? Object.values(value).flatMap(stringsOf)
      : [];

test("the pitch states no planned move of data to the UAE, in any locale", () => {
  const found = [];
  const content = join(PITCH, "deck/content");
  for (const f of readdirSync(content).filter((n) => n.endsWith(".json")))
    for (const s of stringsOf(JSON.parse(readFileSync(join(content, f), "utf8")))) {
      const c = uaePlanClaim(s);
      if (c) found.push(`${f}: "${c}"`);
    }
  const pages = htmlFiles(join(PITCH, "public"));
  assert.ok(pages.length >= 3, "the pitch pages, every locale");
  for (const p of pages)
    for (const s of pageSegments(readFileSync(p, "utf8"))) {
      const c = uaePlanClaim(s);
      if (c) found.push(`${p.slice(ROOT.length + 1)}: "${c}"`);
    }
  assert.deepEqual(found, []);
});

test("the planned-UAE check fails on a planned move or a planned UAE line, and passes the rest", () => {
  for (const text of [
    "Data is hosted on Google Cloud in Doha, Qatar, with a planned move to AWS in the UAE; every academy is isolated at the database level.",
    "Planned: video kept in the UAE",
    "AWS in the UAE is planned.",
    "We will move academy data to the United Arab Emirates next year.",
    "البيانات مستضافة حاليًا على Google Cloud في الدوحة، قطر، مع نقل مخطّط إلى AWS في الإمارات.",
    "مخطّط له: حفظ الفيديو داخل الإمارات",
    "Данные хранятся в Google Cloud в Дохе (Катар), переезд в AWS в ОАЭ запланирован.",
    "План: видео хранится в ОАЭ",
    // softer future lines: soon / next / later / roadmap, with data, hosting, storage or video
    "Coming soon: data hosted in the UAE",
    "Next: video stays in the UAE",
    "Roadmap: UAE data residency",
    "Later this year, data goes to the UAE",
    "Upcoming: academy records stored in the United Arab Emirates",
    "قريبًا: استضافة البيانات في الإمارات",
    "لاحقًا هذا العام: حفظ الفيديو في الإمارات",
    "Скоро: хранение данных в ОАЭ",
    "В будущем видео будет размещаться в ОАЭ",
    // "coming" with a year, "next year" or "later"; servers as the topic word (en / ar / ru)
    "Coming in 2027: data hosting in the UAE",
    "Coming next year: academy data hosted in the UAE",
    "Coming later: UAE data residency",
    "From 2027: video kept in the United Arab Emirates",
    "العام المقبل: خوادمنا في الإمارات",
    "بحلول عام 2027: خوادم Academorix في الإمارات",
    "اعتبارًا من 2027: استضافة البيانات في الإمارات",
    "В следующем году: наши серверы в ОАЭ",
    "Появится в 2027 году: серверы в ОАЭ",
    "С 2027 года данные будут храниться в ОАЭ",
  ])
    assert.ok(uaePlanClaim(text), text);
  for (const text of [
    "Built in the UAE",
    "Next: built with academies in the UAE",
    "Coming soon to academies in the UAE: Arabic voice notes",
    "Coming in 2027: Arabic voice notes for academies in the UAE",
    "Founded in 2026 in the UAE",
    "العام المقبل: أكاديميات جديدة في الإمارات",
    "В следующем году: новые академии в ОАЭ",
    "Since 2026, built in the UAE; data hosted on Google Cloud in Doha, Qatar.",
    "تأسست في عام 2026 في الإمارات، والبيانات مستضافة على Google Cloud في الدوحة، قطر",
    "Основано в 2026 году в ОАЭ, данные хранятся в Дохе (Катар)",
    "قريبًا: أكاديميات جديدة في الإمارات",
    "Скоро: академии в ОАЭ и Саудовской Аравии",
    "Сделано в ОАЭ",
    "Built in the UAE for GCC academies",
    "Data is hosted on Google Cloud in Doha, Qatar. Every academy is isolated at the database level.",
    "Founding academies, a named onboarding contact, and a plan you can hold us to.",
    "صُمِّم في الإمارات لأكاديميات الخليج",
    "البيانات مستضافة على Google Cloud في الدوحة، قطر، وكل أكاديمية معزولة على مستوى قاعدة البيانات.",
    "Сделано в ОАЭ для академий Залива",
    "Данные хранятся в Google Cloud в Дохе (Катар). Каждая академия изолирована на уровне базы данных.",
  ])
    assert.equal(uaePlanClaim(text), null, text);
  // a slide's list items are separate lines: a plan item never borrows the next item's UAE
  assert.deepEqual(
    pageSegments("<li>Match report and plan versus actual</li><li>Built in the UAE</li>").map(
      uaePlanClaim,
    ),
    [null, null],
  );
});

const sources = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });

test("the landing's components, share pictures and product bar name Ireland nowhere else", () => {
  const found = [];
  for (const file of [
    ...sources(join(WEB, "src", "components", "land")),
    join(WEB, "src", "functions", "marketing", "og", "words.function.ts"),
    join(WEB, "src", "functions", "marketing", "product-bar.function.ts"),
  ])
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        const c = irelandClaim(line);
        if (c) found.push(`${file.slice(WEB.length + 1)}:${i + 1}: "${c.slice(0, 80)}"`);
      });
  assert.deepEqual(found, []);
});

test("the guard fails on AI, hosting or video in Ireland, in every form it scans", () => {
  for (const text of [
    "Academorix AI requests are processed in the EU (Ireland).",
    "Assistant questions are answered by Amazon Bedrock in Ireland.",
    "Academy data is hosted in Ireland.",
    "Pilot data is hosted in Ireland (eu-west-1).",
    "Hosting-Region: EU (Irland)",
    "تُعالَج طلبات الذكاء الاصطناعي في أيرلندا.",
    "تُستضاف بيانات الأكاديمية في أيرلندا.",
    "Запросы к ИИ обрабатываются в Ирландии.",
    "Данные академии размещены в Ирландии.",
    "托管区域：欧盟（爱尔兰）",
    // a video or clip word near the mention no longer makes it true: video does not run in Ireland
    "Academorix AI runs on Amazon Bedrock in Ireland. Video analysis is a separate add-on.",
    "Data is hosted in Ireland; coaches can upload clips.",
    "Video is hosted on Google Cloud in Doha, Qatar; if it is processed in Ireland (EU), nothing is kept there.",
    "تُستضاف المقاطع على Google Cloud في الدوحة، قطر، وإذا عُولِجت في أيرلندا (الاتحاد الأوروبي) فلا يُحتفَظ بشيء منها هناك.",
    "Видео размещено в Google Cloud в Дохе, Катар; если его обрабатывают в Ирландии (ЕС), там ничего не сохраняется.",
  ])
    assert.ok(irelandClaim(text), text);
  // a video GPU row with an Ireland region chip
  assert.equal(
    claimsIn({ vendor: "Google Cloud (video analysis, GPU)", region: "EU (Ireland)" }, "row")
      .length,
    1,
  );
  // a region chip beside an AI provider, as a sub-processor row draws it
  assert.equal(
    claimsIn({ vendor: "Amazon Web Services (Amazon Bedrock)", region: "EU (Ireland)" }, "row")
      .length,
    1,
  );
  // a hosting line in a dictionary, and a translation that adds Ireland to its English
  assert.ok(entryClaim("Academy data is hosted in Ireland.", "Daten werden in Irland gehostet."));
  assert.ok(entryClaim("Hosted in Doha, Qatar", "Gehostet in Irland"));
  // the allowance is the dictionary's bare Textract label only, never a page row beside AI
  assert.equal(entryClaim("EU (Ireland)", "ЕС (Ирландия)"), null);
  assert.ok(claimsIn({ provider: "Anthropic", location: "EU (Ireland)" }, "row").length);
});

test("the guard lets Textract and OCR in Ireland through, and nothing else", () => {
  for (const text of [
    "Amazon Web Services (Amazon Textract) — reading scanned documents an academy imports. Processed in the EU (Ireland).",
    "Document OCR runs in Ireland (eu-west-1).",
    "قراءة المستندات الممسوحة ضوئياً باستخدام Amazon Textract في أيرلندا (الاتحاد الأوروبي).",
    "Распознавание сканированных документов (Amazon Textract) выполняется в Ирландии.",
  ])
    assert.equal(irelandClaim(text), null, text);
  assert.deepEqual(
    claimsIn({ vendor: "Amazon Web Services (Amazon Textract)", region: "EU (Ireland)" }, "row"),
    [],
  );
  assert.equal(entryClaim("Hosted in Doha, Qatar", "Gehostet in Doha, Katar"), null);
});

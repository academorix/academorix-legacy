/**
 * Guardrail (landing truth, ACA-2971, CTO 1 Dec 2026; follows ACA-2970): nothing on the landing is
 * marked Live, by its status or by its words, unless production can run it.
 *
 * "Production can run it" is read from the production values in `services/lib/env-config.ts` (the
 * non-secret configuration per environment; an empty production value means "provider off"), or
 * from the owner's allow-list, `scripts/live-claims-allowlist.json` (empty today). Each gate below
 * names a feature the landing sells, the production values it needs, and where the landing shows it.
 * For a gate production cannot run, held here:
 *
 *   1. status: its add-ons read Coming whatever an Ops record says, their add-on page's hero and
 *      word entry (`fallbackStatus`) say Coming, their pricing card, comparison rows and Apps row
 *      carry the Coming chip, its providers are Coming in the integrations directory, and no node
 *      about it anywhere on the landing has a Live status;
 *   2. the landing's own list (`lib/marketing/production-config.ts`) names every add-on the price
 *      book sells for such a gate, and names nothing production can run (a stale entry fails too);
 *   3. words (gates with names): no served string names it outside a Coming context, in English and
 *      as each of the fourteen other languages renders it (the Arabic and Russian dictionaries, the
 *      twelve on-demand files in `public/i18n`); Coming is read from the English (a section, row or
 *      tile marked Coming, a comparison row with a Coming chip, a page whose hero is Coming, or an
 *      English sentence that says "coming", "will" or "not available yet"); a reviewed list of
 *      mentions that are not claims (how academies work today, a share button, a picture's
 *      description) stays allowed, each with its reason; a release note keeps its history and
 *      carries a dated correction line instead;
 *   4. the Ads connector page says what it will do, never what it does today;
 *   4a. the Apps store and the integrations hub (dev43 re-merge, ACA-2971): their documents name an
 *      app by its store id and draw its status from the catalogue when the page renders, so the
 *      guard reads that status too. Every add-on and provider of such a gate is Coming in the
 *      store's production status, whatever the Ops record says, and in the generated catalogue the
 *      store serves; a store node (an app's name, sample message or "Also useful" id) or a hub
 *      app's name counts as Coming only while the store says Coming for it;
 *   4b. what is drawn outside the documents (dev44b, ACA-2971): the store's own words for an app it
 *      does not show as Coming (its name, tagline and search words, in the source, the generated
 *      catalogue and the search index), the price book's add-on names, the priced example month on
 *      /pricing/add-ons (built from what production runs: no Coming add-on, no add-on or meter of a
 *      gate production cannot run), and the search and share description of a gate's Coming page
 *      (it is read out of context, so it says Coming itself);
 *   5. the guard fails on planted claims, and passes once production is configured or the owner
 *      allows a gate.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(WEB, "../..");
const C = "../lib/marketing/content";
const P = `${C}/docs/land`;
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(`${C}/local.ts`);
const { translate } = await import(`${C}/translate.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { CHANGELOG } = await import(`${C}/library/changelog/index.ts`);
const { WORDS } = await import(`${P}/addons.ts`);
const { ADDON_OF, ADDON_SLUGS, statusOf, titleFor } = await import(`${P}/addons-prices.ts`);
const { ADD_ONS } = await import("../lib/marketing/plan-facts.ts");
const { NOT_CONFIGURED_ADD_ONS, NOT_CONFIGURED_CHANNELS } =
  await import("../lib/marketing/production-config.ts");
const { integrationBySlug } = await import("../components/land/sections/integrations/catalogue.ts");
const { addOnChipKey } = await import(`${P}/addons-prices.ts`);
const { storeAppStatus } = await import("../lib/apps-store/store-status.ts");
const { STORE_APP_SOURCES } = await import("../lib/apps-store/catalogue-source.ts");
const { storeAppId } = await import("../lib/apps-store/catalogue.ts");
const { HUB_APP_OF } = await import("../lib/apps-store/hub.ts");
const STORE_CATALOGUE = JSON.parse(
  readFileSync(resolve(WEB, "lib/apps-store/catalogue.generated.json"), "utf8"),
);
const STORE_SEARCH = JSON.parse(
  readFileSync(resolve(WEB, "lib/apps-store/search.generated.json"), "utf8"),
);
const { EXAMPLE_USAGE } = await import("../lib/marketing/prices/example.ts");

const TWELVE = ["hi", "ur", "bn", "ml", "fil", "fa", "zh-hans", "fr", "es", "pt-br", "de", "tr"];
const ENV_CONFIG = readFileSync(resolve(ROOT, "services/lib/env-config.ts"), "utf8");
const ALLOWLIST = JSON.parse(
  readFileSync(resolve(WEB, "scripts/live-claims-allowlist.json"), "utf8"),
);

/**
 * What the landing sells that production must be configured for. `config`: the constants of
 * `env-config.ts` whose production value must be set; `names`: the words that name it on the page
 * (English, Arabic, Russian), for the words check; `channel`: its entry in `NOT_CONFIGURED_CHANNELS`.
 */
const GATES = [
  {
    key: "whatsapp",
    what: "WhatsApp messages to families and the Own WhatsApp number add-on",
    config: ["WHATSAPP_PHONE_NUMBER_ID"],
    addOns: ["whatsapp_number"],
    providers: ["whatsapp"],
    channel: "whatsapp",
    names: /whats\s?app|واتس\s?اب|واتساب|ватсап/i,
  },
  {
    key: "ads-connector",
    what: "The Ads connector: boosts on Facebook and Instagram from the academy's Meta ad account",
    config: ["META_ADS_APP_ID"],
    addOns: ["ads_connector"],
    providers: ["meta", "tiktok"],
  },
];

/** The production value of a constant of `env-config.ts`: a plain string, or an object's `production`. */
function productionValue(name, source = ENV_CONFIG) {
  const m = new RegExp(`\\bconst ${name}\\b[^=]*=\\s*`).exec(source);
  assert.ok(m, `${name} is not a constant of services/lib/env-config.ts`);
  const rest = source.slice(m.index + m[0].length);
  if (rest.startsWith('"')) return /^"([^"]*)"/.exec(rest)[1];
  assert.ok(rest.startsWith("{"), `${name}: neither a string nor an object of environments`);
  const body = rest.slice(0, rest.indexOf("}") + 1);
  const p = /\bproduction:\s*"([^"]*)"/.exec(body);
  assert.ok(p, `${name} has no production value`);
  return p[1];
}

/** True when production can run the gate: every value set, or the owner allowed it. */
const isLive = (gate, source = ENV_CONFIG, allow = ALLOWLIST) =>
  gate.config.every((c) => productionValue(c, source) !== "") ||
  allow.live.some((e) => e.gate === gate.key);

/* ─── status ──────────────────────────────────────────────────────────────────────────────── */

const ALL_DOCS = Object.values(LOCAL_DOCS).flat();
const ROOTS = [...ALL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS];
const pageOf = (slug) => ALL_DOCS.find((d) => d.path === `/pricing/add-ons/${slug}`);
/** The add-on page of a price book id. */
const slugOf = (id) => ADDON_SLUGS.find((s) => ADDON_OF[s] === id);
/** The names a row or a card gives an add-on: the price book's and the page's. */
const namesOf = (id) => new Set([ADD_ONS[id].name, titleFor(slugOf(id))]);

const saysLive = (status) =>
  status === "shipped" || status === "live" || (status && status.kind === "live");

/** Every node (with its document) that is about one of the gate's add-ons or providers. */
function nodesAbout(gate, roots = ROOTS) {
  const slugs = gate.addOns.map(slugOf);
  const out = [];
  const about = (o) =>
    gate.addOns.includes(o.id) ||
    gate.addOns.includes(o.addOn) ||
    slugs.includes(o.slug) ||
    gate.providers.includes(o.provider) ||
    (typeof o.slug === "string" && gate.providers.includes(o.slug) && "status" in o);
  for (const doc of roots)
    (function walk(v) {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") {
        if (about(v)) out.push({ doc, node: v });
        Object.values(v).forEach(walk);
      }
    })(doc);
  return out;
}

/** The status claims of a gate: nodes about it that say Live, and the named places that must be Coming. */
function statusClaims(gate, roots = ROOTS) {
  const out = [];
  const id = (d) => d?._id ?? d?.path ?? "?";
  for (const { doc, node } of nodesAbout(gate, roots))
    if (saysLive(node.status)) out.push(`${id(doc)}: ${node.slug ?? node.id} is Live`);
  for (const addOn of gate.addOns) {
    const slug = slugOf(addOn);
    const names = namesOf(addOn);
    for (const record of [null, "live", "beta_invite", "coming"])
      if (statusOf(slug, "live", record) !== "coming")
        out.push(`statusOf(${slug}, record ${record}) is not Coming`);
    if (WORDS.find((w) => w.slug === slug)?.fallbackStatus !== "coming")
      out.push(`${slug}: fallbackStatus is not coming`);
    const page = roots.find((d) => d.path === `/pricing/add-ons/${slug}`);
    const hero = page?.sections.find((s) => s.slug === slug && s.capsule);
    if (page && hero?.status !== "coming") out.push(`${slug}: the page's hero is not Coming`);
    // A pricing card with no status is Live (`addon-status-overlay.ts`).
    for (const d of roots)
      for (const s of d.sections ?? []) {
        for (const c of s.land?.items ?? [])
          if (c.id === addOn && c.status !== "coming")
            out.push(`${id(d)}: the ${addOn} card has no Coming chip`);
        // A price table row (`name`, its own status) and a comparison row (`feature`, its chip in
        // `priceGroup.statuses`).
        for (const r of (s.groups ?? []).flatMap((g) => g.rows ?? [])) {
          if (names.has(r.name) && r.status?.kind !== "coming")
            out.push(`${id(d)}: the ${addOn} row is not Coming`);
          if (
            names.has(r.feature) &&
            !s.priceGroup?.statuses?.some((x) => x.feature === r.feature && x.status === "coming")
          )
            out.push(`${id(d)}: the ${addOn} comparison row has no Coming chip`);
        }
      }
  }
  for (const p of gate.providers) {
    const e = integrationBySlug(p);
    if (e && e.status !== "coming") out.push(`integrations: ${p} is ${e.status}`);
  }
  return out;
}

/* ─── the Apps store and the hub ──────────────────────────────────────────────────────────── */

/** An Ops record that says Live for every add-on page: the worst case for a status. */
const ALL_LIVE_RECORD = new Map(ADDON_SLUGS.map((s) => [addOnChipKey(s), "live"]));

/**
 * True when the store shows the app as Coming in production whatever the Ops record says: its
 * status source (`storeAppStatus`) with no record and with a record that says Live everywhere, and
 * the generated catalogue the store serves.
 */
function storeComingInProduction(ref) {
  const id = storeAppId(ref);
  const entry = STORE_CATALOGUE.entries.find((e) => e.id === id);
  return (
    [null, ALL_LIVE_RECORD].every(
      (record) => storeAppStatus(ref, "production", { record }) === "coming",
    ) && entry?.availability.production.status === "coming"
  );
}

/**
 * What the store and the hub show as Coming in production: `apps`, the store ids; `hubApps`, the
 * hub's apps whose every connection is Coming (the hub writes "In the app: <name>" only under its
 * connections' cards, each with the connection's own status).
 */
function storeComing() {
  const apps = new Set(
    STORE_APP_SOURCES.filter((row) => storeComingInProduction(row.ref)).map((row) =>
      storeAppId(row.ref),
    ),
  );
  const hubApps = new Set();
  for (const key of new Set(Object.values(HUB_APP_OF)))
    if (Object.entries(HUB_APP_OF).every(([slug, app]) => app !== key || apps.has(slug)))
      hubApps.add(key);
  return { apps, hubApps };
}
const STORE = storeComing();

/** The store's claims of a gate: an add-on or provider the store does not show as Coming. */
function storeClaims(gate, store = STORE) {
  const out = [];
  for (const id of gate.addOns) {
    const sid = storeAppId({ kind: "addOn", id });
    if (STORE_APP_SOURCES.some((r) => storeAppId(r.ref) === sid) && !store.apps.has(sid))
      out.push(`store: ${sid} is not Coming in production`);
  }
  for (const slug of gate.providers)
    if (STORE_APP_SOURCES.some((r) => storeAppId(r.ref) === slug) && !store.apps.has(slug))
      out.push(`store: ${slug} is not Coming in production`);
  return out;
}

/** A store or hub node whose words the page draws beside the store's Coming status. */
const isStoreComingNode = (o, store) =>
  (typeof o.addOn === "string" && store.apps.has(o.addOn)) ||
  (typeof o.app === "string" && store.apps.has(o.app)) ||
  // A hub app's name (`integrationsApps.apps`): { key, name } and nothing else.
  (typeof o.key === "string" &&
    typeof o.name === "string" &&
    store.hubApps.has(o.key) &&
    Object.keys(o).every((k) => k === "_key" || k === "key" || k === "name"));

/* ─── words ───────────────────────────────────────────────────────────────────────────────── */

/**
 * Mentions that name a gate without saying it works today, each reviewed (ACA-2971). `en` is the
 * exact English string or a pattern; anything else naming the gate is a claim.
 */
const MENTIONS = [
  {
    en: /\bWhatsApp groups?\b|Spreadsheets (?:and|\+) WhatsApp|WhatsApp reminders and a spreadsheet|Chasing fees on WhatsApp/,
    // A translation may name the group chat where the English says "group chat" (Arabic football hero).
    shown: /مجموع(?:ة|ات) واتساب|групп\S* (?:в )?WhatsApp/i,
    why: "how academies run today, before Academorix: the problem, not a channel we offer",
  },
  {
    en: "Share on WhatsApp",
    why: "a share link on a library page: it opens the visitor's own WhatsApp, nothing of ours",
  },
  {
    en: /^(?:A household with two guardians, a grandparent invited by WhatsApp|Channel settings with the app, push, email, text messages through Unifonic and WhatsApp|Billing and usage in the console: athletes, AI credits, SMS, storage and WhatsApp)/,
    why: "the description of a generated product frame that still draws WhatsApp: the words describe the picture for people who cannot see it; the frames are redrawn at the next shot run (finding of ACA-2971)",
  },
];

const isMention = (en, shown = en) =>
  MENTIONS.some(
    (m) => (typeof m.en === "string" ? m.en === en : m.en.test(en)) || m.shown?.test(shown),
  );

/** An English sentence that says the thing is not here yet. */
const SAYS_COMING =
  /\bcoming\b|\bwill\b|\bnot (?:available|live|on sale) yet\b|\bnot yet\b|\bon the way\b/i;

/** Ids, keys, links and picture files are not words on the page. */
const NOT_WORDS = new Set([
  "_type",
  "_key",
  "_id",
  "_ref",
  "href",
  "src",
  "anchor",
  "id",
  "key",
  "icon",
  "path",
  "slug",
  "list",
  "url",
  "provider",
]);

/** True when this node marks its own words, and everything under it, as Coming. */
const isComingNode = (o, store = STORE) =>
  isStoreComingNode(o, store) ||
  o.status === "coming" ||
  o.status?.kind === "coming" ||
  o.coming === true ||
  o.label === "Coming" ||
  (typeof o.body === "string" && /^Coming\b/.test(o.body)) ||
  (Array.isArray(o.providers) &&
    o.providers.length > 0 &&
    o.providers.every((p) => p && typeof p === "object" && p.coming === true));

/** A whole document that is Coming: an add-on page whose hero is Coming, a Coming provider's page. */
function isComingDoc(doc) {
  const path = typeof doc?.path === "string" ? doc.path : "";
  const addOn = /^\/pricing\/add-ons\/([^/]+)$/.exec(path)?.[1];
  if (addOn)
    return doc.sections?.some((s) => s.slug === addOn && s.capsule && s.status === "coming");
  const provider = /^\/integrations\/([^/]+)$/.exec(path)?.[1];
  return provider ? integrationBySlug(provider)?.status === "coming" : false;
}

/** Comparison rows with a Coming chip in this document (`priceGroup.statuses`). */
function comingFeatures(doc) {
  const out = new Set();
  (function walk(v) {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const s of v.statuses ?? []) if (s?.status === "coming") out.add(s.feature);
      Object.values(v).forEach(walk);
    }
  })(doc);
  return out;
}

/**
 * The served strings of `shown` (a rendering of `en`) outside a Coming context, each with its
 * English source. Coming is read from the English (the same shape), so a translation counts as
 * Coming like its source.
 */
function served(
  shown,
  en,
  features,
  path = "",
  coming = false,
  key = undefined,
  out = [],
  store = STORE,
) {
  if (typeof shown === "string") {
    const source = typeof en === "string" ? en : shown;
    if (!coming && !features.has(source)) out.push({ path, text: shown, en: source });
    return out;
  }
  if (Array.isArray(shown)) {
    // A list of provider ids ("providers": ["twilio", "whatsapp"]) is marks, not words.
    if (key === "providers" && shown.every((x) => typeof x === "string")) return out;
    shown.forEach((v, i) => {
      // An "Also useful" id the store shows as Coming is drawn as that app's Coming card.
      if (key === "also" && typeof v === "string" && store.apps.has(v)) return;
      served(v, en?.[i], features, `${path}[${i}]`, coming, key, out, store);
    });
    return out;
  }
  if (shown && typeof shown === "object") {
    const source = en ?? shown;
    // A comparison row whose feature carries the Coming chip: its cells are Coming too.
    const here = coming || isComingNode(source, store) || features.has(source.feature);
    for (const [k, v] of Object.entries(shown)) {
      if (NOT_WORDS.has(k)) continue;
      served(v, en?.[k], features, path ? `${path}.${k}` : k, here, k, out, store);
    }
  }
  return out;
}

/** The word claims of one gate in one rendering of the documents: `<lang> <doc> <path>: <text>`. */
function wordClaims(gate, roots, dict, lang, store = STORE) {
  const out = [];
  for (const doc of roots) {
    if (isComingDoc(doc)) continue;
    const shown = dict ? translate(doc, dict).value : doc;
    for (const { path, text, en } of served(
      shown,
      doc,
      comingFeatures(doc),
      "",
      false,
      undefined,
      [],
      store,
    ))
      // A price token names its add-on ({{price:addon.whatsapp_number.pro}}): that is a price, not words.
      if (
        gate.names.test(text.replace(/\{\{[^}]*\}\}/g, "")) &&
        !SAYS_COMING.test(en) &&
        !isMention(en, text)
      )
        out.push(`${lang} ${doc?._id ?? doc?.path ?? "?"} ${path}: ${text}`);
  }
  return out;
}

/** A release note that names the gate carries a dated correction line (history is never rewritten). */
const CORRECTION = /\*\*Correction, \d{1,2} [A-Z][a-z]+ \d{4}:\*\*/;
function changelogClaims(gate, entries = CHANGELOG) {
  const out = [];
  for (const e of entries) {
    const words = (doc) =>
      [doc.title, doc.summary, ...doc.body.map((b) => b.children.map((c) => c.text).join(""))].join(
        "\n",
      );
    const en = words(e.en);
    if (!gate.names.test(en)) continue;
    const corrected = e.en.body.some((b) => {
      const line = b.children.map((c) => (c.marks?.includes("strong") ? `**${c.text}**` : c.text));
      const text = line.join("");
      return CORRECTION.test(text) && gate.names.test(text);
    });
    if (!corrected) out.push(`changelog ${e.en.slug}: names ${gate.key} with no dated correction`);
    for (const l of ["ar", "ru"])
      if (e[l].body.length !== e.en.body.length)
        out.push(`changelog ${e.en.slug} (${l}): the correction line is missing`);
  }
  return out;
}

const dictionaryOf = (lang) =>
  JSON.parse(readFileSync(resolve(WEB, "public/i18n", `${lang}.json`), "utf8"));

/* ─── the Ads connector page ──────────────────────────────────────────────────────────────── */

/** Words that say the Ads connector does something today (ACA-2971: future tense or Coming only). */
const ADS_PRESENT =
  /(?<!will )\b(?:pays|becomes|is reported|comes? back|lands? in|holds)\b|\bWe help you promote\b|\bis Live\b|^Boosts? (?:on|a)\b|^Works with Meta\b/;
/** The frames of the page (an example drawer, an example ad, example results): pictures, not claims. */
const ADS_FRAMES = new Set([
  "boost",
  "connect",
  "promote",
  "consent",
  "results",
  "alt",
  "quote",
  "source",
  "sentAlt",
  "neverAlt",
  "payee",
  "never",
]);

function adsPresentTense(doc) {
  const out = [];
  (function walk(v, path) {
    if (typeof v === "string") {
      if (ADS_PRESENT.test(v)) out.push(`${path}: ${v}`);
    } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        // A question ("Who pays for the ads?") asks; only answers and statements claim.
        if (NOT_WORDS.has(k) || k === "q" || (ADS_FRAMES.has(k) && path.startsWith("sections")))
          continue;
        walk(x, path ? `${path}.${k}` : k);
      }
  })({ seo: doc.seo, sections: doc.sections.filter((s) => s._type !== "addOnRelated") }, "");
  return out;
}

/* ─── outside the documents: store words, price book names, the example month, share text ──── */

/** The words of a store app (`{ en, ar }` name and tagline, `{ en: [], ar: [] }` search words). */
function appWords(app) {
  const out = [];
  for (const field of ["name", "tagline", "searchWords"]) {
    const v = app?.[field];
    if (!v || typeof v !== "object") continue;
    const en = [v.en].flat().filter((x) => typeof x === "string");
    for (const lang of Object.keys(v))
      [v[lang]].flat().forEach((text, i) => {
        if (typeof text === "string") out.push({ field, lang, text, en: en[i] ?? en[0] ?? text });
      });
  }
  return out;
}

/**
 * The store's own words that name a gate for an app the store does not show as Coming in
 * production (Premium support's "a WhatsApp line" tagline, dev44b). Read in the source rows, the
 * generated catalogue the store serves and the search index; Coming is read from the English, as
 * for the documents.
 */
function catalogueClaims(
  gate,
  { sources = STORE_APP_SOURCES, catalogue = STORE_CATALOGUE, search = STORE_SEARCH } = {},
  store = STORE,
) {
  const out = [];
  const check = (where, id, app, coming) => {
    if (coming) return;
    for (const w of appWords(app))
      if (gate.names.test(w.text) && !SAYS_COMING.test(w.en))
        out.push(`${where} ${id} ${w.field}.${w.lang}: ${w.text}`);
  };
  for (const row of sources) {
    const id = storeAppId(row.ref);
    check("store source", id, row, store.apps.has(id));
  }
  for (const e of catalogue.entries ?? [])
    check("store catalogue", e.id, e, e.availability?.production?.status === "coming");
  for (const e of search.apps ?? []) check("store search", e.id, e, store.apps.has(e.id));
  return out;
}

/**
 * Price book add-on names that name a gate, for an add-on on sale that is not the gate's own (the
 * name the console, the Ops calculator and invoices show: Premium support's "WhatsApp line").
 */
function priceBookClaims(gate, addOns = ADD_ONS, notConfigured = NOT_CONFIGURED_ADD_ONS) {
  const out = [];
  for (const [id, a] of Object.entries(addOns))
    if (
      !gate.addOns.includes(id) &&
      a.launchState === "live" &&
      !notConfigured.includes(id) &&
      gate.names.test(a.name) &&
      !SAYS_COMING.test(a.name)
    )
      out.push(`price book ${id}: ${a.name}`);
  return out;
}

/**
 * The priced example month (`lib/marketing/prices/example.ts`) uses what production runs only: no
 * add-on of a gate production cannot run, and no meter of its channel (`whatsapp.*`).
 */
function exampleClaims(gate, usage = EXAMPLE_USAGE) {
  const out = [];
  for (const a of usage.addOns ?? [])
    if (gate.addOns.includes(a.id)) out.push(`example month: add-on ${a.id}`);
  if (gate.channel)
    for (const m of Object.keys(usage.meters ?? {}))
      if (m.startsWith(`${gate.channel}.`)) out.push(`example month: meter ${m}`);
  return out;
}

/** Any add-on in the example month that is not on sale (Coming or unlisted) or not configured. */
function exampleOffSale(usage = EXAMPLE_USAGE, addOns = ADD_ONS) {
  return (usage.addOns ?? [])
    .filter((a) => addOns[a.id]?.launchState !== "live" || NOT_CONFIGURED_ADD_ONS.includes(a.id))
    .map((a) => `example month: ${a.id} is not on sale in production`);
}

/**
 * The search and share description of a gate's Coming page (its add-on pages and provider pages).
 * The page itself is Coming, but its description is read out of context (a search result, a link
 * preview), so it says Coming itself (Own WhatsApp number, dev44b).
 */
function shareClaims(gate, roots = ROOTS) {
  const out = [];
  const paths = [
    ...gate.addOns.map((id) => `/pricing/add-ons/${slugOf(id)}`),
    ...gate.providers.map((p) => `/integrations/${p}`),
  ];
  for (const doc of roots) {
    if (!paths.includes(doc?.path)) continue;
    const d = doc.seo?.description;
    if (typeof d === "string" && !SAYS_COMING.test(d))
      out.push(`${doc.path} seo.description: ${d}`);
  }
  return out;
}

/* ─── tests ───────────────────────────────────────────────────────────────────────────────── */

test("each gate's production values are read from env-config.ts; the allow-list is the owner's", () => {
  for (const gate of GATES)
    for (const c of gate.config) assert.equal(typeof productionValue(c), "string");
  assert.ok(Array.isArray(ALLOWLIST.live), "live is a list");
  for (const e of ALLOWLIST.live) {
    assert.ok(
      GATES.some((g) => g.key === e.gate),
      `unknown gate ${e.gate}`,
    );
    assert.match(e.approved ?? "", /^\d{4}-\d{2}-\d{2}$/, `${e.gate}: the owner's date`);
    assert.ok((e.why ?? "").length > 10, `${e.gate}: the owner's reason`);
  }
});

test("status: a gate production cannot run is Coming everywhere it is listed", () => {
  for (const gate of GATES.filter((g) => !isLive(g)))
    assert.deepEqual(statusClaims(gate), [], gate.key);
});

test("status: the Apps store and the hub show it Coming in production too, whatever the Ops record says", () => {
  for (const gate of GATES.filter((g) => !isLive(g))) {
    assert.deepEqual(storeClaims(gate), [], gate.key);
    for (const p of gate.providers)
      if (HUB_APP_OF[p]) assert.ok(STORE.apps.has(p), `hub: ${p} is not Coming`);
  }
  // The hub's WhatsApp app is Coming: its one connection is.
  assert.ok(STORE.hubApps.has("whatsapp"));
});

test("the landing's not-configured list matches production: every unrun add-on on sale, nothing else", () => {
  for (const gate of GATES) {
    const live = isLive(gate);
    for (const id of gate.addOns) {
      // The price book's Coming (off sale) already makes it Coming; only an add-on on sale needs the list.
      const onSale = ADD_ONS[id].launchState === "live";
      assert.equal(NOT_CONFIGURED_ADD_ONS.includes(id), onSale && !live, `${gate.key}: ${id}`);
    }
    if (gate.channel)
      assert.equal(NOT_CONFIGURED_CHANNELS.includes(gate.channel), !live, `${gate.key}: channel`);
  }
});

test("words, English: nothing names a gate production cannot run outside Coming", () => {
  for (const gate of GATES.filter((g) => g.names && !isLive(g))) {
    assert.deepEqual(wordClaims(gate, ROOTS, null, "en"), [], gate.key);
    assert.deepEqual(changelogClaims(gate), [], gate.key);
  }
});

test("words, Arabic and Russian as served: none either", () => {
  for (const gate of GATES.filter((g) => g.names && !isLive(g)))
    for (const [lang, dict] of [
      ["ar", AR],
      ["ru", RU],
    ])
      assert.deepEqual(wordClaims(gate, ROOTS, dict, lang), [], `${gate.key} ${lang}`);
});

test("words, the twelve on-demand languages as served: none either", () => {
  for (const gate of GATES.filter((g) => g.names && !isLive(g)))
    for (const lang of TWELVE)
      assert.deepEqual(
        wordClaims(gate, ROOTS, dictionaryOf(lang), lang),
        [],
        `${gate.key} ${lang}`,
      );
});

test("words outside the documents: the store's words and the price book's names, none either", () => {
  for (const gate of GATES.filter((g) => g.names && !isLive(g))) {
    assert.deepEqual(catalogueClaims(gate), [], gate.key);
    assert.deepEqual(priceBookClaims(gate), [], gate.key);
  }
});

test("the priced example month uses what production runs only", () => {
  assert.deepEqual(exampleOffSale(), []);
  for (const gate of GATES.filter((g) => !isLive(g)))
    assert.deepEqual(exampleClaims(gate), [], gate.key);
});

test("a gate's Coming page says Coming in its search and share description", () => {
  for (const gate of GATES.filter((g) => !isLive(g)))
    assert.deepEqual(shareClaims(gate), [], gate.key);
});

test("the Ads connector page says what it will do, never what it does today", () => {
  const doc = pageOf("ads-connector");
  assert.ok(doc, "no Ads connector page");
  assert.deepEqual(adsPresentTense(doc), []);
  assert.match(doc.seo.description, /^Coming: /);
  assert.equal(WORDS.find((w) => w.slug === "ads-connector").fallbackStatus, "coming");
});

test("the reviewed mentions each say why, and each is still on the site", () => {
  const english = new Set();
  (function walk(v) {
    if (typeof v === "string") english.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  })(ROOTS);
  for (const m of MENTIONS) {
    assert.ok(m.why.length > 20, `${m.en}: no reason`);
    const used = [...english].some((s) => (typeof m.en === "string" ? m.en === s : m.en.test(s)));
    assert.ok(used, `${m.en} is no longer on the site: take it off the list`);
  }
});

test("the guard fails on planted claims and passes Coming, a configured production or the owner's yes", () => {
  const [whatsapp, ads] = GATES;
  const page = (sections, extra = {}) => ({
    _id: "plant",
    _type: "page",
    path: "/plant",
    sections,
    ...extra,
  });

  // Words: a WhatsApp channel in a checklist, in English and in Arabic; Coming wording passes.
  const list = (items) => page([{ _type: "moduleChecklist", groups: [{ title: "Reach", items }] }]);
  assert.equal(
    wordClaims(whatsapp, [list([{ text: "Push, email and WhatsApp" }])], null, "en").length,
    1,
  );
  const ar = { strings: { "Push and email": "إشعارات وبريد وواتساب" }, marks: {} };
  assert.equal(wordClaims(whatsapp, [list([{ text: "Push and email" }])], ar, "ar").length, 1);
  assert.equal(
    wordClaims(whatsapp, [list([{ text: "WhatsApp is coming." }])], null, "en").length,
    0,
  );
  assert.equal(
    wordClaims(
      whatsapp,
      [list([{ text: "Family invites by WhatsApp", status: "coming" }])],
      null,
      "en",
    ).length,
    0,
  );
  // A works-with tile: Live fails, Coming passes.
  const tiles = (p) =>
    page([{ _type: "growProviders", rows: [{ title: "Chat", body: "x", providers: [p] }] }]);
  assert.equal(wordClaims(whatsapp, [tiles({ name: "WhatsApp" })], null, "en").length, 1);
  assert.equal(
    wordClaims(whatsapp, [tiles({ name: "WhatsApp", coming: true })], null, "en").length,
    0,
  );
  // A comparison row: without its Coming chip it fails.
  const compare = (statuses) =>
    page([
      {
        _type: "pricingComparison",
        priceGroup: { statuses },
        groups: [{ rows: [{ feature: "WhatsApp messages" }] }],
      },
    ]);
  assert.equal(wordClaims(whatsapp, [compare([])], null, "en").length, 1);
  assert.equal(
    wordClaims(
      whatsapp,
      [compare([{ feature: "WhatsApp messages", status: "coming" }])],
      null,
      "en",
    ).length,
    0,
  );

  // The Apps store and the hub: their names count as Coming only while the store says Coming.
  const NONE = { apps: new Set(), hubApps: new Set() };
  const store = page([
    {
      _type: "appsStoreHome",
      addOnNames: [{ addOn: "whatsapp-number", name: "Own WhatsApp number" }],
      categories: {
        items: [
          {
            also: ["whatsapp-number"],
            stages: [{ app: "whatsapp-number", fragment: { via: "WhatsApp" } }],
          },
        ],
      },
    },
    { _type: "integrationsApps", apps: [{ key: "whatsapp", name: "WhatsApp" }] },
  ]);
  // the add-on id and name, the also id, the stage id and its words, the hub name
  assert.equal(wordClaims(whatsapp, [store], null, "en", NONE).length, 6);
  assert.equal(wordClaims(whatsapp, [store], null, "en").length, 0);
  assert.ok(storeClaims(whatsapp, NONE).length > 0, "a store that says Live fails");
  assert.deepEqual(storeClaims(whatsapp), []);

  // Status: a Live pricing card, a Live related card.
  const card = page([
    { _type: "pricingAddOns", land: { items: [{ id: "whatsapp_number", facts: [] }] } },
  ]);
  assert.ok(statusClaims(whatsapp, [card]).some((c) => c.includes("no Coming chip")));
  const related = page([
    { _type: "addOnRelated", items: [{ slug: "whatsapp-number", status: "shipped" }] },
  ]);
  assert.ok(statusClaims(whatsapp, [related]).some((c) => c.includes("is Live")));

  // Premium support's store tagline and price book name with a WhatsApp line (dev44b); "(coming)"
  // passes; the same words on an app the store shows as Coming pass.
  const support = (tagline) => ({
    sources: [
      {
        ref: { kind: "addOn", id: "premium_support" },
        name: { en: "Premium support", ar: "الدعم المميز" },
        tagline: { en: tagline, ar: "ردود خلال 4 ساعات وخط واتساب ومراجعة كل ثلاثة أشهر." },
        searchWords: { en: ["support"], ar: ["دعم"] },
      },
    ],
    catalogue: { entries: [] },
    search: { apps: [] },
  });
  const line = support("Answers within 4 hours, a WhatsApp line and a quarterly review.");
  assert.equal(catalogueClaims(whatsapp, line, NONE).length, 2, "the English and the Arabic");
  assert.equal(
    catalogueClaims(
      whatsapp,
      support("Answers within 4 hours, a WhatsApp line (coming) and a quarterly review."),
      NONE,
    ).length,
    0,
  );
  assert.equal(
    catalogueClaims(whatsapp, line, { apps: new Set(["premium-support"]), hubApps: new Set() })
      .length,
    0,
  );
  assert.equal(
    catalogueClaims(
      whatsapp,
      {
        sources: [],
        catalogue: {
          entries: [
            {
              id: "premium-support",
              availability: { production: { status: "live" } },
              tagline: { en: "Answers within 4 hours and a WhatsApp line." },
            },
          ],
        },
        search: { apps: [] },
      },
      NONE,
    ).length,
    1,
    "the generated catalogue is read too",
  );
  assert.equal(
    catalogueClaims(
      whatsapp,
      {
        sources: [],
        catalogue: { entries: [] },
        search: {
          apps: [
            {
              id: "premium-support",
              tagline: { en: "Answers within 4 hours and a WhatsApp line." },
            },
          ],
        },
      },
      NONE,
    ).length,
    1,
    "and the search index",
  );
  const book = (name) => ({ premium_support: { name, launchState: "live" } });
  assert.equal(
    priceBookClaims(
      whatsapp,
      book("Premium support (4 h response, WhatsApp line, quarterly review)"),
    ).length,
    1,
  );
  assert.equal(
    priceBookClaims(whatsapp, book("Premium support (4 h response, quarterly review)")).length,
    0,
  );
  // The gate's own add-on keeps its name (it is Coming by status).
  assert.equal(
    priceBookClaims(whatsapp, {
      whatsapp_number: { name: "Own WhatsApp number", launchState: "live" },
    }).length,
    0,
  );

  // The priced example month with Own WhatsApp number and WhatsApp messages in it; a Coming add-on.
  const month = {
    addOns: [{ id: "email_sender" }, { id: "whatsapp_number" }],
    meters: { "ai.credits": 1, "whatsapp.utility.ae": 900 },
  };
  assert.deepEqual(exampleClaims(whatsapp, month), [
    "example month: add-on whatsapp_number",
    "example month: meter whatsapp.utility.ae",
  ]);
  assert.equal(exampleClaims(whatsapp, { addOns: [{ id: "email_sender" }], meters: {} }).length, 0);
  assert.equal(exampleOffSale(month).length, 1, "Own WhatsApp number is not configured");
  assert.equal(exampleOffSale({ addOns: [{ id: "ads_connector" }] }).length, 1, "Coming");
  // Its row naming Own WhatsApp number is a word claim again (no reviewed mention any more).
  const exampleRow = page([
    {
      _type: "pricingBestPrice",
      example: { rows: [{ label: "Own email sender, own WhatsApp number, extra branch" }] },
    },
  ]);
  assert.equal(wordClaims(whatsapp, [exampleRow], null, "en").length, 1);

  // A Coming page's share description in the present tense.
  const share = (description) => [
    {
      _id: "plant",
      path: "/pricing/add-ons/whatsapp-number",
      seo: { description },
      sections: [{ slug: "whatsapp-number", capsule: {}, status: "coming" }],
    },
  ];
  assert.equal(
    shareClaims(whatsapp, share("Messages to families from your academy's own number.")).length,
    1,
  );
  assert.equal(
    shareClaims(whatsapp, share("Coming: messages to families will come from your number.")).length,
    0,
  );

  // A release note without its correction.
  const note = (points) => ({
    en: {
      slug: "plant",
      title: "t",
      summary: "s",
      body: points.map((t) => ({ children: [{ text: t }] })),
    },
    ar: { body: points.map(() => ({})) },
    ru: { body: points.map(() => ({})) },
  });
  assert.equal(changelogClaims(whatsapp, [note(["Send WhatsApp messages."])]).length, 1);
  assert.equal(
    changelogClaims(whatsapp, [
      note([
        "Send WhatsApp messages.",
        "**Correction, 1 December 2026:** WhatsApp is not available yet.",
      ]),
    ]).length,
    0,
  );

  // The Ads connector page in the present tense.
  const adsPage = (body) => ({
    seo: { description: "Coming: x" },
    sections: [{ _type: "aoAdsMoney", body }],
  });
  assert.equal(
    adsPresentTense(adsPage("We help you promote. Every boost is paid to Meta.")).length,
    1,
  );
  assert.equal(adsPresentTense(adsPage("Your academy pays Meta directly.")).length, 1);
  assert.equal(adsPresentTense(adsPage("Your academy will pay Meta directly.")).length, 0);

  // Production configured, or the owner's yes: the gate is live and the guard lets it be.
  const configured = ENV_CONFIG.replace(
    /(const WHATSAPP_PHONE_NUMBER_ID = \{[^}]*production: )""/,
    '$1"123456789"',
  );
  assert.notEqual(configured, ENV_CONFIG, "the plant found the constant");
  assert.equal(isLive(whatsapp, configured), true);
  assert.equal(isLive(whatsapp), false, "production has no WhatsApp number today");
  assert.equal(isLive(ads, ENV_CONFIG, { live: [{ gate: "ads-connector" }] }), true);
});

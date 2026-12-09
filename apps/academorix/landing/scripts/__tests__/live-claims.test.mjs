/**
 * Guardrail (landing truth, ACA-2971, CTO 1 Dec 2026; follows ACA-2970): nothing on the landing is
 * marked Live, by its status or by its words, unless production can run it.
 *
 * "Production can run it" is read from the production values in `services/platform/service-kit/env-config.ts` (the
 * non-secret configuration per environment; an empty production value means "provider off"), or
 * from the owner's allow-list, `scripts/live-claims-allowlist.json` (empty today). Each gate below
 * names a feature the landing sells, the production values it needs, and where the landing shows it.
 * For a gate production cannot run, held here:
 *
 *   1. status: its add-ons read Coming whatever an Ops record says, their add-on page's hero and
 *      word entry (`fallbackStatus`) say Coming, their pricing card, comparison rows and Apps row
 *      carry the Coming chip, its providers are Coming in the integrations directory, and no node
 *      about it anywhere on the landing has a Live status;
 *   2. the landing's own list (`src/functions/marketing/production-config.function.ts`) names every add-on the price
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
 *   4c. per environment (lt5, ACA-2971): the landing reads PRODUCTION's configuration in every
 *      environment, while the Apps store and the console's server read their own environment's
 *      (`addOnEnvConfig` in `@academorix/domain`, the values env-config.ts selects; staging has
 *      Meta's test WhatsApp number, so its store offers Own WhatsApp number). The search index
 *      draws no Coming chip, so a Coming app of a gate says Coming in its own tagline;
 *   4d. tiles (lt5): a works-with tile a gate names (Google Analytics on the Marketing tour: no
 *      academy can enter its own GA4 measurement id, and the platform's id is empty in production)
 *      carries the Coming chip;
 *   4e. invoices (lt5, ACA-2946): while the company facts say Figentra is not VAT-registered
 *      (`VAT_REGISTERED`), no served string outside the legal texts says "VAT invoice", "tax
 *      invoice" or "فواتير ضريبة", in English, Arabic, Russian or the twelve;
 *   4f. every Coming app (lt6, ACA-2971), not only a gate's: the set is read from the generated
 *      catalogue's availability per environment, the one status source (`storeAppStatus`) and the
 *      landing's not-configured list (`NOT_CONFIGURED_ADD_ONS`). Wherever an app is Coming, the line
 *      it shows (`storeTagline`: its Coming line) says Coming in English and Arabic, in the source,
 *      the catalogue and the search index; wherever it is Live, its line never says Coming (Own
 *      WhatsApp number reads live in staging and development, Coming in production, by the same
 *      `storeAddOnConfig` as its status). The nine Coming partner apps (the Ads connector, Meta,
 *      TikTok, QuickBooks, Xero, Odoo, Zendesk, Freshdesk, Tawk.to) are named so none can drop out;
 *   4g. release notes (lt7, ACA-2971): a release note that names an app Coming in production carries
 *      a dated correction line that names it; the apps and their names are generated from the
 *      availability list (`comingInProduction`) and the catalogue's English names, never a hand list;
 *   4h. academies in a country (ACA-2945 re-merge, ACA-2946, ACA-2991): nothing on the landing says
 *      "our first academies" with a country or region after it ("our first academies train in
 *      Qatar", "building with our first academies in the Gulf"), nor a bare "in / across the Gulf"
 *      or "the Middle East" region claim, in English, and no dictionary
 *      (Arabic, Russian, the twelve) keeps such a line or the Contact page's dropped title ("From
 *      the Emirates to the Gulf's academies"); on the About and Contact pages no served string, in
 *      English, Arabic or Russian, puts academies in a country or region ("academies in Saudi
 *      Arabia", "the Gulf's academies", "أكاديميات الخليج", "академиям Залива"). Nothing live shows
 *      academies there, and the independent brand check allows KSA only as a local option; the
 *      About place card is the approved board's, "Academies anywhere in the world" / the registered
 *      name, United Arab Emirates, and the Contact title the board's worldwide line, "From the
 *      Emirates to academies everywhere", in every language. Country names
 *      are every ISO region's English, Arabic and Russian name (ICU, `Intl.DisplayNames`) plus the
 *      short forms the landing writes (UAE, KSA, the Gulf);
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

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ROOT = resolve(WEB, "../../..");
const C = "../../src/constants/marketing/content";
const P = `${C}/docs/land`;
const { LOCAL_DOCS, LOCAL_NAVIGATION, LOCAL_SITE_SETTINGS } = await import(
  `${C}/local.constant.ts`
);
const { translate } = await import(`${C}/translate.constant.ts`);
const { AR } = await import(`${C}/ar/index.ts`);
const { RU } = await import(`${C}/ru/index.ts`);
const { CHANGELOG } = await import(`${C}/library/changelog/index.ts`);
const { WORDS } = await import(`${P}/addons.constant.ts`);
const { ADDON_OF, ADDON_SLUGS, statusOf, titleFor } = await import(
  `${P}/addons-prices.constant.ts`
);
const { ADD_ONS } = await import("../../src/functions/marketing/plan-facts.function.ts");
const { NOT_CONFIGURED_ADD_ONS, NOT_CONFIGURED_CHANNELS } =
  await import("../../src/functions/marketing/production-config.function.ts");
const { integrationBySlug } =
  await import("../../src/components/land/sections/integrations/catalogue.ts");
const { addOnChipKey } = await import(`${P}/addons-prices.constant.ts`);
const { storeAppStatus } = await import("../../src/functions/apps-store/store-status.function.ts");
const { STORE_APP_SOURCES } =
  await import("../../src/functions/apps-store/catalogue-source.function.ts");
const { storeAppId } = await import("../../src/functions/apps-store/catalogue.function.ts");
const { COMING_LINE_START, STORE_ENVS, storeTagline } =
  await import("../../src/functions/apps-store/catalogue-model.function.ts");
const { HUB_APP_OF } = await import("../../src/functions/apps-store/hub.function.ts");
const STORE_CATALOGUE = JSON.parse(
  readFileSync(resolve(WEB, "src/functions/apps-store/catalogue.generated.json"), "utf8"),
);
const STORE_SEARCH = JSON.parse(
  readFileSync(resolve(WEB, "src/functions/apps-store/search.generated.json"), "utf8"),
);
const { EXAMPLE_USAGE } = await import("../../src/constants/marketing/prices/example.constant.ts");
const { storeAddOnConfig } =
  await import("../../src/constants/marketing/content/apps-store.constant.ts");
const { PROVIDER_ENVS, addOnEnvConfig, notConfiguredAddOns, providerEnvOf } =
  await import("../../../../../packages/academorix/domain/src/core/site/add-on-availability.ts");
const { VAT_REGISTERED } =
  await import("../../../../../packages/academorix/domain/src/core/company-facts.ts");

const TWELVE = ["hi", "ur", "bn", "ml", "fil", "fa", "zh-hans", "fr", "es", "pt-br", "de", "tr"];
/**
 * The non-secret configuration per environment: `services/platform/service-kit/env-config.ts`, and the provider
 * values it imports from the domain (`add-on-availability.ts`, lt5), read as one text.
 */
const ENV_CONFIG_TS = readFileSync(
  resolve(ROOT, "services/platform/service-kit/env-config.ts"),
  "utf8",
);
const DOMAIN_CONFIG_TS = readFileSync(
  resolve(ROOT, "packages/academorix/domain/src/core/site/add-on-availability.ts"),
  "utf8",
);
const ENV_CONFIG = `${ENV_CONFIG_TS}\n${DOMAIN_CONFIG_TS}`;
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
  {
    // lt5 (ACA-2971): no academy can enter its own GA4 measurement id (no such setting anywhere in
    // the console, the academy sites or the settings service); the only GA4 path is Academorix's
    // own sign-up conversions on the platform id (services/academorix/marketing/src/modules/conversions/listeners/ad-conversions.listener.ts), which
    // is empty in production. So the Marketing tour's Google Analytics tile is Coming.
    key: "google-analytics",
    what: "Google Analytics beside an academy's campaigns (the Marketing tour's works-with tile)",
    config: ["AD_CONVERSIONS.ga4MeasurementId"],
    addOns: [],
    providers: [],
    tiles: ["Google Analytics"],
  },
];

/**
 * The value in one environment (`staging` | `production`) of a constant of the configuration:
 * `NAME` (a plain string, or an object of environments) or `NAME.field` (an object of fields, or an
 * object of environments whose value is such an object by name: `AD_CONVERSIONS.ga4MeasurementId`).
 */
function configValue(spec, env = "production", source = ENV_CONFIG) {
  const [name, field] = spec.split(".");
  const m = new RegExp(`\\bconst ${name}\\b[^=]*=\\s*`).exec(source);
  assert.ok(
    m,
    `${name} is not a constant of services/platform/service-kit/env-config.ts or the domain's values`,
  );
  const rest = source.slice(m.index + m[0].length);
  if (rest.startsWith('"')) return /^"([^"]*)"/.exec(rest)[1];
  assert.ok(rest.startsWith("{"), `${name}: neither a string nor an object`);
  const body = rest.slice(0, rest.indexOf("}") + 1);
  if (field && !/\b(?:staging|production):/.test(body)) {
    const f = new RegExp(`\\b${field}:\\s*"([^"]*)"`).exec(body);
    assert.ok(f, `${name} has no ${field}`);
    return f[1];
  }
  const p = new RegExp(`\\b${env}:\\s*(?:"([^"]*)"|([A-Z][A-Z0-9_]*)|\\{([^}]*)\\})`).exec(body);
  assert.ok(p, `${name} has no ${env} value`);
  if (p[1] !== undefined) return p[1];
  if (p[3] !== undefined) {
    // An object written in place: its field.
    const f = new RegExp(`\\b${field}:\\s*"([^"]*)"`).exec(p[3]);
    assert.ok(field && f, `${name}.${env} has no ${field}`);
    return f[1];
  }
  return configValue(field ? `${p[2]}.${field}` : p[2], env, source);
}

/** The production value of a constant of the configuration (`configValue`). */
const productionValue = (spec, source = ENV_CONFIG) => configValue(spec, "production", source);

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
  for (const e of search.apps ?? []) {
    const coming = store.apps.has(e.id);
    check("store search", e.id, e, coming);
    // The search index draws no Coming chip (lt5): a Coming app of the gate (its own add-on or
    // provider, or one whose words name it) says Coming in its own tagline.
    const ofGate =
      gate.addOns.some((id) => storeAppId({ kind: "addOn", id }) === e.id) ||
      gate.providers.includes(e.id) ||
      appWords(e).some((w) => gate.names.test(w.text));
    // lt6: the line the search shows in production (`storeTagline`: the Coming line while Coming).
    const tagline = e.tagline ? storeTagline(e, coming ? "coming" : "live").en : undefined;
    if (coming && ofGate && typeof tagline === "string" && !SAYS_COMING.test(tagline))
      out.push(
        `store search ${e.id} tagline.en: Coming, but the tagline does not say so: ${tagline}`,
      );
  }
  return out;
}

/**
 * The nine partner apps of the Apps store that are Coming everywhere today (lt6, ACA-2971, CTO
 * 1 Dec 2026): named so that none can drop out of the Coming set unnoticed.
 */
const NINE_COMING = [
  "ads-connector",
  "meta",
  "tiktok",
  "quickbooks",
  "xero",
  "odoo",
  "zendesk",
  "freshdesk",
  "tawk-to",
];

/**
 * Every app Coming in production (lt6, ACA-2971), read from what the store serves and decides:
 * the generated catalogue's production availability, the one status source (`STORE.apps`, which
 * also asks with an Ops record that says Live everywhere), and the landing's not-configured list.
 */
function comingInProduction(catalogue = STORE_CATALOGUE, store = STORE) {
  const ids = new Set(store.apps);
  for (const e of catalogue.entries ?? [])
    if (e.availability?.production?.status === "coming") ids.add(e.id);
  for (const id of NOT_CONFIGURED_ADD_ONS) ids.add(storeAppId({ kind: "addOn", id }));
  return ids;
}

/** A line that says Coming in a store language: its start, and for English the Coming words. */
const linesSayComing = (line) =>
  typeof line?.en === "string" &&
  typeof line?.ar === "string" &&
  line.en.startsWith(COMING_LINE_START.en) &&
  SAYS_COMING.test(line.en) &&
  line.ar.startsWith(COMING_LINE_START.ar);

/** A live line that says Coming beside a Live chip (in either language). */
const liveLineSaysComing = (line) =>
  (line?.en ?? "").startsWith(COMING_LINE_START.en) ||
  (line?.ar ?? "").startsWith(COMING_LINE_START.ar);

/**
 * The lines of every Coming app (lt6, ACA-2971): in each environment of the generated catalogue,
 * the line the page shows for the status it shows (`storeTagline`) says Coming where the app is
 * Coming and does not where it is Live; in the search index (no chip of its own), every app Coming
 * in production shows a Coming line; and in the source rows, every such app has one.
 */
function comingLineClaims(
  { sources = STORE_APP_SOURCES, catalogue = STORE_CATALOGUE, search = STORE_SEARCH } = {},
  coming = comingInProduction(catalogue),
) {
  const out = [];
  for (const e of catalogue.entries ?? [])
    for (const env of STORE_ENVS) {
      const status = e.availability?.[env]?.status;
      if (!status) continue;
      const line = storeTagline(e, status);
      if (status === "coming" && !linesSayComing(line))
        out.push(
          `store catalogue ${e.id} (${env}): Coming, but its line does not say so: ${line.en}`,
        );
      if (status !== "coming" && liveLineSaysComing(line))
        out.push(
          `store catalogue ${e.id} (${env}): ${status}, but its line says Coming: ${line.en}`,
        );
    }
  for (const e of search.apps ?? [])
    if (coming.has(e.id) && !linesSayComing(storeTagline(e, "coming")))
      out.push(`store search ${e.id}: Coming in production, but its line does not say so`);
  for (const row of sources) {
    const id = storeAppId(row.ref);
    if (coming.has(id) && !linesSayComing(row.comingTagline))
      out.push(`store source ${id}: Coming in production, but it has no Coming line`);
  }
  for (const id of coming)
    if (
      !(search.apps ?? []).some((e) => e.id === id) &&
      sources.some((r) => storeAppId(r.ref) === id)
    )
      out.push(`store search ${id}: Coming in production, but not in the search index`);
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
 * The priced example month (`src/constants/marketing/prices/example.constant.ts`) uses what production runs only: no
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

/* ─── tiles, invoices ─────────────────────────────────────────────────────────────────────── */

/**
 * A works-with tile the gate names (`gate.tiles`) that is not Coming: the tile itself, or a section
 * or list around it, carries no Coming mark (lt5: Google Analytics on the Marketing tour).
 */
function tileClaims(gate, roots = ROOTS) {
  const out = [];
  if (!gate.tiles) return out;
  for (const doc of roots)
    (function walk(v, coming) {
      if (Array.isArray(v)) v.forEach((x) => walk(x, coming));
      else if (v && typeof v === "object") {
        const here =
          coming || v.coming === true || v.status === "coming" || v.status?.kind === "coming";
        if (typeof v.name === "string" && gate.tiles.includes(v.name) && !here)
          out.push(`${doc?._id ?? doc?.path ?? "?"}: the ${v.name} tile is not Coming`);
        for (const x of Object.values(v)) walk(x, here);
      }
    })(doc, false);
  return out;
}

/** VAT or tax invoices, in English and in Arabic (ACA-2946: never while not VAT-registered). */
const VAT_INVOICE = /\b(?:VAT|tax)[ -]invoices?\b|(?:فواتير|فاتورة) (?:ال)?ضريب/i;

/**
 * Every served string of a document (keys that are not words left out), Coming or not: an invoice
 * claim is false whatever its status.
 */
function wordsOf(v, path = "", out = []) {
  if (typeof v === "string") out.push({ path, text: v });
  else if (Array.isArray(v)) v.forEach((x, i) => wordsOf(x, `${path}[${i}]`, out));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v))
      if (!NOT_WORDS.has(k)) wordsOf(x, path ? `${path}.${k}` : k, out);
  return out;
}

/**
 * Strings that promise VAT or tax invoices while the company facts say Figentra is not
 * VAT-registered (`VAT_REGISTERED`). The legal texts (`_type: "legal"`, the owner-approved Legal
 * Framework) are left out: they say what happens IF Figentra registers, and what the academy, as
 * the merchant, issues.
 */
function vatInvoiceClaims(roots, dict, lang, registered = VAT_REGISTERED) {
  if (registered) return [];
  const out = [];
  for (const doc of roots) {
    if (doc?._type === "legal") continue;
    const shown = dict ? translate(doc, dict).value : doc;
    for (const { path, text } of wordsOf(shown))
      if (VAT_INVOICE.test(text))
        out.push(`${lang} ${doc?._id ?? doc?.path ?? "?"} ${path}: ${text}`);
  }
  return out;
}

/* ─── 4h. academies in a country (ACA-2945 re-merge, ACA-2946) ──────────────────────────────── */

/** Every ISO region's name in one language (ICU), longest first; codes ICU cannot name are left out. */
function regionNames(lang) {
  const names = new Intl.DisplayNames([lang], { type: "region" });
  const out = new Set();
  const A = "A".charCodeAt(0);
  for (let i = 0; i < 26; i++)
    for (let j = 0; j < 26; j++) {
      const code = String.fromCharCode(A + i, A + j);
      let name;
      try {
        name = names.of(code);
      } catch {
        continue;
      }
      if (name && name !== code && !/unknown|неизвест|غير معروف/i.test(name)) out.add(name);
    }
  return [...out];
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alternation = (names) =>
  [...new Set(names)]
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join("|");
/** A Russian word without its case ending ("Саудовская" → "Саудовск"). */
const ruStem = (word) => word.replace(/[аяеоыийьуюэ]+$/i, "");
/**
 * Russian names decline ("в Саудовской Аравии"): every word of a name without its ending, the words
 * in order; a one-word name keeps at least four letters ("Мали", not "Мал").
 */
function ruName(name) {
  const words = name.replace(/ё/g, "е").split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    const stem = ruStem(words[0]);
    return escapeRe(stem.length >= 4 ? stem : words[0]);
  }
  return words.map((w) => escapeRe(ruStem(w) || w)).join("\\S*\\s+");
}

const COUNTRY_EN = alternation([
  ...regionNames("en"),
  "UAE",
  "KSA",
  "Saudi",
  "Emirati",
  "the Emirates",
  "Emirates",
  "the Gulf",
  "Gulf",
  "GCC",
  "the Middle East",
  "Middle East",
  "MENA",
]);
const COUNTRY_AR = alternation([
  ...regionNames("ar"),
  "الإمارات",
  "الامارات",
  "السعودية",
  "الخليج",
  "دول الخليج",
  "الشرق الأوسط",
]);
/** Already patterns (stems joined by `\\S*\\s+`), so joined as they are, longest first. */
const COUNTRY_RU = [
  ...new Set([
    ...regionNames("ru").map(ruName),
    "ОАЭ",
    "Объединенн\\S*\\s+Арабск",
    "Эмират",
    "Саудов",
    "Залив",
    "Египт",
    "Ближн\\S*\\s+Восток",
  ]),
]
  .sort((a, b) => b.length - a.length)
  .join("|");

/**
 * "Our first academies train in <country>" (lt6's dropped line) and every other wording that puts
 * "our first academies" in a country or region, anywhere on the landing ("building with our first
 * academies in the Gulf", ACA-2991): the same sentence, "first academies" … "in / across /
 * throughout" a country or region.
 */
const FIRST_ACADEMIES_IN = new RegExp(
  `\\bfirst academ(?:y|ies)\\b[^.!?;]*?\\b(?:in|across|throughout)\\s+(?:the\\s+)?(?:${COUNTRY_EN})\\b`,
  "i",
);
/**
 * A bare region-first claim, with no "academies" next to it: "across the Gulf", "in the Middle
 * East" (ACA-2991). The site speaks to academies worldwide; the Gulf is named only as a local
 * option ("Local options for the UAE and Saudi Arabia", "Gulf time, GMT+4").
 */
const REGION_CLAIM = /\b(?:in|across|throughout)\s+the\s+(?:Gulf|Middle East)\b/i;
/**
 * A sentence about where data is hosted ("Our home locations are in the Gulf", the owner-signed
 * interim EU hosting words of legal v1.0.5, ACA-3137) places data, not academies: the
 * data-location guards check those words, so the bare region claim skips such a sentence.
 */
const HOSTING_SENTENCE = /\b(?:locations?|data)\b/i;
const regionClaim = (text) =>
  FIRST_ACADEMIES_IN.test(text) ||
  text
    .split(/(?<=[.!?;])\s+/)
    .some((sentence) => REGION_CLAIM.test(sentence) && !HOSTING_SENTENCE.test(sentence));
/** Academies put in a country, per language (sentence by sentence). */
const ACADEMIES_IN = {
  en: [
    new RegExp(
      `\\bacadem(?:y|ies)\\b[^.!?;:]*?\\b(?:in|across|throughout|from|of)\\s+(?:the\\s+)?(?:${COUNTRY_EN})\\b`,
      "i",
    ),
    // "UAE football academies"; never across a preposition ("From the Emirates to academies").
    new RegExp(
      `\\b(?:${COUNTRY_EN})(?:'s|’s)?\\s+(?:(?!(?:to|for|from|and|or|with|by)\\b)[\\w-]+\\s+)?academ(?:y|ies)\\b`,
      "i",
    ),
  ],
  ar: [
    new RegExp(`أكاديمي[^.!؟؛:]*?\\s(?:في|عبر|من)\\s+(?:${COUNTRY_AR})`),
    // "أكاديميات الخليج": the country as the noun's complement, no preposition.
    new RegExp(`أكاديمي\\S*\\s+(?:${COUNTRY_AR})`),
  ],
  ru: [
    new RegExp(`академи[^.!?;:]*?\\s(?:в|во|из|по|на)\\s+(?:${COUNTRY_RU})`, "i"),
    // "к академиям Залива": the country in the genitive, no preposition.
    new RegExp(`академи\\S*\\s+(?:${COUNTRY_RU})`, "i"),
  ],
};
/**
 * A sentence about where academy data is stored ("Academy data is stored in Qatar (Doha).") puts
 * data in a country, not academies; the data-location guards check those words.
 */
const DATA_WORD = { en: /\bdata\b/i, ar: /بيانات/, ru: /данн/i };
const sentencesOf = (text) => text.replace(/ё/g, "е").split(/(?<=[.!?؟;؛])\s+/);

/** Served English strings of the landing that say where "our first academies train". */
function firstAcademiesClaims(roots = ROOTS) {
  const out = [];
  for (const doc of roots)
    for (const { path, text } of wordsOf(doc))
      if (regionClaim(text)) out.push(`en ${doc?._id ?? doc?.path ?? "?"} ${path}: ${text}`);
  return out;
}

/** Lines dropped for an academies-in-a-country claim that no dictionary may keep. */
const DROPPED_LINES = new Set(["From the Emirates to the Gulf's academies"]);

/** Dictionary entries (strings or marks, by English key) that keep a dropped line. */
const dictionaryClaims = (dict, lang) =>
  ["strings", "marks"].flatMap((part) =>
    Object.keys(dict?.[part] ?? {})
      .filter((en) => regionClaim(en) || DROPPED_LINES.has(en))
      .map((en) => `${lang} ${part}: ${en}`),
  );

/** Served strings of a page (About, Contact) that put academies in a country, in one language. */
function pageCountryClaims(doc, dict, lang) {
  const shown = dict ? translate(doc, dict).value : doc;
  const out = [];
  for (const { path, text } of wordsOf(shown))
    for (const sentence of sentencesOf(text))
      if (!DATA_WORD[lang].test(sentence) && ACADEMIES_IN[lang].some((re) => re.test(sentence)))
        out.push(`${lang} ${path}: ${text}`);
  return out;
}

const ABOUT_DOC = ALL_DOCS.find((d) => d.path === "/about");
const CONTACT_DOC = ALL_DOCS.find((d) => d.path === "/contact");
/** The Contact page's worldwide title (board ContactMap B, ACA-2941). */
const CONTACT_TITLE = "From the Emirates to academies everywhere";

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

test("per environment: the landing reads production's list, the store and the server their own environment's", () => {
  // One source: env-config.ts imports the WhatsApp ids from the domain, never a copy.
  assert.match(
    ENV_CONFIG_TS,
    /import \{[^}]*\bWHATSAPP_PHONE_NUMBER_ID\b[^}]*\} from "@academorix\/domain"/,
  );
  assert.doesNotMatch(ENV_CONFIG_TS, /\bconst WHATSAPP_PHONE_NUMBER_ID\b/);
  for (const env of PROVIDER_ENVS)
    assert.equal(
      addOnEnvConfig(env).whatsapp.phoneNumberId,
      configValue("WHATSAPP_PHONE_NUMBER_ID", env),
      env,
    );
  for (const appEnv of ["development", "staging", "production"]) {
    const own = notConfiguredAddOns(storeAddOnConfig(appEnv));
    for (const gate of GATES)
      for (const id of gate.addOns) {
        if (ADD_ONS[id].launchState !== "live") continue;
        const configured = gate.config.every((c) => configValue(c, providerEnvOf(appEnv)) !== "");
        // The store's list is its environment's configuration, and so is its status.
        assert.equal(own.includes(id), !configured, `${appEnv}: ${id}`);
        const ref = { kind: "addOn", id };
        for (const record of [null, ALL_LIVE_RECORD]) {
          const status = storeAppStatus(ref, appEnv, { record });
          if (configured) assert.notEqual(status, "coming", `${appEnv}: ${id} is configured`);
          else assert.equal(status, "coming", `${appEnv}: ${id} is not configured`);
        }
        // The landing: production's answer whatever the environment it is served from.
        for (const record of [null, "live"])
          assert.equal(
            statusOf(slugOf(id), "live", record) === "coming",
            !isLive(gate),
            `landing ${id} (${appEnv})`,
          );
      }
  }
  // Today: staging installs Own WhatsApp number for testing; production shows it Coming.
  assert.equal(storeAppStatus({ kind: "addOn", id: "whatsapp_number" }, "staging"), "live");
  assert.equal(storeAppStatus({ kind: "addOn", id: "whatsapp_number" }, "production"), "coming");
});

test("tiles: a works-with tile production cannot run is Coming (Google Analytics)", () => {
  for (const gate of GATES.filter((g) => g.tiles && !isLive(g))) {
    assert.deepEqual(tileClaims(gate), [], gate.key);
    // It is on the site (the check reads something), and no store app sells it as Live.
    assert.ok(
      ROOTS.some((d) => JSON.stringify(d).includes(`"name":"${gate.tiles[0]}"`)),
      `${gate.key}: no tile on the site any more`,
    );
    for (const e of STORE_SEARCH.apps)
      assert.ok(!gate.tiles.includes(e.name?.en) || STORE.apps.has(e.id), `store ${e.id}`);
  }
});

test("invoices: no VAT or tax invoices on the landing while Figentra is not VAT-registered", () => {
  assert.equal(VAT_REGISTERED, false, "the company facts: not VAT-registered");
  assert.deepEqual(vatInvoiceClaims(ROOTS, null, "en"), []);
  for (const [lang, dict] of [
    ["ar", AR],
    ["ru", RU],
  ])
    assert.deepEqual(vatInvoiceClaims(ROOTS, dict, lang), [], lang);
  for (const lang of TWELVE)
    assert.deepEqual(vatInvoiceClaims(ROOTS, dictionaryOf(lang), lang), [], lang);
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

test("every Coming app says Coming in its own line, wherever it is Coming (lt6)", () => {
  const coming = comingInProduction();
  for (const id of NINE_COMING) assert.ok(coming.has(id), `${id} is not Coming in production`);
  // Every add-on of the landing's list that the store holds, the store itself shows Coming.
  for (const id of NOT_CONFIGURED_ADD_ONS) {
    const sid = storeAppId({ kind: "addOn", id });
    if (STORE_APP_SOURCES.some((r) => storeAppId(r.ref) === sid))
      assert.ok(STORE.apps.has(sid), `${sid}: on the landing's list, not Coming in the store`);
  }
  assert.deepEqual(comingLineClaims(), []);
});

test("Own WhatsApp number's line follows storeAddOnConfig, like its status (lt6)", () => {
  const ref = { kind: "addOn", id: "whatsapp_number" };
  const entry = STORE_CATALOGUE.entries.find((e) => e.id === "whatsapp-number");
  const searched = STORE_SEARCH.apps.find((e) => e.id === "whatsapp-number");
  for (const env of STORE_ENVS) {
    const notConfigured = notConfiguredAddOns(storeAddOnConfig(env)).includes("whatsapp_number");
    const status = storeAppStatus(ref, env);
    assert.equal(status === "coming", notConfigured, `${env}: status`);
    assert.equal(entry.availability[env].status, status, `${env}: the catalogue`);
    for (const line of [storeTagline(entry, status), storeTagline(searched, status)])
      if (notConfigured) assert.ok(linesSayComing(line), `${env}: ${line.en}`);
      else assert.ok(!liveLineSaysComing(line) && !SAYS_COMING.test(line.en), `${env}: ${line.en}`);
  }
  // Today: live wording in staging and development, Coming in production.
  assert.ok(!liveLineSaysComing(storeTagline(entry, entry.availability.staging.status)));
  assert.ok(linesSayComing(storeTagline(entry, entry.availability.production.status)));
});

/**
 * Saudi e-invoicing (ZATCA) is Coming (lt6, ACA-2971): a release note that names it keeps its
 * history and carries a dated correction line that names it, in English, Arabic and Russian.
 */
const ZATCA = { key: "zatca", names: /\bZATCA\b|\be-invoic/i };

test("e-invoicing: a release note that names ZATCA carries its dated correction (lt6)", () => {
  assert.ok(
    CHANGELOG.some((e) => ZATCA.names.test(JSON.stringify(e.en))),
    "no release note names it any more: take the check off",
  );
  assert.deepEqual(changelogClaims(ZATCA), []);
  // Planted: the same release without its correction line fails.
  const strip = (doc) => ({
    ...doc,
    body: doc.body.filter(
      (b) => !b.children.some((c) => /^Correction|^تصحيح|^Исправление/.test(c.text)),
    ),
  });
  const planted = CHANGELOG.filter((e) => ZATCA.names.test(JSON.stringify(e.en))).map((e) => ({
    en: strip(e.en),
    ar: e.ar,
    ru: e.ru,
  }));
  assert.ok(changelogClaims(ZATCA, planted).length >= 2, "no correction, and ar/ru out of step");
});

/**
 * Release notes name store apps (lt7, ACA-2971): every app Coming in production gets a release-note
 * gate generated from the availability list (`comingInProduction`: the generated catalogue's
 * production availability, the status source and the not-configured list), never a hand list. Its
 * names are the app's English name in the catalogue and that name's head before " and " ("Payroll
 * and WPS" is named "payroll" in a note). A note that names one keeps its history and carries a
 * dated correction line that names it, in English, Arabic and Russian (`changelogClaims`).
 */
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function appNamePattern(entry) {
  const name = entry?.name?.en;
  if (typeof name !== "string" || !name.trim()) return undefined;
  const terms = [...new Set([name, name.split(/ and | & /)[0]])].map((t) => escapeRegExp(t.trim()));
  return new RegExp(`\\b(?:${terms.join("|")})\\b`, "i");
}

function comingAppNoteGates(catalogue = STORE_CATALOGUE, store = STORE) {
  const coming = comingInProduction(catalogue, store);
  const entries = new Map((catalogue.entries ?? []).map((e) => [e.id, e]));
  return [...coming].map((id) => ({ key: id, names: appNamePattern(entries.get(id)) }));
}

test("release notes: one that names an app Coming in production carries its dated correction (lt7)", () => {
  const gates = comingAppNoteGates();
  for (const gate of gates)
    assert.ok(gate.names, `${gate.key}: Coming, but no name in the catalogue`);
  for (const id of NINE_COMING)
    assert.ok(
      gates.some((g) => g.key === id),
      `${id} dropped out of the Coming set`,
    );
  // Payroll and WPS left the Coming set with the CTO's ruling of 2 Dec 2026 (FIG-88): live in
  // production, so it has no release-note gate; its dated correction below stays as history.
  assert.ok(!gates.some((g) => g.key === "payroll"), "payroll is still in the Coming set");
  assert.deepEqual(
    gates.flatMap((g) => changelogClaims(g)),
    [],
  );
  // The 2026-10-13 note announces Payroll: it carries "Payroll is not available yet."
  const payroll = CHANGELOG.find((e) => e.en.slug === "payroll-pos-family-invites");
  assert.ok(
    payroll.en.body.some((b) =>
      b.children
        .map((c) => c.text)
        .join("")
        .endsWith("Payroll is not available yet."),
    ),
  );
});

test("release notes: the generated gates fail on planted notes and planted Coming apps (lt7)", () => {
  const strip = (doc) => ({
    ...doc,
    body: doc.body.filter(
      (b) => !b.children.some((c) => /^Correction|^تصحيح|^Исправление/.test(c.text)),
    ),
  });
  // The gate is built the way `comingAppNoteGates` builds one, for Payroll and WPS: the app its
  // notes name (live in production since 2 Dec 2026, so no longer in the generated set).
  const payroll = {
    key: "payroll",
    names: appNamePattern((STORE_CATALOGUE.entries ?? []).find((e) => e.id === "payroll")),
  };
  assert.ok(payroll.names, "payroll has a name in the catalogue");
  // Planted: the Payroll notes without their correction lines fail (en), and ar/ru fall out of step.
  const planted = CHANGELOG.filter((e) => payroll.names.test(JSON.stringify(e.en))).map((e) => ({
    en: strip(e.en),
    ar: e.ar,
    ru: e.ru,
  }));
  assert.ok(planted.length >= 2, "the 2026-10-13 note and Academorix 1.0 name payroll");
  const claims = changelogClaims(payroll, planted);
  assert.ok(claims.some((c) => c.includes("payroll-pos-family-invites") && c.includes("no dated")));
  assert.ok(claims.some((c) => c.includes("(ar)")) && claims.some((c) => c.includes("(ru)")));
  // Planted: a correction line that does not name the app does not count.
  const other = planted.map((e) => ({
    ...e,
    en: {
      ...e.en,
      body: [
        ...e.en.body,
        {
          children: [
            { text: "Correction, 1 December 2026:", marks: ["strong"] },
            { text: " Something else is not available yet." },
          ],
        },
      ],
    },
  }));
  assert.ok(changelogClaims(payroll, other).some((c) => c.includes("no dated correction")));
  // Planted: an app turns Coming in production in the availability list; its gate is generated
  // and the notes that name it without a correction fail.
  const catalogue = {
    entries: [
      ...STORE_CATALOGUE.entries,
      {
        id: "plant-refunds",
        name: { en: "Refunds and credit", ar: "x" },
        availability: { production: { status: "coming" } },
      },
    ],
  };
  const plantGate = comingAppNoteGates(catalogue).find((g) => g.key === "plant-refunds");
  assert.ok(plantGate, "a Coming app of the availability list gets a gate");
  assert.ok(plantGate.names.test("Refunds show clearer states."), "named by its head");
  assert.ok(changelogClaims(plantGate).length >= 1);
  // An app with no name in the catalogue is reported, not skipped.
  assert.equal(
    comingAppNoteGates({
      entries: [{ id: "nameless", availability: { production: { status: "coming" } } }],
    }).find((g) => g.key === "nameless").names,
    undefined,
  );
});

test("the Coming-line check fails on planted lines (lt6)", () => {
  const coming = new Set(["quickbooks"]);
  const line = (en, ar) => ({ en, ar });
  const live = line(
    "Send your invoices and payments to QuickBooks.",
    "أرسل فواتيرك إلى QuickBooks.",
  );
  const soon = line(
    "Coming: your invoices sent to QuickBooks.",
    "قريباً: إرسال فواتيرك إلى QuickBooks.",
  );
  const at = (production, staging = production) => ({
    development: { status: staging },
    staging: { status: staging },
    production: { status: production },
  });
  const cat = (e) => ({ catalogue: { entries: [e] }, search: { apps: [] }, sources: [] });
  const qb = { id: "quickbooks", tagline: live, comingTagline: soon, availability: at("coming") };
  assert.deepEqual(comingLineClaims(cat(qb), new Set()), [], "a Coming line passes");
  // A Coming app with no Coming line, or one in the present tense, in English or in Arabic.
  assert.equal(comingLineClaims(cat({ ...qb, comingTagline: null }), new Set()).length, 3);
  assert.equal(
    comingLineClaims(cat({ ...qb, comingTagline: line(live.en, soon.ar) }), new Set()).length,
    3,
  );
  assert.equal(
    comingLineClaims(cat({ ...qb, comingTagline: line(soon.en, live.ar) }), new Set()).length,
    3,
  );
  // Live in staging, Coming in production: the live line in staging, the Coming one in production.
  assert.deepEqual(
    comingLineClaims(cat({ ...qb, availability: at("coming", "live") }), new Set()),
    [],
  );
  // A live line that says Coming beside a Live chip fails.
  assert.equal(
    comingLineClaims(cat({ ...qb, tagline: soon, availability: at("coming", "live") }), new Set())
      .length,
    2,
  );
  // The search index: a Coming app whose line there is the present tense; a source row without one.
  const searched = (e) => ({ catalogue: { entries: [] }, search: { apps: [e] }, sources: [] });
  assert.equal(comingLineClaims(searched({ id: "quickbooks", tagline: live }), coming).length, 1);
  assert.deepEqual(comingLineClaims(searched({ ...qb }), coming), []);
  const row = { ref: { kind: "connection", slug: "quickbooks" }, tagline: live };
  assert.equal(
    comingLineClaims({ catalogue: { entries: [] }, search: { apps: [qb] }, sources: [row] }, coming)
      .length,
    1,
  );
  // A Coming app the search does not hold at all.
  assert.equal(
    comingLineClaims(
      {
        catalogue: { entries: [] },
        search: { apps: [] },
        sources: [{ ...row, comingTagline: soon }],
      },
      coming,
    ).length,
    1,
  );
  // The set is read from the store: a planted production Coming joins it.
  assert.ok(
    comingInProduction({ entries: [{ id: "plant", availability: at("coming") }] }).has("plant"),
  );
});

test("the guard fails on planted claims and passes Coming, a configured production or the owner's yes", () => {
  const [whatsapp, ads, analytics] = GATES;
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

  // lt5: the search index draws no Coming chip, so a Coming app's present-tense tagline fails
  // there; "Coming: ..." passes.
  const searched = (tagline) => ({
    sources: [],
    catalogue: { entries: [] },
    search: {
      apps: [
        { id: "whatsapp-number", name: { en: "Own WhatsApp number" }, tagline: { en: tagline } },
      ],
    },
  });
  const coming = { apps: new Set(["whatsapp-number"]), hubApps: new Set() };
  assert.equal(
    catalogueClaims(
      whatsapp,
      searched("Message families on WhatsApp from your own number."),
      coming,
    ).length,
    1,
    "a Coming app's present tense in the search index",
  );
  assert.equal(
    catalogueClaims(whatsapp, searched("Coming: messages to families on WhatsApp."), coming).length,
    0,
  );

  // lt5: the Google Analytics tile without its Coming chip; with it (or a Coming list) it passes.
  const works = (items) => [page([{ _type: "growWorks", tiles: items }])];
  assert.equal(tileClaims(analytics, works([{ name: "Google Analytics" }])).length, 1);
  assert.equal(
    tileClaims(analytics, works([{ name: "Google Analytics", coming: true }])).length,
    0,
  );
  assert.equal(
    tileClaims(analytics, [
      page([{ _type: "growWorks", status: "coming", tiles: [{ name: "Google Analytics" }] }]),
    ]).length,
    0,
  );

  // lt5 (ACA-2946): VAT or tax invoices, in English or Arabic, fail while not VAT-registered; the
  // legal texts are left out; a registration lets them be.
  const invoices = (text) => [list([{ text }])];
  assert.equal(vatInvoiceClaims(invoices("VAT invoices for every family"), null, "en").length, 1);
  assert.equal(vatInvoiceClaims(invoices("A tax invoice for every order"), null, "en").length, 1);
  assert.equal(
    vatInvoiceClaims(invoices("E-invoices for Saudi Arabia (ZATCA)"), null, "en").length,
    0,
    "only the named phrases",
  );
  const arInvoice = { strings: { "Invoices for families": "فواتير ضريبة للعائلات" }, marks: {} };
  assert.equal(vatInvoiceClaims(invoices("Invoices for families"), arInvoice, "ar").length, 1);
  assert.equal(
    vatInvoiceClaims(
      [{ _id: "legal-x", _type: "legal", body: "we will issue tax invoices" }],
      null,
      "en",
    ).length,
    0,
  );
  assert.equal(vatInvoiceClaims(invoices("VAT invoices"), null, "en", true).length, 0);
  // The ACA-2946 sentence itself passes.
  assert.equal(
    vatInvoiceClaims(
      invoices(
        "Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where the law requires it.",
      ),
      null,
      "en",
    ).length,
    0,
  );

  // Production configured, or the owner's yes: the gate is live and the guard lets it be.
  const configured = ENV_CONFIG.replace(
    /(const WHATSAPP_PHONE_NUMBER_ID\b[^=]*=\s*\{[^}]*production: )""/,
    '$1"123456789"',
  );
  assert.notEqual(configured, ENV_CONFIG, "the plant found the constant");
  assert.equal(isLive(whatsapp, configured), true);
  assert.equal(isLive(whatsapp), false, "production has no WhatsApp number today");
  assert.equal(configValue("WHATSAPP_PHONE_NUMBER_ID", "staging") !== "", true, "staging has one");
  assert.equal(isLive(ads, ENV_CONFIG, { live: [{ gate: "ads-connector" }] }), true);
  // Google Analytics: the platform's production GA4 id, read through AD_CONVERSIONS.
  const withGa = ENV_CONFIG.replace(
    /(const AD_CONVERSIONS = \{[^}]*production: )AD_CONVERSIONS_OFF/,
    '$1{ ga4MeasurementId: "G-PLANT" }',
  );
  assert.notEqual(withGa, ENV_CONFIG, "the plant found AD_CONVERSIONS");
  assert.equal(isLive(analytics), false, "no GA4 id in production today");
  assert.equal(isLive(analytics, withGa), true);
});

test("academies in a country: no 'first academies train in' a country anywhere, no dictionary keeps it (ACA-2945)", () => {
  assert.deepEqual(firstAcademiesClaims(), []);
  for (const [lang, dict] of [
    ["ar", AR],
    ["ru", RU],
  ])
    assert.deepEqual(dictionaryClaims(dict, lang), [], lang);
  for (const lang of TWELVE) assert.deepEqual(dictionaryClaims(dictionaryOf(lang), lang), [], lang);
});

test("academies in a country: the About page puts academies in no country, in English, Arabic or Russian (ACA-2945)", () => {
  assert.ok(ABOUT_DOC, "the About page is on the landing");
  assert.deepEqual(pageCountryClaims(ABOUT_DOC, null, "en"), []);
  assert.deepEqual(pageCountryClaims(ABOUT_DOC, AR, "ar"), []);
  assert.deepEqual(pageCountryClaims(ABOUT_DOC, RU, "ru"), []);
  // The approved board's place card is there (the check reads something).
  const words = wordsOf(ABOUT_DOC).map((w) => w.text);
  assert.ok(words.includes("Academies anywhere in the world"), "the place card's title");
  assert.ok(words.includes("Built in the UAE, for academies everywhere."), "the worldwide lede");
});

test("academies in a country: the Contact page puts academies in no country, and its title is the worldwide line in every language (ACA-2945)", () => {
  assert.ok(CONTACT_DOC, "the Contact page is on the landing");
  assert.deepEqual(pageCountryClaims(CONTACT_DOC, null, "en"), []);
  assert.deepEqual(pageCountryClaims(CONTACT_DOC, AR, "ar"), []);
  assert.deepEqual(pageCountryClaims(CONTACT_DOC, RU, "ru"), []);
  // The worldwide title is there (the check reads something), and every language translates it.
  assert.ok(
    wordsOf(CONTACT_DOC).some((w) => w.text === CONTACT_TITLE),
    "the Contact title",
  );
  for (const [lang, dict] of [["ar", AR], ["ru", RU], ...TWELVE.map((l) => [l, dictionaryOf(l)])])
    assert.ok(dict.strings?.[CONTACT_TITLE], `${lang}: the Contact title is translated`);
});

test("academies in a country: the guard fails on planted lines and passes the worldwide ones (ACA-2945)", () => {
  const about = (...texts) => ({
    _id: "page-about",
    _type: "page",
    path: "/about",
    sections: [{ _type: "companyFacts", _key: "facts", items: texts.map((title) => ({ title })) }],
  });
  const lt6 = "Our first academies train in the United Arab Emirates and Saudi Arabia.";
  assert.equal(firstAcademiesClaims([about(lt6)]).length, 1);
  assert.equal(firstAcademiesClaims([about("Our first academies train in Qatar.")]).length, 1);
  assert.equal(firstAcademiesClaims([about("Our first academies play in the Gulf.")]).length, 1);
  assert.equal(firstAcademiesClaims([about("Where our first academies train.")]).length, 0);
  // ACA-2991: "first academies in <region>" in any wording, and the bare region claim.
  const lt91 =
    "We're building with our first academies in the Gulf, in English and Arabic from day one.";
  for (const text of [
    lt91,
    "Building with our first academies in the Gulf",
    "Our first academies are in Qatar.",
    "Working with our first academies across the Middle East.",
    "Across the Gulf",
    "Trusted in the Gulf.",
  ])
    assert.equal(firstAcademiesClaims([about(text)]).length, 1, text);
  for (const text of [
    "Built in the UAE, for academies everywhere",
    "Our first academies shape what we build next. Start a free trial, or see it in a demo.",
    "Map of the Gulf: our office in Dubai and academy data stored in Doha, Qatar.",
    "Gulf time, GMT+4",
    "Local options for the UAE and Saudi Arabia: billed in AED or SAR.",
    "Every plan in every Gulf currency",
    // ACA-3137: the signed hosting words place data, not academies.
    "Our home locations are in the Gulf. We use the location in Italy only while no Gulf location can be used.",
  ])
    assert.equal(firstAcademiesClaims([about(text)]).length, 0, text);
  // A region claim next to a hosting sentence still fails.
  assert.equal(
    firstAcademiesClaims([about("Our data is in Italy. Trusted in the Gulf.")]).length,
    1,
  );
  assert.equal(dictionaryClaims({ strings: { [lt91]: "x" } }, "ar").length, 1);
  assert.equal(
    dictionaryClaims({ strings: {}, marks: { "Across the Gulf": "x" } }, "ru").length,
    1,
  );
  assert.equal(
    dictionaryClaims({ strings: { "Built in the UAE, for academies everywhere": "x" } }, "ar")
      .length,
    0,
  );
  assert.equal(dictionaryClaims({ strings: { [lt6]: "x" } }, "de").length, 1);
  assert.equal(
    dictionaryClaims({ strings: { "Where our first academies train.": "x" } }, "de").length,
    0,
  );

  // English: academies put in a country fail, either way round.
  for (const text of [
    lt6,
    "Academies in Saudi Arabia run on Academorix.",
    "Trusted by academies across the Gulf.",
    "Built for the Gulf's academies.",
    "UAE academies use it every day.",
  ])
    assert.equal(pageCountryClaims(about(text), null, "en").length, 1, text);
  // The worldwide lines, the registered name and the local options pass.
  for (const text of [
    "Built in the UAE, for academies everywhere.",
    "Academies anywhere in the world",
    "Figentra Technologies FZ-LLC, United Arab Emirates.",
    "Academorix is a brand of Figentra Technologies FZ-LLC, a software company in the United Arab Emirates.",
    "Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where the law requires it.",
    "Family invoices follow each academy's own VAT status.",
  ])
    assert.equal(pageCountryClaims(about(text), null, "en").length, 0, text);

  // Arabic and Russian, as served through a dictionary.
  const shownIn = (en, tr, lang) =>
    pageCountryClaims(about(en), { strings: { [en]: tr }, marks: {} }, lang).length;
  assert.equal(
    shownIn(
      lt6,
      "تتدرّب أولى أكاديمياتنا في الإمارات العربية المتحدة والمملكة العربية السعودية.",
      "ar",
    ),
    1,
  );
  assert.equal(shownIn("Academies in the Gulf", "أكاديميات في الخليج", "ar"), 1);
  assert.equal(
    shownIn(
      "Built in the UAE, for academies everywhere.",
      "بُنيت في الإمارات، لأكاديميات في كل مكان.",
      "ar",
    ),
    0,
  );
  assert.equal(
    shownIn("Academies anywhere in the world", "أكاديميات في أي مكان في العالم", "ar"),
    0,
  );
  assert.equal(
    shownIn(
      lt6,
      "Наши первые академии тренируются в Объединённых Арабских Эмиратах и Саудовской Аравии.",
      "ru",
    ),
    1,
  );
  assert.equal(shownIn("Academies in Qatar", "Академии в Катаре", "ru"), 1);
  assert.equal(
    shownIn(
      "Built in the UAE, for academies everywhere.",
      "Создано в ОАЭ для академий по всему миру.",
      "ru",
    ),
    0,
  );
  assert.equal(shownIn("Academies anywhere in the world", "Академии в любой точке мира", "ru"), 0);

  // The Contact title: the dropped Gulf line fails in each language, the worldwide one passes.
  const OLD_TITLE = "From the Emirates to the Gulf's academies";
  assert.equal(pageCountryClaims(about(OLD_TITLE), null, "en").length, 1);
  assert.equal(pageCountryClaims(about(CONTACT_TITLE), null, "en").length, 0);
  assert.equal(shownIn(OLD_TITLE, "من الإمارات إلى أكاديميات الخليج", "ar"), 1);
  assert.equal(shownIn(CONTACT_TITLE, "من الإمارات إلى أكاديميات العالم", "ar"), 0);
  assert.equal(shownIn(OLD_TITLE, "Из Эмиратов к академиям Залива", "ru"), 1);
  assert.equal(shownIn(CONTACT_TITLE, "Из Эмиратов к академиям по всему миру", "ru"), 0);
  assert.equal(dictionaryClaims({ strings: { [OLD_TITLE]: "x" } }, "ar").length, 1);
  assert.equal(dictionaryClaims({ strings: {}, marks: { [OLD_TITLE]: "x" } }, "ar").length, 1);
  assert.equal(dictionaryClaims({ strings: { [CONTACT_TITLE]: "x" } }, "ar").length, 0);
  // Where academy data is stored is a data fact, not academies in a country.
  const DATA = "Academy data is stored in Qatar (Doha).";
  assert.equal(pageCountryClaims(about(DATA), null, "en").length, 0);
  assert.equal(shownIn(DATA, "تُخزَّن بيانات الأكاديميات في قطر (الدوحة).", "ar"), 0);
  assert.equal(shownIn(DATA, "Данные академий хранятся в Катаре (Доха).", "ru"), 0);
});

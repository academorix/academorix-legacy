/**
 * Seed: converts the landing's build-time fallback snapshot (`apps/academorix/landing/src/constants/marketing/content`)
 * into Sanity documents and writes two files for `sanity dataset import`. It never talks to the
 * dataset.
 *
 * - `seed/landing.ndjson`         — every English document (`language: "en"`), incl. `navigation-en`
 *   and `siteSettings-en` (import with `--missing`);
 * - `seed/landing-en-replace.ndjson` — the English documents changed since the first import
 *   (`REPLACE_EN`; import with `--replace`);
 * - one file per entry of `CHANGE_SETS` (`seed/change-*.ndjson`, `seed/cutover-*.ndjson`) — a change set: named
 *   English documents with their twin in every language (Arabic, Russian and the twelve) and their
 *   complete translation metadata, to import one change alone;
 * - `seed/landing-ar-full.ndjson` — the Arabic draft of **every** English document (built from the
 *   dictionaries in `content/ar/*`; `<type>-<slug>-ar`, `navigation-ar`, `siteSettings-ar`) plus a
 *   `translation.metadata` document per page-builder document linking EN ↔ AR, in the
 *   doc-i18n v6 shape (`language` on each item). Legal drafts are `translationPending` + noindex.
 * - `seed/landing-<L>-full.ndjson` for every other language of `env.ts` (`ru` and the twelve of the
 *   fifteen-language launch: hi ur bn ml fil fa zh-hans fr es pt-br de tr): the same shape as the
 *   Arabic file (`<enId>-<L>`, `navigation-<L>`, `siteSettings-<L>`, `language: "<L>"`) but **no
 *   metadata** (see next). `ru` is built from the TypeScript dictionaries (`content/ru`), the twelve from
 *   `apps/academorix/landing/public/i18n/<L>.json` (read with `fs`; a string with no translation stays English, which
 *   is the Beta state; only legal drafts are `translationPending` + noindex, as the landing does).
 * - `seed/landing-translation-metadata.ndjson` — ONE `translation.metadata` document per page-builder
 *   document, listing EN and every language that has a twin. Import it LAST with `--replace`: it has
 *   the same `_id`s (`translation-metadata-<enId>`) as the EN ↔ AR ones inside
 *   `landing-ar-full.ndjson` and supersedes them (the Arabic file stays valid on its own).
 *
 *   pnpm --filter @academorix/cms seed           # writes both files, validates everything
 *   pnpm --filter @academorix/cms seed --check   # validates only (used by `test`)
 *
 * Checks (any failure exits 1, nothing is written):
 * - schema conformance: every field exists in the Studio schema, option-list values are allowed,
 *   `_key`s and `_id`s are unique (`convert*` below);
 * - Studio validation rules, offline: required, min/max, regex and custom rules (`./validate.ts`);
 * - Arabic completeness: every prose string has a translation, no dictionary entry conflicts, every
 *   `titleMark` is a substring of its Arabic title (Russian: coverage is reported, not required; the
 *   twelve JSON languages are Beta: partial by design, coverage is only reported);
 * - integrity, every language: a translated string keeps the English one's `{placeholders}`, `{{price:…}}`
 *   tokens, tags, links / addresses and numbers (`skipReason`, shared with the dictionary assembler),
 *   and Latin digits;
 * - round-trip: each document, projected the way the landing's GROQ projects it and passed through
 *   the landing's `normalize.ts`, equals the TS value it came from.
 *
 * Runs under `jiti`, not `sanity exec`: from Sanity v6 `sanity exec` loads scripts through Vite's
 * SSR module runner, which rejects named imports from CommonJS packages (`rrule`, reached via the
 * landing's local content → @academorix/domain). The script needs no Studio context — only the
 * schema and the local content — so plain Node + jiti is enough.
 *
 * Deterministic output: `_id` is `<type>-<slug>` (`-<language>` suffix on a translation; dot-free — ids with dots
 * are private in Sanity), singletons are `<type>-<language>`, and every generated `_key` is a hash
 * of its path, so EN and AR array items share keys.
 */
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { createSchema } from "sanity";

import { AR, conflictingEntries } from "../../landing/src/constants/marketing/content/ar";
import { toDictionary } from "../../landing/src/constants/marketing/content/dictionaries.constant";
import {
  RU,
  conflictingEntries as conflictingRussian,
} from "../../landing/src/constants/marketing/content/ru";
import { LOCAL_LIBRARY } from "../../landing/src/constants/marketing/content/library";
import {
  legalOnlyTexts,
  rootsWithLegalText,
  withoutLegalEntries,
} from "../../landing/src/constants/marketing/content/legal-strings.constant";
import {
  NAVIGATION_ROOT,
  SITE_SETTINGS_ROOT,
  docRoot,
  legalWordsOf,
  withLegalEnglish,
} from "../../landing/src/constants/marketing/content/legal-text.constant";
import {
  LOCAL_DOCS,
  LOCAL_NAVIGATION,
  LOCAL_SITE_SETTINGS,
} from "../../landing/src/constants/marketing/content/local.constant";
import type { AnyDoc } from "../../landing/src/constants/marketing/content/schema";
import {
  dictionaryFor,
  draftDoc,
  isLegalDraft,
  isTechnical,
  translate,
  type Dictionary,
} from "../../landing/src/constants/marketing/content/translate.constant";
import {
  toDoc,
  toLibraryDoc,
  toNavigation,
  type RawDoc,
  type RawLibraryDoc,
} from "../../landing/src/functions/sanity/normalize.function";
import { BASE_LANGUAGE, LANGUAGES } from "../src/constants/env.constant";
import { LIBRARY_TYPES, PAGE_BUILDER_TYPES, schemaTypes } from "../src/constants/schema-types";
import { activeDebt } from "../../../../packages/academorix/cli/src/core/scripts/check/temporary-debts.script.mjs";
// The assembler's own integrity rule (`.mjs`: the web app's build scripts are plain Node).
// @ts-expect-error TS7016: a plain JavaScript module with no declaration file
import { skipReason } from "../../landing/scripts/land-i18n-assemble.mjs";
// The company-name rule (ACA-2113), shared with the web app's guard; typed by its `.d.mts`.
import {
  COMPANY_NAME,
  documentViolations,
  legalTextStrings,
} from "../../landing/scripts/company-name-rule.mjs";
import { CASE_STUDY_DRAFTS } from "./case-study-drafts";
import { createConverter, FEATURED_TYPES, type Json } from "./to-sanity";
import { validateDocument } from "./validate";

const LANGUAGE = "en";
const CHECK_ONLY = process.argv.includes("--check");
const SEED_DIR = resolve(import.meta.dirname, "..", "seed");
const OUT = resolve(SEED_DIR, "landing.ndjson");
const OUT_AR = resolve(SEED_DIR, "landing-ar-full.ndjson");
const OUT_METADATA = resolve(SEED_DIR, "landing-translation-metadata.ndjson");
const I18N_DIR = resolve(import.meta.dirname, "..", "..", "landing", "public", "i18n");
const OUT_EN_REPLACE = resolve(SEED_DIR, "landing-en-replace.ndjson");
const OUT_LIBRARY = resolve(SEED_DIR, "library.ndjson");
const OUT_DRAFTS = resolve(SEED_DIR, "case-studies-drafts.ndjson");
const CHECK_CONFIG = resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "packages",
  "figentra",
  "i18n",
  "check.config.json",
);

/**
 * Legal and consent text fails closed (CTO rulings of 29 Nov 2026, ACA-2837): a language with no
 * native review recorded in `@academorix/i18n` (Russian and the twelve today; Arabic is native)
 * shows the approved English for it, as the landing does (`content/legal-text.ts`). Its twins are
 * drafted with a dictionary without legal entries (the ones used only as legal text, every tagged
 * hosting claim among them, and every text that says where data is hosted:
 * `check.config.json` `fallbackToEnglish.pattern`), and every legal landing key and tagged hosting
 * claim (`LANDING_LEGAL_TEXTS.hostingClaims`) of a twin holds the English document's text
 * (`withLegalEnglish`).
 */
const HOSTING = new RegExp(
  JSON.parse(readFileSync(CHECK_CONFIG, "utf8")).fallbackToEnglish.pattern,
);
const LEGAL_ONLY = legalOnlyTexts();
const servedDictionary = (id: string, dict: Dictionary): Dictionary =>
  legalWordsOf(id) === "approved" ? withoutLegalEntries(dict, LEGAL_ONLY, HOSTING) : dict;

/**
 * Every English document id that holds legal or consent text, a tagged hosting claim, or says where
 * data is hosted.
 */
const LEGAL_ENGLISH_IDS = rootsWithLegalText().map((root) => {
  if (root === SITE_SETTINGS_ROOT) return `siteSettings-${LANGUAGE}`;
  if (root === NAVIGATION_ROOT) return `navigation-${LANGUAGE}`;
  return root.replace(".", "-");
});
/**
 * English documents whose content changed after the first import (2026-09-28): `--missing`
 * would skip them, so they are also written to `landing-en-replace.ndjson` for a `--replace`
 * import. siteSettings gained the site-wide copy; page-home's appShowcase gained its slides.
 * Clear this list once they are imported.
 */
const REPLACE_EN = new Set([
  // 2026-09-29: also gained `preferences` (footer language + currency pickers), and the
  // redesigned consent card's copy (`consent.*`: preferences view, category descriptions,
  // "Privacy choices" footer link). `siteSettings-ar` is replaced by `landing-ar-full.ndjson`.
  "siteSettings-en",
  "page-home",
  // 2026-09-29: SEO descriptions shortened to ≤160 characters.
  "page-features",
  "page-safety",
  "page-trust",
  // 2026-09-29: /ai became "The Academorix Engine"; the AI mega-menu became one link; the
  // resource hubs list real documents; System status moved to status.academorix.com.
  "page-ai",
  "page-resources",
  "navigation-en",
  "resource-blog",
  "resource-guides",
  "resource-templates",
  "resource-case-studies",
  "resource-webinars",
  "resource-help",
  "resource-changelog",
  // 2026-09-29 / 2026-10-04: pricing (plans, limits and trial from `@academorix/domain`; VAT
  // "not currently charged"), shared on page-home's teaser. 2026-10-18: QAR / KWD / BHD / OMR
  // price points and regions (row 5.16); `siteSettings-en` gained their currency labels.
  // 2026-11-15 (owner pricing decisions D1–D29): Business 1,099, Enterprise from 3,299 with
  // 2,000 athletes, USD from the price book, extra-athlete prices, add-ons by plan, FAQ;
  // page-ai's plan answer moved to footage hours (it is listed above). Review round
  // (2026-11-14): only live offers; priced-but-not-purchasable add-ons in a "Coming soon"
  // pricingAddOns section; `siteSettings-en` labels.pricing.noOverage / upgradeInstead now read
  // "coming soon" (siteSettings-en is listed above).
  "page-pricing",
  "solution-sports-academies",
  // 2026-09-29: "Guardian" for the role and legal acts, "Family" for people-facing places
  // (`solution-families` replaces `solution-parents`; next.config.mjs redirects the old URL).
  "page-solutions",
  "solution-families",
  "solution-academy-owners",
  "solution-gyms-and-activity-centres",
  "solution-schools",
  "solution-swim-schools",
  // 2026-09-29: legal drafts for counsel review (the company's legal name), each with the
  // "Pending legal review — English prevails" notice; About gained "Who we are".
  "legal-terms",
  "legal-privacy",
  "legal-dpa",
  "legal-cookies",
  "page-legal",
  "page-about",
  // 2026-10-11 (landing launch): hosting stated truthfully as EU (Encore Cloud, Ireland) in the
  // Trust center, page-safety, page-ai and the legal drafts (above); sub-processor rows for
  // Neon and Twilio / Unifonic (a support chat row was seeded then; it left the stack on 2026-11-17); Careers points to the contact page; siteSettings-en
  // gained `forms.beta` and the store buttons' beta labels. page-download is new (imported by
  // `--missing`).
  "page-careers",
  // 2026-11-11 (owner decision: desktop apps are direct downloads): /download leads with the
  // visitor's device and lists Mac, Windows, iPhone / iPad and Android (`appDownloads`);
  // `siteSettings-en` gained the Mac / Windows "email me" options; navigation links the page.
  "page-download",
  // 2026-11-14: page-home (above) changed again: see CHANGE_SETS, `change-2026-11-14-home.ndjson`.
]);

/**
 * Small change sets, each written to its own file: the English documents named here, their twin
 * in every language the seed builds (`twinIdOf`: Arabic, Russian and the twelve, exactly as in the
 * full-locale files) and their COMPLETE `translation.metadata` (EN plus every language, the same
 * document as in `landing-translation-metadata.ndjson`, so a `--replace` import never drops a
 * language link). Import one with `--replace` to ship that change alone; `landing-en-replace.ndjson` and `landing-ar-full.ndjson` carry far more
 * (safety, trust, legal, AI, pricing, site settings) and must not be imported for a small change.
 */
const CHANGE_SETS: Readonly<Record<string, readonly string[]>> = {
  // 2026-11-14, SAFE TO IMPORT NOW: the home page's per-persona link text
  // (`personas[].linkLabel`; deploy the Studio schema first), the sports FAQ counted from the
  // registry and the sport pages, and the AI teaser badge "Beta" without the sparkle. No
  // residency, hosting or legal text. Diff the live page-home / page-home-ar first: `--replace`
  // discards Studio edits made since the last import.
  "change-2026-11-14-home.ndjson": ["page-home"],
  // ACA-2108 (owner-approved 23 Nov 2026): terms, privacy and DPA v1.0, effective 1 December 2026
  // (apps/academorix/docs/src/internal/policies/legal/v1.0.2; final in Arabic, `translationFinal: ["ar"]`, indexed), and every page, menu
  // and setting that stated hosting or the company, now as DPA v1.0.1 says (Google Cloud in Doha,
  // Qatar, me-central1; at least 14 days' written notice before data goes to another region);
  // the Trust centre's sub-processors as DPA Annex C; the company's name as its
  // registered name (`COMPANY_FACTS`, "Figentra Technologies FZ-LLC" since ACA-2547). Like
  // every change set it carries each document's twin in every language and the complete metadata (`changeSet`): Arabic is the approved v1.0; Russian
  // and the twelve show the three documents in full English v1.0 (`dictionaryFor`), with the
  // notice and noindex. It supersedes the former `cutover-uae-residency.ndjson`, whose UAE
  // wording is no longer true.
  "change-legal-v1.ndjson": [
    "legal-terms",
    "legal-privacy",
    "legal-dpa",
    // the company's name only (its registered name, `COMPANY_FACTS`); both stay drafts
    "legal-cookies",
    "legal-delete-account",
    "page-legal",
    "page-trust",
    "page-security",
    "page-data-residency",
    "page-safety",
    "page-ai",
    "page-home",
    "page-about",
    "page-contact",
    "page-press",
    "page-status",
    "page-demo",
    "page-founding",
    "page-enterprise",
    "page-oversight",
    "page-product",
    "page-product-branches",
    "page-product-setup",
    "page-add-on-store-app",
    "page-integration-quickbooks",
    "page-integration-xero",
    "page-integration-odoo",
    // apps processing data outside the data location (was "outside the UAE"), the company's name on pricing
    "page-integrations",
    "page-product-apps",
    "page-product-finance",
    "page-pricing",
    "solution-families",
    "solution-medical-staff",
    "solution-schools",
    "navigation-en",
    "siteSettings-en",
  ],
  // ACA-971 (2026-11-26): the child safety standards, a draft for counsel review (notice,
  // noindex), its card on the legal index and its footer link. The page itself is served from the
  // snapshot until this is imported (`docs/land` lists it); diff page-legal and navigation-en first.
  "change-child-safety.ndjson": ["legal-child-safety", "page-legal", "navigation-en"],
  // 2026-11-23 (ACA-2135, owner "Founding offer as an Ops setting", and the scope of that
  // afternoon): the founding offer is now {months} months free on Pro for the first {places}
  // academies to sign up, automatic and with no card, then the list price with a card asked for
  // {noticeDays} days before the first charge; no founding price, no closing date, not
  // invite-only (that is an Ops setting of its own). /founding (hero card fields
  // `free` / `after` replace `perMonth` / `listPrice`, the `closed.ended` state is gone: deploy the
  // Studio schema first), the /pricing founding section and the /founding brief in the navigation.
  "change-founding-v1.ndjson": ["page-founding", "page-pricing", "navigation-en"],
  // ACA-2543 (CTO ruling 28 Nov 2026, legal text v2.2): every sentence that said where data lives
  // reads `DATA_LOCATION` (`@academorix/domain/company-facts`): stored in Finland (Helsinki), for now, some AI and
  // video processing in the EU or the US with consent. The former region wording is gone from
  // every page, menu and setting below, in English, Arabic and Russian; the twelve languages show
  // English for the changed sentences. Diff each live document first: `--replace` discards Studio
  // edits made since the last import.
  "change-data-location.ndjson": [
    "page-trust",
    "page-security",
    "page-data-residency",
    "page-enterprise",
    "page-ai",
    "page-integrations",
    "page-integration-quickbooks",
    "page-integration-xero",
    "page-integration-odoo",
    "page-product-apps",
    "page-product-branches",
    "page-product-finance",
    "navigation-en",
    "siteSettings-en",
  ],
  // ACA-2837 (CTO rulings of 29 Nov 2026, risk normal; no legal text changes, only the language it
  // shows in): legal and consent text fails closed. Russian and the twelve languages (no native
  // review recorded in `@academorix/i18n`) show the approved English for every legal and consent
  // text (the consent banner, each form's permission line and privacy line, the DPA section and the
  // sub-processor list, the e-signature and ad-consent wording, the legal notices, the /legal
  // index) and for every text that says where data is hosted; Arabic is unchanged. Every document
  // that holds such text, with its twin in every language (computed: `LEGAL_ENGLISH_IDS`). The site
  // already shows English there whatever the dataset holds (`withLegalEnglish` in the loader); this
  // brings the dataset in line. Diff each live document first: `--replace` discards Studio edits.
  "change-2026-11-29-legal-english.ndjson": LEGAL_ENGLISH_IDS,
  // ACA-2603: the Apps store home (apps.academorix.com), a new document: words only, the shelves,
  // statuses and prices come from the catalogue at render time. Deploy the Studio schema first
  // (`appsStoreHome`), then import this file with `--missing` (nothing to replace yet). The landing
  // serves the repo's copy until it is imported.
  "change-apps-store.ndjson": ["page-apps-store"],
  // ACA-2603 wave a5: the store home drawn from the AppsStoreHome boards (v94): the header's Request
  // an app, plan and Book a demo, the ink band's picture and sample panel, the category note and
  // counts, the card words, the spotlights, the partners strip, the request slab and the footer
  // columns; "On the pitch" is "Sessions and events". Deploy the Studio schema first, then import this
  // file with `--replace` (it carries the Arabic and Russian twins).
  "change-apps-store-a5.ndjson": ["page-apps-store"],
  // ACA-2604: the store's category pages (board AppsStoreCategory, v94): each category's "Also useful"
  // title and apps, its rules panel and its cards' sample messages; the category page's words (eyebrow,
  // menu, fact chips, filter row, empty line) and the header search's short placeholder. Deploy the
  // Studio schema first, then import this file with `--replace` (it carries the Arabic and Russian
  // twins); it supersedes change-apps-store-a5.ndjson.
  "change-apps-store-a5-category.ndjson": ["page-apps-store"],
  // ACA-2605: the store's app pages (board AppsStoreApp, v94, example Own domain): the page's shared
  // words (price card, gallery, reads and changes, reviews row, related apps, price by plan, who
  // processes its data, before you add it) and Own domain's own words. Deploy the Studio schema first,
  // then import this file with `--replace` (it carries the Arabic and Russian twins); it supersedes
  // change-apps-store-a5-category.ndjson.
  "change-apps-store-a5-app.ndjson": ["page-apps-store"],
  // ACA-2607: the request dialog and the empty search's category chips (board AppsStoreRequest, v94);
  // the slab's action moves from the hello@ mail link to "#request". Deploy the Studio schema first,
  // then import this file with `--replace` (it carries the Arabic and Russian twins); it supersedes
  // change-apps-store-a5-app.ndjson. r3 (ACA-2605, CTO ruling, 30 Nov): the app page's price card
  // gains "soon", "ask" and "askNamed" (while paid apps can't be charged it says they are coming and
  // offers Ask for it in place of Add). r5 (ACA-2605, CTO ruling, 30 Nov): every plan of the card has
  // one primary action, free connections and included plans hand off too, so the card gains "setUp"
  // (after "Opens your console." on a plan with no price).
  "change-apps-store-a5-request.ndjson": ["page-apps-store"],
  // ACA-2608: the landing's Apps page becomes a short overview (board AppsStoreLanding, v94): one
  // `appsLanding` section (the intro with the app shelf, three cards, the store band) replaces the
  // seven sections, and the Product menu gains "Apps store" (a `store:/` link, left out where the
  // store is closed). Deploy the Studio schema first (`appsLanding`, the `store:/` link rule), then
  // import this file with `--replace` (it carries every language's twin). Diff page-product-apps and
  // navigation-en first: `--replace` discards Studio edits made since the last import.
  "change-apps-landing-a5.ndjson": ["page-product-apps", "navigation-en"],
  // ACA-2609: the landing's Integrations page becomes the integrations hub (boards AppsStoreHub, v94):
  // `integrationsHub` (the hero beside the drift-and-connect drawing), `integrationsApps` ("Every
  // connection, by what it does", with the app each lives in) and `integrationsRequest` (the store's
  // request slab, in the store's words) replace the hero, directory, controls, reach, next and closing
  // sections; Marketing's "Works with" band says "Works with, not endorsed by" beside its partner tiles.
  // r3 (CTO ruling, 30 Nov): `integrationsReach` ("Not in the list": Zapier, the developer API, writing
  // to us) is back between the directory and the request slab, each box drawn only where it is true.
  // Deploy the Studio schema first (the three sections), then import this file with `--replace` (it
  // carries every language's twin). Diff page-integrations and page-product-marketing first:
  // `--replace` discards Studio edits made since the last import.
  "change-integrations-hub-a5.ndjson": ["page-integrations", "page-product-marketing"],
  // ACA-2604 r5 (CTO ruling, 30 Nov): three Russian words, English unchanged. The breadcrumb's name is
  // «Навигационная цепочка» on every page (pricing, library, store; was «Хлебные крошки»), the invoice
  // status "Paid" is «Оплачено» (was «Оплатили»), and the store's category page pairs «Бесплатные»
  // with «Платные» in its price filter and chip (one app's price stays «Бесплатно»). These are the
  // documents whose Russian twin changed; import this file with `--replace` (no schema change). It
  // supersedes change-apps-store-a5-request.ndjson for page-apps-store. Diff each live document
  // first: `--replace` discards Studio edits made since the last import.
  "change-ru-words-r5.ndjson": [
    "page-about",
    "page-add-on-payroll-wps",
    "page-add-on-shop",
    "page-apps-store",
    "page-integration-stripe",
    "page-pricing-add-ons",
    "page-product",
    "page-resources",
  ],
  // ACA-2604 r6 (CTO ruling, 30 Nov): one Russian word, English unchanged. The platform page's fees
  // board names its column of families who paid «Оплатили» again (beside «К оплате» and «Напомнили»),
  // through the money bento's own words; the invoice status stays «Оплачено» everywhere else. Only
  // page-product's Russian twin changed; import this file with `--replace` (no schema change). It
  // supersedes change-ru-words-r5.ndjson for page-product. Diff the live document first: `--replace`
  // discards Studio edits made since the last import.
  "change-ru-words-r6.ndjson": ["page-product"],
  // ACA-2970 (CTO 1 Dec 2026, landing truth, risk normal): the Marketing page names the channels a
  // campaign really uses (email, push, text and in-app) and no longer offers WhatsApp marketing,
  // Meta or social posting as Marketing; Meta and TikTok are the Ads connector's, Coming. English,
  // Arabic and Russian are rewritten; the twelve languages show English for the changed sentences
  // until their translation delta. Diff the live page-product-marketing first: `--replace` discards
  // Studio edits made since the last import.
  "change-2026-12-01-marketing-channels.ndjson": ["page-product-marketing"],
  // ACA-2946 (owner ruling, CTO 1 Dec 2026): our working week is Monday to Friday, the weekend
  // Saturday and Sunday. The Contact page's reply chip, "When we reply" and its drawn week, and the
  // press contact line; English, Arabic and Russian rewritten, the twelve languages show English
  // for the changed sentences until their delta. Diff page-contact and page-press first.
  "change-2026-12-01-working-week.ndjson": ["page-contact", "page-press"],
  // ACA-2971 (CTO 1 Dec 2026, landing truth, risk normal; follows ACA-2970): production has no
  // WhatsApp number and the Ads connector is off sale, so the landing sells neither as live.
  // WhatsApp is Coming on /product/messaging, /product/enrolment, /product/apps, /integrations
  // (every integration page carries the directory's words) and /pricing; it left every sport page's
  // works-with line; Own WhatsApp number and the plans' WhatsApp allowance stay listed with their
  // price and a Coming chip. The Ads connector page speaks in the future tense. English, Arabic
  // and Russian are rewritten; the twelve languages carry the translation delta. The changelog's
  // dated correction lines are in library.ndjson. The re-merge with the Apps store (dev43): the
  // store's Reach families rule no longer names WhatsApp (page-apps-store; after the store's own
  // change sets above), and Marketing's Works with lede keeps "Works with, not endorsed by" with
  // the ad channels Coming (page-product-marketing, after change-integrations-hub-a5). Diff each
  // live document first: `--replace` discards Studio edits made since the last import.
  "change-2026-12-01-whatsapp-ads.ndjson": [
    "page-add-on-ads-connector",
    "page-add-on-sms-sender",
    "page-add-on-whatsapp-number",
    "page-apps-store",
    "page-integration-footbar",
    "page-integration-freshdesk",
    "page-integration-google-calendar",
    "page-integration-meta",
    "page-integration-odoo",
    "page-integration-quickbooks",
    "page-integration-resend",
    "page-integration-stripe",
    "page-integration-tawk-to",
    "page-integration-tiktok",
    "page-integration-twilio",
    "page-integration-uae-pass",
    "page-integration-unifonic",
    "page-integration-webhooks-api",
    "page-integration-whatsapp",
    "page-integration-xero",
    "page-integration-zapier",
    "page-integration-zendesk",
    "page-integrations",
    "page-pricing",
    "page-pricing-add-ons",
    "page-product-apps",
    "page-product-enrolment",
    "page-product-marketing",
    "page-product-messaging",
    "sport-athletics",
    "sport-basketball",
    "sport-football",
    "sport-gymnastics",
    "sport-handball",
    "sport-karate",
    "sport-padel",
    "sport-swimming",
    "sport-tennis",
    "sport-volleyball",
  ],
  // ACA-2971 follow-up (dev44b, CTO 1 Dec 2026, landing truth, risk normal): our own WhatsApp
  // Business account is not set up, so nothing sells WhatsApp as live. The priced example month on
  // /pricing/add-ons is built from add-ons on sale only (White label in Own WhatsApp number's place,
  // no WhatsApp messages; the amounts come from the price book), and Own WhatsApp number's search
  // and share description, which the related cards on the SMS sender and Ads connector pages also
  // show, says Coming. Premium support's "WhatsApp line" left the price book and the store (code,
  // not Sanity). English, Arabic and Russian rewritten; the twelve languages carry the two new
  // sentences. Import after change-2026-12-01-whatsapp-ads.ndjson; diff each live document first:
  // `--replace` discards Studio edits made since the last import.
  "change-2026-12-01-whatsapp-support.ndjson": [
    "page-add-on-ads-connector",
    "page-add-on-sms-sender",
    "page-add-on-whatsapp-number",
    "page-pricing-add-ons",
  ],
  // ACA-2971 / ACA-2946 lt5 (dev44c, CTO 1 Dec 2026, landing truth, risk normal): the Marketing
  // tour's Google Analytics tile is Coming like the ad channels (no academy can enter its own GA4
  // id; the platform's is empty in production), with its works-with line; the local-options
  // sentence ("Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where
  // the law requires it.") on Contact's "Where we work" and About's "Where we operate"; the Shop
  // tour's "A tax invoice for every order" is "An invoice for every order" (Figentra is not
  // VAT-registered). English, Arabic and Russian rewritten; the twelve languages carry the three
  // new sentences. Import after change-2026-12-01-whatsapp-support.ndjson; diff each live document
  // first: `--replace` discards Studio edits made since the last import.
  "change-2026-12-01-landing-truth-lt5.ndjson": [
    "page-about",
    "page-contact",
    "page-product-marketing",
    "page-product-shop",
  ],
  // ACA-2941 (owner, 30 Nov 2026): the contact page no longer carries the "Ask Academorix AI" band
  // (`helpChatBand`, gone from the Studio schema and the landing); the site-wide launcher stays.
  // Until this is imported the landing serves the snapshot contact page (a dataset page with a
  // section it cannot draw is not served). Diff page-contact first: `--replace` discards Studio edits.
  "change-2026-11-30-contact-no-ask-band.ndjson": ["page-contact"],
  // ACA-2608 (CTO, 30 Nov 2026): one integrations entry everywhere. The footer drops its injected
  // "Integrations" item (the phone footer picks "Apps and integrations" instead). /product/apps is
  // the appsLanding page (change-apps-landing-a5 above): its store band opens the Apps store and its
  // works strip links to /integrations. Import after the landing-truth sets above; diff
  // page-product-apps and navigation-en first: `--replace` discards Studio edits.
  "change-2026-11-30-apps-one-integrations-entry.ndjson": ["page-product-apps", "navigation-en"],
  // ACA-2971 / ACA-2946 lt6 (dev44d, CTO 1 Dec 2026, landing truth, risk normal): About's fact
  // card "United Arab Emirates, Saudi Arabia, across the Gulf" left for the ACA-2946 worldwide line;
  // its "AED, SAR or USD" card stays (the product bills in USD outside its listed markets). The card
  // itself is the approved board's (ACA-2945 re-merge, 1 Dec 2026): "Academies anywhere in the world"
  // / the registered name, United Arab Emirates, with the venue drawing; lt6's "Our first academies
  // train in the United Arab Emirates and Saudi Arabia." is dropped (no academies-in-a-country claim;
  // KSA only as a local option, the live-claims guard), so this set and
  // change-2026-12-01-about-today.ndjson carry the same page-about. English, Arabic and Russian
  // rewritten; the twelve languages carry the lede. The 2026-10-13 release's dated ZATCA correction line is in
  // library.ndjson. The Apps store's Coming lines are code, not Sanity. Import after
  // change-2026-12-01-landing-truth-lt5.ndjson; diff the live document first: `--replace` discards
  // Studio edits made since the last import.
  "change-2026-12-01-landing-truth-lt6.ndjson": ["page-about"],
  // ACA-2971 lt7 (dev44e, CTO 1 Dec 2026, landing truth, risk normal): no page changes, so no change
  // set. Three release notes gain a dated correction line (English, Arabic, Russian; release notes
  // have no twelve-language twins, so they cannot be a change set): 2026-10-13 and Academorix 1.0
  // (Payroll is not available yet) and 2026-10-11 (an academy's own Stripe account). They ride in
  // library.ndjson; re-import its three changelogEntry documents (and their -ar twins) after
  // change-2026-12-01-landing-truth-lt6.ndjson, diffing the live documents first.
  // ACA-2940 (owner approved the boards, CTO go 1 Dec 2026, risk normal): the Marketing hero is hero A,
  // "One yes, every channel": the hero gains `reach` (the stage's words: the composer, the four
  // channels a campaign is sent on today, the consent record, the unsubscribe, the website, the
  // results and the two "no" chips); the ad channels stay in the Coming row, never on the stage, and
  // the Arabic lead writes the name in Arabic letters. Deploy the Studio schema first (`growHero.reach`).
  // English, Arabic and Russian written; the twelve languages show English for the stage's words
  // until their translation delta. Import after change-2026-12-01-marketing-channels.ndjson,
  // change-2026-12-01-whatsapp-ads.ndjson and change-2026-12-01-landing-truth-lt5.ndjson; diff the
  // live page-product-marketing first: `--replace` discards Studio edits made since the last import.
  "change-2026-12-01-marketing-hero.ndjson": ["page-product-marketing"],
  // ACA-2941 (board ContactMap B "Night flight", owner approved 1 Dec 2026; CTO go, risk normal):
  // the Contact page's "Where we are" becomes the night-flight map (companyFacts layout `flight`
  // and its words), the title and "Where we work" take the worldwide line, and the local-options
  // sentence sits under "Where we work". Deploy the Studio schema first (layout `flight`, the
  // `flight` object, an item's `note`). English, Arabic and Russian are written; the twelve
  // languages carry the translation delta. Import after change-2026-12-01-landing-truth-lt5.ndjson;
  // diff the live page-contact first: `--replace` discards Studio edits made since the last import.
  "change-2026-12-01-contact-map.ndjson": ["page-contact"],
  // ACA-2945 (boards LandAboutToday*, owner-approved 1 Dec 2026, risk normal): About's "Where Academorix
  // stands today" cards each name a thumbnail of the brand set (`illustration`) and take the worldwide
  // line: the lede, the languages card (the landing's count) and the place card (the registered name,
  // United Arab Emirates); Arabic writes أكاديموريكس in the title. English, Arabic and Russian are
  // rewritten; the twelve languages show English for the changed sentences until their delta. Deploy
  // the Studio schema first (`companyFact.illustration`), then diff the live page-about: `--replace`
  // discards Studio edits made since the last import. Import last, after
  // change-2026-12-01-landing-truth-lt6.ndjson (the same page-about).
  "change-2026-12-01-about-today.ndjson": ["page-about"],
};

/** The Arabic twin's id: `siteSettings-en` → `siteSettings-ar`, `page-home` → `page-home-ar`. */
const arabicIdOf = (id: string) => twinIdOf(id, "ar");
/** A language's twin id: `siteSettings-en` → `siteSettings-ru`, `page-home` → `page-home-ru`. */
function twinIdOf(id: string, language: string): string {
  return id.endsWith("-en") ? `${id.slice(0, -3)}-${language}` : `${id}-${language}`;
}
/**
 * Documents that were imported before and no longer exist in the snapshot. A human deletes
 * them after the imports (the seed prints the command); an import never deletes anything.
 */
const STALE_IDS = [
  "resource-status",
  "resource-status-ar",
  "translation-metadata-resource-status",
  // 2026-09-29: `/solutions/parents` became `/solutions/families` (solution-families).
  "solution-parents",
  "solution-parents-ar",
  "translation-metadata-solution-parents",
  // 2026-09-29: the family-communication library articles dropped "parent" from their slugs
  // (library.ndjson has the new documents; next.config.mjs redirects the old URLs).
  "post-parent-communication-without-the-message-storm",
  "post-parent-communication-without-the-message-storm-ar",
  "translation-metadata-post-parent-communication-without-the-message-storm",
  "post-parent-communication-playbook",
  "post-parent-communication-playbook-ar",
  "translation-metadata-post-parent-communication-playbook",
];
/** Superseded by `landing-ar-full.ndjson` (partial stubs); removed when the seed runs. */
const OLD_AR = resolve(SEED_DIR, "landing-ar.ndjson");

const schema = createSchema({ name: "seed", types: schemaTypes });
const errors: string[] = [];
const converter = createConverter(schema, errors);

function toDocument(
  value: { _type: string },
  _id: string,
  createdAt: string,
  language: string = LANGUAGE,
): Json {
  return converter.toDocument(value, _id, createdAt, language);
}

// Seed documents in the order the local content lists them; the loader orders by `_createdAt`.
const base = Date.parse("2026-09-28T00:00:00Z");
let n = 0;
const stamp = () => new Date(base + 1000 * n++).toISOString();

type Doc = { _id: string; _type: string } & { [k: string]: Json };

/** A converted document plus the TS value it came from (for the round-trip check). */
interface Built {
  doc: Doc;
  source: unknown;
  kind: "doc" | "navigation" | "siteSettings" | "library";
}

const english: Built[] = [];
const metadata: Json[] = [];

/**
 * One translation language of the seed. `ar` is complete and strict (a missing string fails the
 * seed); `ru` and the twelve JSON languages are Beta: strings without a translation stay English and
 * are only counted. `silent`: the landing's rule for the twelve: a draft is pending only when it is
 * legal (English prevails), not whenever a string is missing, so no page carries a notice.
 */
interface LangSpec {
  id: string;
  dict: Dictionary;
  strict: boolean;
  silent: boolean;
}

const SPECS: LangSpec[] = [];
const dictErrors: string[] = [];
for (const l of LANGUAGES) {
  if (l.id === BASE_LANGUAGE) continue;
  if (l.id === "ar")
    SPECS.push({ id: "ar", dict: servedDictionary("ar", AR), strict: true, silent: false });
  else if (l.id === "ru")
    SPECS.push({ id: "ru", dict: servedDictionary("ru", RU), strict: false, silent: false });
  else {
    const file = resolve(I18N_DIR, `${l.id}.json`);
    let dict: Dictionary | null = null;
    try {
      dict = toDictionary(JSON.parse(readFileSync(file, "utf8")));
    } catch {
      /* reported below */
    }
    if (dict)
      SPECS.push({ id: l.id, dict: servedDictionary(l.id, dict), strict: false, silent: true });
    else dictErrors.push(`${l.id}: ${file} is missing or is not a dictionary ({ strings, marks })`);
  }
}
errors.push(...dictErrors);

const conflicts = [
  ...conflictingEntries().map((c) => `ar: "${c}"`),
  ...conflictingRussian().map((c) => `ru: "${c}"`),
];
if (conflicts.length)
  errors.push(`content/{ar,ru}: conflicting translations for ${conflicts.join(", ")}`);

/** Per language: documents, and prose strings with no translation / in all. */
const twins = new Map<string, Built[]>();
const coverage = new Map<string, { missing: number; total: number }>();
const EMPTY: Dictionary = { strings: {}, marks: {} };

/** The draft of an English document in a language (see `draftDoc`; `silent` per `LangSpec`). */
function draftFor<D extends AnyDoc>(spec: LangSpec, en: D) {
  if (!spec.silent) return draftDoc(en, spec.dict, spec.id);
  const { value, missing } = translate(en, dictionaryFor(en, spec.dict, spec.id));
  const legalDraft = isLegalDraft(en, spec.id);
  return {
    value: {
      ...value,
      translationPending: legalDraft,
      seo: legalDraft ? { ...value.seo, noIndex: true } : value.seo,
    } as D,
    missing,
  };
}

function track(spec: LangSpec, id: string, en: unknown, missing: { path: string; text: string }[]) {
  const c = coverage.get(spec.id) ?? { missing: 0, total: 0 };
  c.missing += missing.length;
  c.total += translate(en, EMPTY).missing.length;
  coverage.set(spec.id, c);
  if (spec.strict)
    for (const m of missing) errors.push(`${id}.${m.path}: no Arabic for "${m.text}"`);
}

/**
 * Keeps placeholders, price tokens, tags, links, numbers and Latin digits of the English string.
 * A break in one of the twelve JSON languages (already filtered by the assembler: it should never
 * happen) fails the seed; in `ar` / `ru` (hand-written, owner-accepted: figures may be spelled out
 * or reformatted) it is only counted (`notes`) and summarised.
 */
const notes = new Map<string, string[]>();
function checkIntegrity(spec: LangSpec, id: string, en: unknown, tr: unknown, key = "", path = "") {
  if (typeof en === "string" && typeof tr === "string") {
    if (en === tr || key === "titleMark" || isTechnical(key, en)) return;
    const why = skipReason(en, tr) as string | null;
    if (!why) return;
    const line = `${id}.${path}: translation breaks ${why}: "${en.slice(0, 50)}"`;
    if (spec.silent) errors.push(line);
    else notes.set(spec.id, [...(notes.get(spec.id) ?? []), line]);
  } else if (Array.isArray(en) && Array.isArray(tr)) {
    en.forEach((e, i) => checkIntegrity(spec, id, e, tr[i], key, `${path}[${i}]`));
  } else if (en && tr && typeof en === "object" && typeof tr === "object") {
    for (const [k, v] of Object.entries(en))
      checkIntegrity(spec, id, v, (tr as Record<string, unknown>)[k], k, path ? `${path}.${k}` : k);
  }
}

/** Every English document, translated; stamped after everything else so earlier files stay as they were. */
function buildTwins(spec: LangSpec, stampTwin: () => string): Built[] {
  const out: Built[] = [];
  const add = (en: unknown, id: string, value: { _type: string }, kind: Built["kind"]) => {
    out.push({ doc: toDocument(value, id, stampTwin(), spec.id) as Doc, source: value, kind });
    checkIntegrity(spec, id, en, value);
  };
  for (const docs of Object.values(LOCAL_DOCS)) {
    for (const doc of docs) {
      const id = `${doc._type}-${doc.slug}-${spec.id}`;
      const { value, missing } = draftFor(spec, doc);
      track(spec, id, doc, missing);
      add(doc, id, withLegalEnglish(value, doc, docRoot(doc), spec.id), "doc");
    }
  }
  for (const [kind, en, id] of [
    ["navigation", LOCAL_NAVIGATION, `navigation-${spec.id}`],
    ["siteSettings", LOCAL_SITE_SETTINGS, `siteSettings-${spec.id}`],
  ] as const) {
    const { value: drafted, missing } = translate(en, spec.dict);
    const root = kind === "navigation" ? NAVIGATION_ROOT : SITE_SETTINGS_ROOT;
    const value = withLegalEnglish(drafted, en, root, spec.id);
    track(spec, id, en, missing);
    add(en, id, value as { _type: string }, kind);
  }
  return out;
}

for (const docs of Object.values(LOCAL_DOCS)) {
  for (const doc of docs) {
    const enId = `${doc._type}-${doc.slug}`;
    const en = toDocument(doc, enId, stamp()) as Doc;
    english.push({ doc: en, source: doc, kind: "doc" });
  }
}
english.push({
  doc: toDocument(LOCAL_NAVIGATION, `navigation-${LANGUAGE}`, stamp()) as Doc,
  source: LOCAL_NAVIGATION,
  kind: "navigation",
});
english.push({
  doc: toDocument(LOCAL_SITE_SETTINGS, `siteSettings-${LANGUAGE}`, stamp()) as Doc,
  source: LOCAL_SITE_SETTINGS,
  kind: "siteSettings",
});

// Arabic drafts, stamped after every English document (the loader orders by `_createdAt`).
{
  const spec = SPECS.find((s) => s.id === "ar")!;
  twins.set("ar", buildTwins(spec, stamp));
  // The EN ↔ AR link of every page-builder document (inside `landing-ar-full.ndjson`).
  for (const docs of Object.values(LOCAL_DOCS)) {
    for (const doc of docs) {
      if (!(PAGE_BUILDER_TYPES as readonly string[]).includes(doc._type)) continue;
      const enId = `${doc._type}-${doc.slug}`;
      metadata.push(metadataOf(doc._type, enId, ["ar"]));
    }
  }
}
const arabic = twins.get("ar")!;

/**
 * A `translation.metadata` document (doc-i18n v6 shape: internationalized-array v5 reads the
 * language from `language`, not `_key`) linking an English document to its twins `<enId>-<L>`.
 */
function metadataOf(type: string, enId: string, languages: readonly string[]): Json {
  const item = (language: string, ref: string): Json => ({
    _key: language,
    _type: "internationalizedArrayReferenceValue",
    language,
    value: { _type: "reference", _ref: ref },
  });
  return {
    _id: `translation-metadata-${enId}`,
    _type: "translation.metadata",
    schemaTypes: [type],
    translations: [
      item("en", enId),
      ...languages.map((l) => item(l, l === "en" ? enId : `${enId}-${l}`)),
    ],
  };
}

// Resource library: whole-document translations (EN + AR with the same slug), their
// translation links, and the illustrative case-study drafts (never published).
const library: Built[] = [];
for (const type of LIBRARY_TYPES) {
  const { en, ar } = LOCAL_LIBRARY[type];
  if (en.length !== ar.length) errors.push(`library ${type}: ${en.length} EN vs ${ar.length} AR`);
  for (const doc of en) {
    const enId = `${type}-${doc.slug}`;
    library.push({ doc: toDocument(doc, enId, stamp()) as Doc, source: doc, kind: "library" });
  }
  for (const doc of ar) {
    const enId = `${type}-${doc.slug}`;
    if (!en.some((d) => d.slug === doc.slug)) errors.push(`${enId}-ar: no English document`);
    library.push({
      doc: toDocument(doc, `${enId}-ar`, stamp(), "ar") as Doc,
      source: doc,
      kind: "library",
    });
    metadata.push({
      _id: `translation-metadata-${enId}`,
      _type: "translation.metadata",
      schemaTypes: [type],
      translations: [
        {
          _key: "en",
          _type: "internationalizedArrayReferenceValue",
          language: "en",
          value: { _type: "reference", _ref: enId },
        },
        {
          _key: "ar",
          _type: "internationalizedArrayReferenceValue",
          language: "ar",
          value: { _type: "reference", _ref: `${enId}-ar` },
        },
      ],
    });
  }
}
const libraryMetadataIds = new Set(
  LIBRARY_TYPES.flatMap((t) =>
    LOCAL_LIBRARY[t].en.map((d) => `translation-metadata-${t}-${d.slug}`),
  ),
);
const drafts: Built[] = CASE_STUDY_DRAFTS.map((d) => {
  if (d.status !== "draft" || !d.illustrative)
    errors.push(`${d._id}: drafts must be illustrative drafts`);
  return {
    doc: toDocument(d, `drafts.caseStudy-${d.slug}`, stamp()) as Doc,
    source: d,
    kind: "library",
  };
});

// Russian and the twelve languages of the fifteen-language launch, stamped last (the files that
// existed before this stay byte-identical).
for (const spec of SPECS) if (spec.id !== "ar") twins.set(spec.id, buildTwins(spec, stamp));

/** The combined links: EN plus every language that has a twin, one document per English document. */
const combinedMetadata: Json[] = [];
for (const docs of Object.values(LOCAL_DOCS)) {
  for (const doc of docs) {
    if (!(PAGE_BUILDER_TYPES as readonly string[]).includes(doc._type)) continue;
    combinedMetadata.push(
      metadataOf(
        doc._type,
        `${doc._type}-${doc.slug}`,
        SPECS.map((s) => s.id),
      ),
    );
  }
}

const all = [...english, ...[...twins.values()].flat(), ...library, ...drafts];
const idOf = (d: unknown) => (d as { _id: string })._id;
const ids = [...all.map((b) => b.doc._id), ...metadata.map(idOf)];
const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dupes.length) errors.push(`duplicate _id: ${dupes.join(", ")}`);
{
  // The combined metadata supersedes the EN <-> AR ones by id: one per document, every twin exists.
  const own = combinedMetadata.map(idOf);
  const again = own.filter((id, i) => own.indexOf(id) !== i);
  if (again.length) errors.push(`duplicate metadata _id: ${again.join(", ")}`);
  const known = new Set(all.map((b) => b.doc._id));
  for (const m of combinedMetadata) {
    for (const t of (m as unknown as { translations: { value: { _ref: string } }[] }).translations)
      if (!known.has(t.value._ref)) errors.push(`${idOf(m)}: no document ${t.value._ref}`);
  }
  for (const mid of metadata.map(idOf).filter((x) => !libraryMetadataIds.has(x)))
    if (!own.includes(mid)) errors.push(`${mid}: not covered by the combined metadata`);
}

// Studio validation rules, offline. Warnings (e.g. a long meta description) are reported only.
// Beta languages (everything but Arabic) report validation errors as warnings: a Russian SEO title
// over the limit must not block the other languages' files; the Studio flags it when it is opened.
const warnings: string[] = [];
const betaErrors = new Map<string, string[]>();
const strictLanguage = new Set(SPECS.filter((s) => s.strict).map((s) => s.id));
for (const { doc } of all) {
  const r = await validateDocument(schema, doc);
  const lang = String(doc.language);
  if (lang === LANGUAGE || strictLanguage.has(lang)) errors.push(...r.errors);
  else if (r.errors.length) betaErrors.set(lang, [...(betaErrors.get(lang) ?? []), ...r.errors]);
  warnings.push(...r.warnings);
}
for (const [lang, list] of betaErrors) {
  const kinds = new Map<string, number>();
  for (const e of list) {
    const kind = e.replace(/^.*?\.([^.\]]+): /, "$1: ");
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  warnings.push(
    `${lang} (Beta, not blocking): ${list.length} Studio validation errors: ${[...kinds].map(([k, c]) => `${c} x ${k}`).join("; ")}; first: ${list[0]}`,
  );
}
for (const [lang, lines] of notes)
  warnings.push(
    `${lang}: ${lines.length} strings differ from English in numbers / links / placeholders (hand-written dictionary; first: ${lines[0]})`,
  );

// Round-trip: GROQ projection → normalize → the TS value it came from.
/** Removes what Sanity adds and TS does not carry (`_key`/`_type` on nested objects, bookkeeping). */
function comparable(v: unknown, depth = 0, parentKey = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => comparable(x, depth + 1, parentKey));
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, child] of Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) {
    if (["_id", "_createdAt", "language", "translationPending"].includes(k)) continue;
    if (k === "_key" && parentKey !== "sections") continue;
    if (k === "_type" && depth > 0 && parentKey !== "sections") continue;
    if (child === undefined || child === null) continue;
    out[k] = comparable(child, depth + 1, k);
  }
  return out;
}

function project(b: Built): unknown {
  const d = b.doc as Record<string, unknown>;
  if (b.kind === "doc") {
    return toDoc({ ...d, slug: (d.slug as { current: string }).current } as unknown as RawDoc);
  }
  if (b.kind === "library") {
    return toLibraryDoc({
      ...d,
      slug: (d.slug as { current: string }).current,
    } as unknown as RawLibraryDoc);
  }
  if (b.kind === "navigation") {
    const KIND: Record<string, string> = Object.fromEntries(
      Object.entries(FEATURED_TYPES).map(([k, t]) => [t, k]),
    );
    const menus = (d.menus as Record<string, unknown>[]).map((m) => {
      const f = (m.featured as Record<string, unknown>[] | undefined)?.[0];
      return { ...m, featured: f ? { ...f, kind: KIND[f._type as string] } : null };
    });
    return toNavigation({ ...d, menus } as unknown as Parameters<typeof toNavigation>[0]);
  }
  return d;
}

for (const b of all) {
  const got = JSON.stringify(comparable(project(b)));
  const want = JSON.stringify(comparable(b.source));
  if (got !== want) {
    const a = got.split(""),
      w = want.split("");
    const i = a.findIndex((c, k) => c !== w[k]);
    errors.push(
      `${b.doc._id}: round-trip differs at …${got.slice(Math.max(0, i - 60), i + 60)}… vs …${want.slice(Math.max(0, i - 60), i + 60)}…`,
    );
  }
}

for (const [file, setIds] of Object.entries(CHANGE_SETS))
  for (const id of setIds) {
    if (!english.some((b) => b.doc._id === id)) errors.push(`${file}: no English document ${id}`);
    if (!arabic.some((b) => b.doc._id === arabicIdOf(id)))
      errors.push(`${file}: no Arabic twin ${arabicIdOf(id)}`);
  }

for (const w of warnings) console.warn(`  warning: ${w}`);

// Temporary, dated allowances for the Arabic gaps of the 16 Nov merge (packages/academorix/cli/src/config/check/temporary-debts.json,
// owner: the language pass, restore by 15 Dec 2026): a ceiling on the missing Arabic strings and on the
// dictionary conflicts, so a new gap still fails. Past the date, or without a valid entry, nothing is allowed.
const arabicGaps = errors.filter((e) => e.includes(": no Arabic for "));
const dictionaryConflicts = errors.filter((e) =>
  e.startsWith("content/{ar,ru}: conflicting translations"),
);
const allowedGaps = activeDebt("studio.arabic-coverage")?.allow.missing ?? 0;
const allowedConflicts = activeDebt("studio.dictionary-conflict")?.allow.conflicts ?? 0;
const tolerated = new Set<string>([
  ...(arabicGaps.length <= allowedGaps ? arabicGaps : []),
  ...(dictionaryConflicts.length <= allowedConflicts ? dictionaryConflicts : []),
]);
if (tolerated.size)
  console.warn(`  temporary: ${tolerated.size} known Arabic gap(s) allowed until 15 Dec 2026`);
const failures = errors.filter((e) => !tolerated.has(e));
if (failures.length) {
  console.error(`Seed failed — ${failures.length} problem(s):`);
  for (const e of failures) console.error(`  - ${e}`);
  process.exit(1);
}

const ndjson = (docs: Json[]) => `${docs.map((d) => JSON.stringify(d)).join("\n")}\n`;

/**
 * The documents of one change set: English, the twin in every language (in the order of the
 * full-locale files: Arabic, Russian, then the twelve), and the complete translation metadata.
 */
function changeSet(setIds: readonly string[]): Json[] {
  const twinsOf = (lang: string) =>
    (twins.get(lang) ?? [])
      .filter((b) => setIds.some((id) => b.doc._id === twinIdOf(id, lang)))
      .map((b) => b.doc);
  return [
    ...english.filter((b) => setIds.includes(b.doc._id)).map((b) => b.doc),
    ...SPECS.flatMap((s) => twinsOf(s.id)),
    ...combinedMetadata.filter((m) =>
      setIds.some((id) => idOf(m) === `translation-metadata-${id}`),
    ),
  ];
}

// Every change set carries each document's twin in every language and the complete metadata (the
// same document as the combined metadata file), so importing it never leaves a language behind.
const csErrors: string[] = [];
for (const [file, setIds] of Object.entries(CHANGE_SETS)) {
  const docs = changeSet(setIds) as { _id: string; _type: string }[];
  const have = new Set(docs.map((d) => d._id));
  for (const id of setIds)
    for (const s of SPECS)
      if (!have.has(twinIdOf(id, s.id)))
        csErrors.push(`${file}: no ${s.id} twin ${twinIdOf(id, s.id)}`);
  for (const m of combinedMetadata) {
    const id = idOf(m).replace(/^translation-metadata-/, "");
    if (!setIds.includes(id)) continue;
    const got = docs.find((d) => d._id === idOf(m));
    if (JSON.stringify(got) !== JSON.stringify(m))
      csErrors.push(`${file}: ${idOf(m)} differs from landing-translation-metadata.ndjson`);
  }
  if (docs.some((d) => d._type === "translation.metadata" && !combinedMetadata.includes(d as Json)))
    csErrors.push(`${file}: a metadata document that is not the combined one`);
  // A versioned legal document (v1.0) in a language it is not final in: the full English text,
  // with the notice and noindex, never a mix of an older translation and the new English.
  for (const en of english) {
    const final = (en.source as { translationFinal?: readonly string[] }).translationFinal;
    if (en.doc._type !== "legal" || !final || !setIds.includes(en.doc._id)) continue;
    for (const s of SPECS) {
      if (final.includes(s.id)) continue;
      const twin = docs.find((d) => d._id === twinIdOf(en.doc._id, s.id)) as Doc | undefined;
      // `_key`s hash the document id, so they differ by language: compared without them.
      const bodyOf = (d: Doc | undefined) =>
        JSON.stringify({ title: d?.title, sections: d?.sections, summary: d?.summary }, (k, v) =>
          k === "_key" ? undefined : v,
        );
      if (bodyOf(twin) !== bodyOf(en.doc))
        csErrors.push(`${file}: ${twinIdOf(en.doc._id, s.id)} is not the full English v1.0 text`);
      if (
        twin?.translationPending !== true ||
        (twin?.seo as { noIndex?: boolean })?.noIndex !== true
      )
        csErrors.push(`${file}: ${twinIdOf(en.doc._id, s.id)} lacks the notice or noindex`);
    }
  }
}
// The company is "Figentra Technologies FZ-LLC", its registered name (ACA-2547, `COMPANY_FACTS`):
// no document of any file names it another way (the unregistered "... LLC" form included) or prints the former licence (its authority, numbers or address).
// The legal text we serve (v1.0.2) is the one exception until a later version (ACA-2138). Same
// rule as the web app's `company-name.test.mjs` (`company-name-rule.mjs`).
const LEGAL_TEXT = legalTextStrings();
for (const b of [
  ...all.map((x) => x.doc),
  ...Object.values(CHANGE_SETS).flatMap((setIds) => changeSet(setIds)),
])
  for (const s of documentViolations(b, LEGAL_TEXT))
    csErrors.push(`${idOf(b)}: names the company other than "${COMPANY_NAME}": ${s.slice(0, 80)}`);
if (csErrors.length) {
  console.error(`Seed failed — ${csErrors.length} problem(s):`);
  for (const e of csErrors) console.error(`  - ${e}`);
  process.exit(1);
}
const count = (type: string) => arabic.filter((b) => b.doc._type === type).length;
const summary = `${arabic.length} Arabic documents (${["page", "sport", "solution", "resource", "legal", "navigation", "siteSettings"].map((t) => `${count(t)} ${t}`).join(", ")}) + ${metadata.length} translation.metadata`;
const OTHER = SPECS.filter((s) => s.id !== "ar");
const fileOf = (id: string) => resolve(SEED_DIR, `landing-${id}-full.ndjson`);
const pct = (id: string) => {
  const c = coverage.get(id) ?? { missing: 0, total: 0 };
  return c.total
    ? `${Math.round((100 * (c.total - c.missing)) / c.total)}% of ${c.total} prose strings translated`
    : "no prose";
};
const total = [...twins.values()].reduce((sum, t) => sum + t.length, 0);
const kb = (file: string) => `${(statSync(file).size / 1024 / 1024).toFixed(2)} MB`;

if (CHECK_ONLY) {
  console.log(
    `Seed check passed: ${english.length} English documents, ${summary}, ${library.length} library documents, ${drafts.length} case-study drafts.`,
  );
  console.log(
    `  ${OTHER.length} further languages (${total - arabic.length} documents, ${combinedMetadata.length} combined translation.metadata):`,
  );
  console.log(`  ar: ${pct("ar")}`);
  for (const s of OTHER)
    console.log(`  ${s.id}: ${twins.get(s.id)!.length} documents, ${pct(s.id)}`);
} else {
  mkdirSync(SEED_DIR, { recursive: true });
  writeFileSync(OUT, ndjson(english.map((b) => b.doc)));
  writeFileSync(
    OUT_EN_REPLACE,
    ndjson(english.filter((b) => REPLACE_EN.has(b.doc._id)).map((b) => b.doc)),
  );
  writeFileSync(
    OUT_AR,
    ndjson([
      ...arabic.map((b) => b.doc),
      ...metadata.filter((m) => !libraryMetadataIds.has((m as { _id: string })._id)),
    ]),
  );
  for (const s of OTHER) writeFileSync(fileOf(s.id), ndjson(twins.get(s.id)!.map((b) => b.doc)));
  writeFileSync(OUT_METADATA, ndjson(combinedMetadata));
  writeFileSync(
    OUT_LIBRARY,
    ndjson([
      ...library.map((b) => b.doc),
      ...metadata.filter((m) => libraryMetadataIds.has((m as { _id: string })._id)),
    ]),
  );
  writeFileSync(OUT_DRAFTS, ndjson(drafts.map((b) => b.doc)));
  for (const [file, setIds] of Object.entries(CHANGE_SETS)) {
    const docs = changeSet(setIds);
    writeFileSync(resolve(SEED_DIR, file), ndjson(docs));
    console.log(
      `Wrote change set ${file}: ${docs.length} documents (${setIds.join(", ")} + ${SPECS.length} languages + metadata)`,
    );
  }
  rmSync(OLD_AR, { force: true });
  console.log(`Wrote ${english.length} documents to ${OUT} (${kb(OUT)})`);
  console.log(`Wrote ${REPLACE_EN.size} changed documents to ${OUT_EN_REPLACE}`);
  console.log(`Wrote ${summary} to ${OUT_AR} (${kb(OUT_AR)}); ${pct("ar")}`);
  for (const s of OTHER) {
    const file = fileOf(s.id);
    console.log(
      `Wrote ${twins.get(s.id)!.length} ${s.id} documents to ${file} (${kb(file)}); ${pct(s.id)}`,
    );
  }
  console.log(
    `Wrote ${combinedMetadata.length} translation.metadata (EN + ${SPECS.length} languages each) to ${OUT_METADATA}: import it last, with --replace`,
  );
  console.log(
    `Wrote ${library.length} library documents (EN + AR) + ${libraryMetadataIds.size} translation.metadata to ${OUT_LIBRARY}`,
  );
  console.log(`Wrote ${drafts.length} unpublished case-study drafts to ${OUT_DRAFTS}`);
  console.log(
    `After importing, delete the stale documents: npx sanity documents delete ${STALE_IDS.join(" ")}`,
  );
  console.log("Import (after `npx sanity login` and a backup export), English first — see README.");
}

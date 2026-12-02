/**
 * The footer's legal lines come from the company facts, never from the CMS (ACA-2547, ACA-2113).
 *
 * The Sanity `siteSettings` documents still hold the former footer (the former licence's issuing
 * authority, licence number and registered address; a stale document may also carry another form of
 * the name, such as the unregistered one), and the owner cannot publish the
 * corrected document (the Studio schema is newer than the dataset). So the settings loader always
 * puts the snapshot's `footer.copyright` and `footer.legalNotice`, built from `COMPANY_FACTS` and
 * drafted into the page's language, over the dataset's (`withLegalFooter`,
 * `src/functions/marketing/legal-footer.function.ts`).
 *
 * Held here through the REAL loader (`getSiteSettings` and `getSiteFacts`), with Sanity's fetch
 * replaced by a stub that plants a stale `siteSettings` document (English and Arabic wording), for
 * every one of the 15 languages and every way the loader can answer:
 *
 *   1. Sanity on, a document in every language, and Sanity on with only the English document (the
 *      other languages draft it): the served footer, /about/facts and /llms.txt hold none of the
 *      former details, the two lines are the snapshot's, and the dataset's other footer fields stand;
 *   2. Sanity unreachable during `next build` (`orSnapshot`) and Sanity disabled: the snapshot's;
 *   3. must fail: the same loader with `withLegalFooter` bypassed serves the planted footer, and the
 *      same check refuses it in every language.
 *
 * The former details are assembled from parts and the unregistered name comes from the rule
 * (`UNREGISTERED_NAME`), so this file names none of them (no allowlist entry).
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

import { COMPANY_NAME, FORBIDDEN, UNREGISTERED_NAME } from "../company-name-rule.mjs";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
// The dictionaries are read from `public/i18n/` relative to the working directory, as under `next start`.
process.chdir(WEB);
// Sanity ON (the dataset path), outside `next build`, in no deploy environment.
for (const key of ["SANITY_DISABLED", "NEXT_PHASE", "ACADEMORIX_APP_ENV", "DEPLOY_TARGET"])
  delete process.env[key];

/* ------------------------------------------------------------------------- module stubs */

const moduleOf = (src) => `data:text/javascript,${encodeURIComponent(src)}`;
/** `@/src/functions/sanity/fetch.function` → every read goes to `globalThis.__footerGuardSanity`. */
const FETCH_STUB = moduleOf("export const sanityFetch = (o) => globalThis.__footerGuardSanity(o);");
/** `@/src/functions/sanity/env.function` → `sanityDisabled` as a live binding the test switches. */
const ENV_STUB = moduleOf(
  "export let sanityDisabled = false; globalThis.__footerGuardDisabled = (on) => { sanityDisabled = on; };",
);
/** The must-fail fixture's `@/src/functions/marketing/legal-footer.function`: the dataset's lines pass through. */
const BYPASS_STUB = moduleOf(
  'export const LEGAL_FOOTER_FIELDS = ["copyright", "legalNotice"]; export const withLegalFooter = (settings) => settings;',
);
/** The query that marks the loader copy importing `BYPASS_STUB` (and only that copy). */
const BYPASS = "footer-guard-bypass";

registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === "@/src/functions/sanity/fetch.function")
      return { url: FETCH_STUB, shortCircuit: true };
    if (specifier === "@/src/functions/sanity/env.function")
      return { url: ENV_STUB, shortCircuit: true };
    if (
      specifier === "@/src/functions/marketing/legal-footer.function" &&
      ctx.parentURL?.endsWith(`?${BYPASS}`)
    )
      return { url: BYPASS_STUB, shortCircuit: true };
    if (specifier.startsWith("@/")) {
      const p = resolve(WEB, specifier.slice(2));
      for (const c of [p, `${p}.ts`, `${p}.tsx`, `${p}/index.ts`])
        if (existsSync(c) && statSync(c).isFile()) return next(pathToFileURL(c).href, ctx);
    }
    // `next/headers` and friends: the package's own CommonJS entry files.
    if (/^next\/[a-z-]+$/.test(specifier)) return next(`${specifier}.js`, ctx);
    return next(specifier, ctx);
  },
});
// The website endpoints (catalogue, status) answer nothing: their overlays leave a document as it is.
globalThis.fetch = async () => {
  throw new TypeError("fetch failed: no network in this test");
};

const C = "../../src/constants/marketing/content";
const { getSiteSettings } = await import(`${C}/index.ts`);
const { getSiteSettings: getSiteSettingsBypassed } = await import(`${C}/index.ts?${BYPASS}`);
const { LOCAL_DOCS, LOCAL_SITE_SETTINGS } = await import(`${C}/local.constant.ts`);
const { getSiteFacts } = await import("../../src/functions/marketing/facts.function.ts");
const { llmsTxt } = await import("../../src/functions/marketing/llms.function.ts");
const { FACTS_LABELS } = await import("../../src/functions/marketing/facts-labels.function.ts");
const { LOCALES } = await import("../../src/functions/i18n/locale.function.ts");
const { resetSnapshotState } = await import("../../src/functions/sanity/snapshot.function.ts");
const { COMPANY_FACTS } = await import("@academorix/domain/company-facts");

/* ------------------------------------------------------------- the stale siteSettings stub */

const join = (...parts) => parts.join("");
/** Another form of the name: the unregistered one (LLC conversion pending, ACA-2113). */
const FORMER = UNREGISTERED_NAME;
/** What the served footer may never hold, in any language (ACA-2547). */
const NEEDLES = [
  FORMER,
  join("RA", "KEZ"),
  join("4703", "4892"),
  join("VUNE", "3340"),
  join("Al ", "Hulaila"),
  join("Compass ", "Building"),
];

/**
 * The footer a stale English dataset document holds: another form of the name in the copyright, and
 * the registered name with the former licence, its authority and address in the notice.
 */
const STALE_EN = {
  copyright: `© {year} ${FORMER}. All rights reserved.`,
  legalNotice: join(
    `Academorix is a brand of ${COMPANY_NAME}, a `,
    "free",
    " zone company licensed by the ",
    "Ras Al ",
    "Khaimah Economic Zone Authority (",
    NEEDLES[1],
    `), Services Licence No. ${NEEDLES[2]}. Registered address: ${NEEDLES[3]}, `,
    `${NEEDLES[5]} – ${NEEDLES[4]}, `,
    "Ras Al ",
    "Khaimah, United Arab Emirates.",
  ),
};
/** ... and the Arabic one. */
const STALE_AR = {
  copyright: join("© {year} فيجينترا تكنولوجيز ", "ش.م", ".ح", "-ذ.م.م. جميع الحقوق محفوظة."),
  legalNotice: join(
    `Academorix علامة تجارية لشركة ${COMPANY_NAME} (رخصة `,
    "را",
    "كز",
    ` رقم ${NEEDLES[2]})، `,
    "رأس ",
    "الخيمة، الإمارات.",
  ),
};
const DATASET_TAGLINE = "The dataset's own tagline";

/** The planted dataset document in `language`: the snapshot's settings with the stale footer. */
function planted(language) {
  const doc = structuredClone(LOCAL_SITE_SETTINGS);
  const stale = language === "ar" ? STALE_AR : STALE_EN;
  return { ...doc, language, footer: { ...doc.footer, ...stale, tagline: DATASET_TAGLINE } };
}

/**
 * How the stub answers: "every" (a settings document in every language), "english" (only the
 * English one) or "down" (Sanity unreachable).
 */
let mode = "every";
/** Every siteSettings read the loader sent to Sanity: its language. */
const settingsReads = [];
globalThis.__footerGuardSanity = async ({ params = {}, tags = [] }) => {
  if (mode === "down") throw new TypeError("fetch failed: Sanity is unreachable in this test");
  if (tags.includes("sanity:siteSettings")) {
    settingsReads.push(params.language);
    return mode === "english" && params.language !== "en" ? null : planted(params.language);
  }
  const docs = LOCAL_DOCS[params.type] ?? [];
  if (params.slug !== undefined) {
    const doc = docs.find((d) => d.slug === params.slug) ?? null;
    return { doc, count: docs.length, langCount: docs.length };
  }
  return { docs, count: docs.length };
};

/* ------------------------------------------------------------------------- the one check */

/** Fails when `text` holds any former detail; `where` names the language and the surface. */
function assertNoFormerDetail(text, where) {
  for (const needle of NEEDLES)
    assert.equal(text.includes(needle), false, `${where}: holds "${needle}"`);
  assert.doesNotMatch(text, FORBIDDEN, `${where}: a former company detail`);
}

/** The served settings' footer, checked against the snapshot's lines in that language. */
function assertServedFooter(served, snapshot, where) {
  assertNoFormerDetail(JSON.stringify(served), `${where} siteSettings`);
  for (const field of ["copyright", "legalNotice"]) {
    assert.equal(served.footer[field], snapshot.footer[field], `${where} footer.${field}`);
    assert.ok(served.footer[field].includes(COMPANY_FACTS.legalName), `${where} footer.${field}`);
  }
}

/** Each language's settings as the loader serves them, in each way it can answer. */
async function serveAll(get) {
  const out = {};
  for (const locale of LOCALES) out[locale] = await get(locale);
  return out;
}

globalThis.__footerGuardDisabled(true);
const DISABLED = await serveAll(getSiteSettings);
const disabledReads = settingsReads.length;
globalThis.__footerGuardDisabled(false);

mode = "every";
const EVERY = await serveAll(getSiteSettings);
const FACTS = await serveAll(getSiteFacts);
const EVERY_BYPASSED = await serveAll(getSiteSettingsBypassed);
mode = "english";
const ENGLISH_ONLY = await serveAll(getSiteSettings);

mode = "down";
process.env.NEXT_PHASE = "phase-production-build";
resetSnapshotState();
const DOWN = await serveAll(getSiteSettings);
resetSnapshotState();
delete process.env.NEXT_PHASE;
mode = "every";

/* ------------------------------------------------------------------------------- the tests */

test("the stub plants the former footer, so a leak would show", () => {
  for (const stale of [STALE_EN, STALE_AR])
    for (const line of Object.values(stale)) assert.match(line, FORBIDDEN, line);
  for (const needle of NEEDLES.slice(1)) assert.ok(STALE_EN.legalNotice.includes(needle), needle);
  assert.ok(STALE_EN.copyright.includes(NEEDLES[0]));
  assert.throws(() => assertNoFormerDetail(STALE_AR.legalNotice, "planted ar"));
});

test("the snapshot's lines are built from COMPANY_FACTS, with no licence, authority or address", () => {
  assert.equal(LOCALES.length, 15, LOCALES.join(", "));
  assert.equal(COMPANY_FACTS.legalName, COMPANY_NAME);
  const en = DISABLED.en.footer;
  assert.equal(en.copyright, `© {year} ${COMPANY_FACTS.legalName}. All rights reserved.`);
  assert.doesNotMatch(en.legalNotice, /licen[cs]e|authority|registered|address|building/i);
  for (const locale of LOCALES) assertServedFooter(DISABLED[locale], DISABLED[locale], locale);
  // Sanity disabled: no read reached it.
  assert.equal(disabledReads, 0);
});

test("15 languages, a settings document in each: the served footer is the code's", () => {
  for (const locale of LOCALES) {
    assertServedFooter(EVERY[locale], DISABLED[locale], `${locale} (every)`);
    // The dataset path was taken: the dataset's other footer fields stand.
    assert.equal(EVERY[locale].footer.tagline, DATASET_TAGLINE, locale);
    assert.equal(EVERY[locale].footer.motto, DISABLED.en.footer.motto, locale);
  }
  assert.ok(
    LOCALES.every((l) => settingsReads.includes(l)),
    settingsReads.join(", "),
  );
});

test("15 languages, only the English document: the drafted footer is the code's", () => {
  for (const locale of LOCALES) {
    assertServedFooter(ENGLISH_ONLY[locale], DISABLED[locale], `${locale} (english only)`);
    assert.equal(ENGLISH_ONLY[locale].footer.tagline, DATASET_TAGLINE, locale);
  }
});

test("Sanity unreachable during the build: the snapshot's footer", () => {
  for (const locale of LOCALES) {
    assertServedFooter(DOWN[locale], DISABLED[locale], `${locale} (down)`);
    assert.deepEqual(DOWN[locale].footer, DISABLED[locale].footer, locale);
  }
});

test("/about/facts and /llms.txt read the code's legal notice in every language", () => {
  for (const locale of LOCALES) {
    const facts = FACTS[locale];
    assert.equal(facts.company, DISABLED[locale].footer.legalNotice.trim(), locale);
    assertNoFormerDetail(JSON.stringify(facts), `${locale} facts`);
    const labels = FACTS_LABELS[locale] ?? FACTS_LABELS.en;
    const txt = llmsTxt(facts, labels);
    assert.ok(txt.includes(facts.company), `${locale} llms.txt names the company`);
    assertNoFormerDetail(txt, `${locale} llms.txt`);
  }
});

test("must fail: with withLegalFooter bypassed, the same check refuses the served footer", () => {
  for (const locale of LOCALES) {
    const served = EVERY_BYPASSED[locale];
    assert.equal(served.footer.tagline, DATASET_TAGLINE, locale);
    assert.throws(
      () => assertServedFooter(served, DISABLED[locale], locale),
      assert.AssertionError,
      `${locale}: the bypassed loader passed the guard`,
    );
    assert.match(`${served.footer.copyright} ${served.footer.legalNotice}`, FORBIDDEN, locale);
  }
});

test("the settings loader has one way out of the dataset path, through withLegalFooter", () => {
  const index = readFileSync(
    resolve(WEB, "src", "constants", "marketing", "content", "index.ts"),
    "utf8",
  );
  const start = index.indexOf("async function readSiteSettings(");
  assert.ok(start > 0, "readSiteSettings was not found");
  const body = index.slice(start, index.indexOf("\n}\n", start));
  assert.deepEqual(body.match(/\breturn\b[^;]*;/gs), [
    "return localizeHrefs(withLegalFooter(settings, await draft(LOCAL_SITE_SETTINGS, locale)), locale);",
  ]);
  assert.match(
    index,
    /import \{ withLegalFooter \} from "@\/src\/functions\/marketing\/legal-footer\.function";/,
  );
  const site = readFileSync(
    resolve(WEB, "src", "constants", "marketing", "content", "docs", "site.constant.ts"),
    "utf8",
  );
  assert.match(
    site,
    /copyright: `© \{year\} \$\{LEGAL_ENTITY\.legalName\}\. All rights reserved\.`/,
  );
  assert.equal(site.includes("Figentra"), false, "docs/site.ts types no company name");
});

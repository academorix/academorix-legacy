/**
 * Guardrail (ACA-2113; flipped by the owner's ruling of 28 Nov 2026, ACA-2547, logged on FIG-88):
 * the company is "Figentra Technologies FZ-LLC", the registered name (`@academorix/domain`
 * `COMPANY_FACTS`, built from `LEGAL_FORM`). No file we ship, and no document of the Sanity change
 * set, names it another way (the unregistered "… LLC" while the conversion is pending, "… FZE",
 * "… L.L.C.") or prints the former licence details (its authority, numbers, registered address,
 * "free zone company licensed by …" or emirate). The unregistered name may stand as history only
 * in the exact paths of `EXEMPT` (CTO ruling of 28 Nov 2026 on FIG-88, option a) and the history
 * folders docs/history/reviews and docs/history (`HISTORY_SCOPE`); a name split over two lines counts. The
 * rule, its scope and its allowlist live in `company-name-rule.mjs` (the Studio seed's `--check`
 * uses the same):
 *
 *   1. every tracked text file (shell, Python and Go scripts included, ACA-2174) of every app,
 *      every package, the services, docs, .github, LICENSE, README.md and AGENTS.md;
 *   2. `apps/academorix/cms/seed/change-legal-v1.ndjson` when the seed has written it (it is not committed).
 *
 * The legal text we serve (v1.0.1, ACA-2547) follows the rule too: it holds no company form. The
 * frozen v1.0 is in `EXEMPT` (the unregistered name as production published it). Their governing
 * law (the Emirate of Ras Al Khaimah, counsel's choice for a later version, ACA-2138) is the one
 * thing that may still match, by path and by exact string only, and never next to a company form:
 * see `EMIRATE_ONLY`, `LEGAL_TEXT_PATHS` and `isLegalTextDocument`. The scan skips a whole file
 * only for the dated evidence inside `EXEMPT` and the rule's own two files (`ALLOWLIST`); a file
 * that names a place or a third party's free zone is read with the name and licence bans in force
 * (`PLACE_ONLY`).
 *
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ALLOWLIST,
  CODE_ONLY_FIELDS,
  COMPANY_FORMS,
  COMPANY_NAME,
  EMIRATE,
  EMIRATE_ONLY,
  EXEMPT,
  FORBIDDEN,
  HISTORY,
  HISTORY_SCOPE,
  LEGAL_FORM,
  LEGAL_TEXT_PATHS,
  LICENCE_DETAILS,
  NEGATIVE_TEST_LINES,
  PLACE_ONLY,
  SCOPE,
  SWITCH_POINT,
  TEXT,
  TYPED_NAME_SOURCES,
  UNREGISTERED_NAME,
  documentViolations,
  holdsLegalText,
  isAllowlisted,
  isEmirateOnly,
  isHistory,
  isLegalTextDocument,
  isLegalTranslation,
  isNegativeTestLine,
  isPlaceOnly,
  legalTextStrings,
  violations,
} from "../company-name-rule.mjs";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const CHANGE_SET = resolve(ROOT, "apps/academorix/cms/seed/change-legal-v1.ndjson");
const I18N = resolve(ROOT, "apps/academorix/landing/public/i18n");
const SKIP = new Set([
  "node_modules",
  ".next",
  ".open-next",
  ".turbo",
  ".wrangler",
  "out",
  "dist",
  "seed",
  "target",
]);
const LEGAL = legalTextStrings();
/** A sentence of legal text v1.0 that still names the former emirate: the governing law. */
const V1_SENTENCE = [...LEGAL].find((s) => /Ras Al Khaimah/.test(s) && !s.includes('"'));
/** A sentence of legal text v1.0 that names the company and not the former emirate. */
const V1_PLAIN = [...LEGAL].find(
  (s) => s.includes(COMPANY_NAME) && !FORBIDDEN.test(s) && !s.includes('"'),
);
/** The /legal hub's cards for the three v1.0 documents (`legalCardSummary`, `docs/legal.ts`). */
const CARD_SUMMARIES = [
  "The agreement between Academorix and the academies that use it.",
  "How personal data — including children's data — is collected, used and protected.",
  "The data processing terms between Academorix (processor) and your academy (controller).",
];

/** The tracked files in scope (git), or a walk of the same folders when git is not there. */
function scopeFiles() {
  try {
    return execFileSync("git", ["ls-files", "-z", "--", ...SCOPE], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
  } catch {
    const walk = (p) =>
      !existsSync(p)
        ? []
        : statSync(p).isDirectory()
          ? readdirSync(p).flatMap((f) => (SKIP.has(f) ? [] : walk(join(p, f))))
          : [relative(ROOT, p)];
    return SCOPE.flatMap((s) => walk(resolve(ROOT, s)));
  }
}

test("the pattern tells the company's name from the former forms and licence details", () => {
  for (const bad of [
    // The unregistered name (owner, 28 Nov 2026, ACA-2547): no such company until the new licence.
    "Figentra Technologies LLC",
    "© 2026 Figentra Technologies LLC. All rights reserved.",
    "Academorix is a brand of Figentra Technologies LLC, United Arab Emirates.",
    "FIGENTRA TECHNOLOGIES LLC",
    "figentra technologies llc",
    "Figentra Technologies L.L.C.",
    "Figentra Technologies FZE",
    "Figentra Technologies",
    "Figentra Technologies FZ LLC",
    "Figentra Technologies FZ-LLC-FZ",
    "Figentra Technologies LLC-FZ",
    "Figentra Technologies LLC (FZ)",
    "a free zone company registered with RAKEZ",
    "a free zone company licensed by the authority",
    `${COMPANY_NAME}, a free zone company licensed by RAKEZ`,
    `${COMPANY_NAME}, licence 47034892`,
    `${COMPANY_NAME}, VUNE3340`,
    `${COMPANY_NAME}, Compass Building`,
    `${COMPANY_NAME}, Al Hulaila`,
    "registered with rakez",
    "registered in the RAK free zone",
    "licensed in a free zone",
    "a Free-Zone company",
    "licence 47034892",
    "registration 0000004092655",
    "VUNE3340, Compass Building, Al Hulaila",
    "Renamed Holdings FZ-LLC", // FZ-LLC only as the form of the registered name
    "an FZ-LLC",
    "Example L.L.C",
    // Ras Al Khaimah as the site's languages write it.
    "Ras Al Khaimah, United Arab Emirates",
    "RAS AL KHAIMAH",
    "Ras al-Khaimah",
    "l'émirat de Ras el Khaïmah",
    "Ras al-Chaima",
    "Рас-эль-Хайма",
    "رأس الخيمة",
    "المنطقة الاقتصادية لرأس الخيمة (راكز)",
    "فيجينترا تكنولوجيز ش.م.ح-ذ.م.م",
    "امارت رأس‌الخیمه",
    "امارتِ راس الخیمہ",
    "রাস আল খাইমাহ",
    "रास अल खैमा",
    "റാസ് അൽ ഖൈമയിൽ",
    "റാസൽഖൈമ എമിറേറ്റിൽ",
    "哈伊马角酋长国",
  ])
    assert.match(bad, FORBIDDEN, bad);
  for (const good of [
    COMPANY_NAME,
    "Figentra Technologies FZ-LLC",
    "FIGENTRA TECHNOLOGIES FZ-LLC",
    `© 2026 ${COMPANY_NAME}. All rights reserved.`,
    "© {year} Figentra Technologies FZ-LLC. All rights reserved.",
    "Academorix is a brand of Figentra Technologies FZ-LLC, United Arab Emirates.",
    `Academorix علامة تجارية لشركة ${COMPANY_NAME}، الإمارات العربية المتحدة.`,
    `Academorix is a brand of ${COMPANY_NAME}, United Arab Emirates.`,
    `${COMPANY_NAME}-এর`,
    `${COMPANY_NAME}'nin`,
    "FZE1Ab+c", // base64 text inside a word
    "للصالات ومراكز الأنشطة", // مراكز: "centres", not راكز
    "Dubai, United Arab Emirates",
    "a zone free of clutter",
  ])
    assert.doesNotMatch(good, FORBIDDEN, good);
});

test("any run of whitespace between the words of the name counts as one space", () => {
  // Double spaces, NBSP (U+00A0), narrow NBSP (U+202F) and tabs hide no other form.
  for (const bad of [
    "Figentra  Technologies LLC",
    "Figentra Technologies LLC",
    "Figentra Technologies LLC",
    "Figentra Technologies LLC",
    "Figentra Technologies LLC",
    "Figentra\tTechnologies LLC",
    "Figentra Technologies\t\tLLC",
    "© 2026 Figentra Technologies LLC. All rights reserved.",
    "Figentra  Technologies",
    "Figentra Technologies FZE",
    "Figentra Technologies FZ LLC",
    "Figentra Technologies LLC FZ",
    "Figentra Technologies LLC (FZ)",
    "Renamed Holdings FZ-LLC",
  ]) {
    assert.match(bad, COMPANY_FORMS, JSON.stringify(bad));
    assert.match(bad, FORBIDDEN, JSON.stringify(bad));
  }
  // The registered name stays the registered name, however its spaces are written.
  for (const good of [
    "Figentra  Technologies  FZ-LLC",
    "Figentra Technologies FZ-LLC",
    "Figentra Technologies FZ-LLC",
    "Figentra Technologies FZ-LLC",
    "Figentra Technologies FZ-LLC",
    "Figentra\tTechnologies\tFZ-LLC",
    "© 2026 Figentra Technologies FZ-LLC. All rights reserved.",
    "Academorix is a brand of Figentra Technologies FZ-LLC, United Arab Emirates.",
  ])
    assert.doesNotMatch(good, FORBIDDEN, JSON.stringify(good));
});

test("a dictionary entry of legal text v1.0 is exempt only in a dictionary file, by exact key", () => {
  assert.ok(V1_SENTENCE, "legal text v1.0 still names the former emirate (the governing law)");
  const translated = `translated ${COMPANY_NAME}, the laws of Ras Al Khaimah`;
  const entry = `  ${JSON.stringify(V1_SENTENCE)}:\n    ${JSON.stringify(translated)},`;
  const inline = `    ${JSON.stringify(V1_SENTENCE)}: ${JSON.stringify(translated)},`;
  for (const path of [
    "apps/academorix/landing/public/i18n/de.json",
    "apps/academorix/landing/src/constants/marketing/content/ru/legal.constant.ts",
  ]) {
    assert.equal(holdsLegalText(path), true, path);
    assert.deepEqual(violations(entry, LEGAL, path), [], path);
    assert.deepEqual(violations(inline, LEGAL, path), [], path);
  }
  // A key that is only part of a v1.0 sentence is not exempt, even in a dictionary.
  const part = V1_SENTENCE.slice(
    0,
    V1_SENTENCE.indexOf("Ras Al Khaimah") + "Ras Al Khaimah".length,
  );
  assert.deepEqual(
    violations(
      `    ${JSON.stringify(part)}: "x",`,
      LEGAL,
      "apps/academorix/landing/public/i18n/de.json",
    ),
    [1],
  );
  // The exemption is the emirate only: a company form in the translation of a v1.0 sentence fails.
  for (const bad of [
    UNREGISTERED_NAME,
    "Figentra Technologies FZE",
    "RAKEZ licence 47034892",
    "a free zone company",
  ])
    assert.deepEqual(
      violations(
        `    ${JSON.stringify(V1_SENTENCE)}: ${JSON.stringify(`${bad} ${COMPANY_NAME}`)},`,
        LEGAL,
        "apps/academorix/landing/public/i18n/de.json",
      ),
      [1],
      bad,
    );
  assert.deepEqual(
    violations(
      `  "Academorix is a brand of ${UNREGISTERED_NAME}.": "x",`,
      LEGAL,
      "apps/academorix/landing/public/i18n/de.json",
    ),
    [1],
  );
});

test("a v1.0 sentence outside the legal text paths fails", () => {
  // How finding 1 got through: a hub card (or any page) reusing a v1.0 summary.
  for (const path of [
    "apps/academorix/landing/src/constants/marketing/content/docs/pages.constant.ts",
    "apps/academorix/landing/src/constants/marketing/content/docs/land/library.constant.ts",
    "apps/academorix/landing/src/functions/marketing/facts.function.ts",
    "apps/academorix/console/src/pages/legal.tsx",
    undefined,
  ]) {
    assert.equal(holdsLegalText(path), false, String(path));
    assert.deepEqual(violations(`  body: ${JSON.stringify(V1_SENTENCE)},`, LEGAL, path), [1]);
    assert.deepEqual(violations(`  ${JSON.stringify(V1_SENTENCE)}: "x",`, LEGAL, path), [1]);
  }
});

test("planted regression: a 'Registered in' row naming the former emirate in about.ts fails", () => {
  const path = "apps/academorix/landing/src/constants/marketing/content/docs/about.constant.ts";
  const about = readFileSync(resolve(ROOT, path), "utf8");
  assert.deepEqual(violations(about, LEGAL, path), [], "about.ts as committed");
  const planted = about.replace(
    "...REGISTERED_IN]",
    '{ label: "Registered in", value: "Ras Al Khaimah, United Arab Emirates" }]',
  );
  assert.notEqual(planted, about, "about.ts still lists REGISTERED_IN");
  assert.equal(violations(planted, LEGAL, path).length, 1);
});

test("in Sanity, only the terms, privacy and DPA documents may hold legal text v1.0, exactly", () => {
  const settings = (legalEntity) => ({
    _type: "siteSettings",
    _id: "siteSettings-en",
    legalEntity,
  });
  for (const legalEntity of [
    { legalName: UNREGISTERED_NAME, addressCountry: "AE" },
    { legalName: "Figentra Technologies FZE", addressCountry: "AE" },
    { legalName: COMPANY_NAME, authority: "RAKEZ", addressCountry: "AE" },
    { legalName: COMPANY_NAME, streetAddress: "VUNE3340, Compass Building", addressCountry: "AE" },
    { legalName: COMPANY_NAME, addressLocality: "Ras Al Khaimah", addressCountry: "AE" },
  ])
    assert.equal(
      documentViolations(settings(legalEntity), LEGAL).length,
      1,
      JSON.stringify(legalEntity),
    );
  // Even when the string is a part of legal text v1.0 (no substring exemption).
  assert.ok(V1_SENTENCE.includes("Ras Al Khaimah"));
  assert.equal(documentViolations(settings({ legalName: V1_SENTENCE }), LEGAL).length, 1);
  // A page (the /legal hub) never holds a v1.0 sentence, whole or in part.
  const hub = {
    _type: "page",
    _id: "page-legal-de",
    sections: [{ _type: "linkGrid", items: [{ body: V1_SENTENCE }] }],
  };
  assert.equal(isLegalTextDocument(hub), false);
  assert.deepEqual(documentViolations(hub, LEGAL), [V1_SENTENCE]);
  // The v1.0 documents themselves, in any language: exact strings of the text only.
  for (const _id of ["legal-terms", "legal-privacy-de", "drafts.legal-dpa-zh-hans"]) {
    const doc = { _type: "legal", _id, summary: V1_SENTENCE };
    assert.equal(isLegalTextDocument(doc), true, _id);
    assert.deepEqual(documentViolations(doc, LEGAL), [], _id);
    const edited = { ...doc, summary: `${V1_SENTENCE} Licence 47034892.` };
    assert.equal(documentViolations(edited, LEGAL).length, 1, _id);
    // Not even a string of legal text may hold a company form.
    const legal = new Set([...LEGAL, `${UNREGISTERED_NAME} runs Academorix, in Ras Al Khaimah.`]);
    const former = {
      ...doc,
      summary: `${UNREGISTERED_NAME} runs Academorix, in Ras Al Khaimah.`,
    };
    assert.equal(documentViolations(former, legal).length, 1, _id);
  }
  // The draft documents (cookies, delete account) are held to the rule in full.
  const cookies = { _type: "legal", _id: "legal-cookies", summary: V1_SENTENCE };
  assert.equal(isLegalTextDocument(cookies), false);
  assert.equal(documentViolations(cookies, LEGAL).length, 1);
});

test("the legal text we serve (v1.0.5, and the archived v1.0.1 to v1.0.4) holds no company form: only its governing-law emirate is left", () => {
  assert.ok(LEGAL.size > 500, "the legal modules are read");
  const formed = [...LEGAL].filter((s) => COMPANY_FORMS.test(s));
  assert.deepEqual(formed, [], "a served legal string names a former company form");
  const mentionsCompany = [...LEGAL].filter((s) => s.includes(COMPANY_NAME));
  assert.ok(mentionsCompany.length >= 10, `the text names ${COMPANY_NAME}`);
  // Its sources, in both languages, hold no company form on any line (the emirate may stay).
  for (const version of ["v1.0.1", "v1.0.2", "v1.0.3", "v1.0.4", "v1.0.5"]) {
    const dir = resolve(ROOT, `apps/academorix/docs/src/internal/policies/legal/${version}`);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".md"))) {
      const text = readFileSync(resolve(dir, f), "utf8");
      assert.deepEqual(
        violations(text, LEGAL, `apps/academorix/docs/src/internal/policies/legal/${version}/${f}`),
        [],
        `${version} ${f}`,
      );
      assert.equal(text.includes(UNREGISTERED_NAME), false, `${version} ${f}`);
      if (f !== "CHANGES.md") assert.ok(text.includes(COMPANY_NAME), `${version} ${f}`);
    }
  }
  // A planted company form in a legal source fails, where the emirate alone does not.
  const v102 = resolve(ROOT, "apps/academorix/docs/src/internal/policies/legal/v1.0.2");
  const terms = readFileSync(resolve(v102, "terms.en.md"), "utf8");
  const planted = terms.replace(COMPANY_NAME, UNREGISTERED_NAME);
  assert.notEqual(planted, terms);
  assert.equal(
    violations(
      planted,
      LEGAL,
      "apps/academorix/docs/src/internal/policies/legal/v1.0.2/terms.en.md",
    ).length >= 1,
    true,
  );
  assert.deepEqual(
    violations(
      "the courts of the Emirate of Ras Al Khaimah",
      LEGAL,
      "apps/academorix/docs/src/internal/policies/legal/v1.0.2/terms.en.md",
    ),
    [],
  );
});

test("the frozen v1.0 keeps the unregistered name as production published it, and no licence detail", () => {
  const v10 = resolve(ROOT, "apps/academorix/docs/src/internal/policies/legal/v1.0");
  for (const f of readdirSync(v10).filter((n) => n.endsWith(".md") && n !== "CHANGES.md")) {
    const text = readFileSync(resolve(v10, f), "utf8");
    // As published: the unregistered name (EXEMPT), the governing-law emirate (EMIRATE_ONLY) and
    // nothing else of the rule: no other form of the name, no licence number, authority or address.
    assert.ok(text.includes(UNREGISTERED_NAME), f);
    assert.deepEqual(
      violations(text, LEGAL, `apps/academorix/docs/src/internal/policies/legal/v1.0/${f}`),
      [],
      f,
    );
    // The exemption is the unregistered name only: a licence detail planted there still fails.
    assert.deepEqual(
      violations(
        `${UNREGISTERED_NAME}, RAKEZ licence 47034892`,
        LEGAL,
        `apps/academorix/docs/src/internal/policies/legal/v1.0/${f}`,
      ),
      [1],
      f,
    );
  }
});

test("the allowlists give a reason for every path and keep legal v1.0 and the pilot agreement out", () => {
  for (const [path, reason] of [
    ...Object.entries(ALLOWLIST),
    ...Object.entries(PLACE_ONLY),
    ...Object.entries(EMIRATE_ONLY),
    ...Object.entries(LEGAL_TEXT_PATHS),
  ])
    assert.ok(reason.length > 20, path);
  // Only the drafting log is skipped; the legal text itself is read, with the emirate allowed.
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md"),
    true,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md"),
    false,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md"),
    true,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0.1/CHANGES.md"),
    false,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0.1/terms.en.md"),
    false,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/docs/src/internal/policies/legal/v1.0.1/terms.ar.md"),
    true,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0.2/CHANGES.md"),
    false,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0.2/terms.en.md"),
    false,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/docs/src/internal/policies/legal/v1.0.2/terms.ar.md"),
    true,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/docs/src/internal/policies/legal/v1.0.3/terms.ar.md"),
    true,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0.3/terms.en.md"),
    false,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/docs/src/internal/policies/legal/v1.0.4/terms.ar.md"),
    true,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0.4/terms.en.md"),
    false,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/docs/src/internal/policies/legal/v1.0.5/terms.ar.md"),
    true,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/v1.0.5/terms.en.md"),
    false,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md"),
    false,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md"),
    true,
  );
  assert.equal(
    isEmirateOnly(
      "apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts",
    ),
    true,
  );
  assert.equal(
    isEmirateOnly("apps/academorix/landing/src/constants/marketing/content/docs/about.constant.ts"),
    false,
  );
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/policies/legal/company-facts.md"),
    false,
  );
  assert.equal(
    isAllowlisted("apps/academorix/landing/src/constants/marketing/content/docs/about.constant.ts"),
    false,
  );
  for (const s of [
    "apps",
    "packages",
    "services",
    "docs",
    ".github",
    "README.md",
    "AGENTS.md",
    "LICENSE",
  ])
    assert.ok(SCOPE.includes(s), s);
  for (const f of [
    "a.sql",
    "a.toml",
    "Info.plist",
    "a.strings",
    "a.swift",
    "a.kt",
    "a.rs",
    "LICENSE",
  ])
    assert.match(f, TEXT, f);
});

const { legalWordsOf } =
  await import("../../src/constants/marketing/content/legal-text.constant.ts");

test("the /legal hub's cards and llms.txt name no former form, in all 15 languages", () => {
  const pages = readFileSync(
    resolve(
      ROOT,
      "apps",
      "academorix",
      "landing",
      "src",
      "constants",
      "marketing",
      "content",
      "docs",
      "pages.constant.ts",
    ),
    "utf8",
  );
  const library = readFileSync(
    resolve(
      ROOT,
      "apps",
      "academorix",
      "landing",
      "src",
      "constants",
      "marketing",
      "content",
      "docs",
      "land",
      "library.constant.ts",
    ),
    "utf8",
  );
  const legal = readFileSync(
    resolve(
      ROOT,
      "apps",
      "academorix",
      "landing",
      "src",
      "constants",
      "marketing",
      "content",
      "docs",
      "legal.constant.ts",
    ),
    "utf8",
  );
  const facts = readFileSync(
    resolve(
      ROOT,
      "apps",
      "academorix",
      "landing",
      "src",
      "functions",
      "marketing",
      "facts.function.ts",
    ),
    "utf8",
  );
  // Both hubs use the card text, never a document's v1.0 summary.
  for (const src of [pages, library]) {
    assert.match(src, /body: legalCardSummary\(l\)/);
    assert.equal(/body: l\.summary/.test(src), false);
  }
  for (const s of CARD_SUMMARIES) {
    assert.ok(legal.includes(JSON.stringify(s)), s);
    assert.doesNotMatch(s, FORBIDDEN);
  }
  // llms.txt and the facts page sum up a legal document by its hub card.
  assert.match(
    facts,
    /legal: legal\.filter\(visible\)\.map\(\(d\) => docLink\(d, legalCard\(d\)\)\)/,
  );
  // Every language with a native review recorded has the cards, and no translation names a former
  // form; the others show the English cards, legal text of the /legal index (ACA-2837).
  const files = readdirSync(I18N).filter((f) => f.endsWith(".json"));
  assert.equal(files.length, 14, "14 dictionaries + English");
  for (const f of files) {
    const { strings } = JSON.parse(readFileSync(resolve(I18N, f), "utf8"));
    const own = legalWordsOf(f.replace(/\.json$/, "")) === "own";
    for (const s of CARD_SUMMARIES) {
      if (!own) {
        assert.equal(strings[s], undefined, `${f}: ${s} (the English card)`);
        continue;
      }
      assert.equal(typeof strings[s], "string", `${f}: ${s}`);
      assert.doesNotMatch(strings[s], FORBIDDEN, `${f}: ${s}`);
    }
  }
});

test("ACA-2174: a translation of a v1.0 sentence names the emirate only where the sentence does", () => {
  assert.ok(V1_PLAIN, "legal text v1.0 has a sentence naming the company and not the emirate");
  assert.ok(V1_SENTENCE);
  const dictionaries = [
    "apps/academorix/landing/public/i18n/de.json",
    "apps/academorix/landing/public/i18n/ar.json",
    "apps/academorix/landing/src/constants/marketing/content/ar/legal.constant.ts",
    "apps/academorix/landing/src/constants/marketing/content/ru/legal.constant.ts",
  ];
  // Planted: the translation adds the former emirate to a sentence that does not name it.
  for (const added of [
    `${COMPANY_NAME}, Ras Al Khaimah, United Arab Emirates`,
    `${COMPANY_NAME}، رأس الخيمة، الإمارات العربية المتحدة`,
    `${COMPANY_NAME}, Рас-эль-Хайма`,
  ]) {
    const inline = `    ${JSON.stringify(V1_PLAIN)}: ${JSON.stringify(added)},`;
    const entry = `  ${JSON.stringify(V1_PLAIN)}:\n    ${JSON.stringify(added)},`;
    for (const path of dictionaries) {
      assert.deepEqual(violations(inline, LEGAL, path), [1], `${path}: ${added}`);
      assert.deepEqual(violations(entry, LEGAL, path), [2], `${path}: ${added}`);
    }
    assert.equal(isLegalTranslation(V1_PLAIN, added, LEGAL), false, added);
    // The same translation of the governing-law sentence stays allowed (it names the emirate).
    assert.equal(isLegalTranslation(V1_SENTENCE, added, LEGAL), true, added);
    assert.deepEqual(
      violations(
        `    ${JSON.stringify(V1_SENTENCE)}: ${JSON.stringify(added)},`,
        LEGAL,
        dictionaries[0],
      ),
      [],
      added,
    );
  }
  // The value of a split entry is judged by its key, never by itself: an exact v1.0 sentence that
  // names the emirate, given as the translation of one that does not, fails.
  assert.deepEqual(
    violations(
      `  ${JSON.stringify(V1_PLAIN)}:\n    ${JSON.stringify(V1_SENTENCE)},`,
      LEGAL,
      dictionaries[0],
    ),
    [2],
  );
  // A translation never stands as legal text when it holds a company form or its key is not v1.0.
  assert.equal(
    isLegalTranslation(V1_SENTENCE, `${UNREGISTERED_NAME}, Ras Al Khaimah`, LEGAL),
    false,
  );
  assert.equal(isLegalTranslation(V1_PLAIN, "المنطقة الحرة", LEGAL), false);
  assert.equal(isLegalTranslation("Not a sentence of legal text v1.0.", "x", LEGAL), false);
  assert.equal(isLegalTranslation(V1_PLAIN, "Übersetzung", LEGAL), true);
  // The governing law (and its translations) is still read as legal text.
  const emirate = [...LEGAL].filter((s) => EMIRATE.test(s));
  assert.ok(emirate.length >= 1, "the governing law is still read");
  // And in Sanity: a legal v1.0 document holding the planted translation fails.
  const doc = {
    _type: "legal",
    _id: "legal-terms-de",
    summary: `${COMPANY_NAME}, Ras Al Khaimah, United Arab Emirates`,
  };
  assert.equal(documentViolations(doc, LEGAL).length, 1);
});

test("ACA-2174: the Arabic for 'free zone' is a company form", () => {
  for (const bad of [
    "المنطقة الحرة",
    "شركة منطقة حرة ذات مسؤولية محدودة",
    "مرخّصة في المنطقة الحرّة",
    "مسجّلة بالمناطق الحرة في الإمارات",
    "شركة منطقةٍ حرةٍ",
    "المنطقة‌الحرة",
    "منطقه حره",
  ]) {
    assert.match(bad, COMPANY_FORMS, bad);
    assert.match(bad, FORBIDDEN, bad);
  }
  for (const good of [
    "ركلة حرة", // a free kick
    "منطقة الجزاء", // the penalty area
    "منطقة حرجة",
    "منطقة الحراسة",
    "حرية التعبير",
    "حصص في منطقة الشارقة",
  ])
    assert.doesNotMatch(good, FORBIDDEN, good);
  // Planted: the old form in an Arabic dictionary fails, even under a v1.0 key, and in Sanity.
  const planted = "أكاديموريكس علامة تجارية لشركة مسجّلة في المنطقة الحرة";
  for (const key of [`Academorix is a brand of ${COMPANY_NAME}.`, V1_PLAIN, V1_SENTENCE])
    assert.deepEqual(
      violations(
        `    ${JSON.stringify(key)}: ${JSON.stringify(planted)},`,
        LEGAL,
        "apps/academorix/landing/public/i18n/ar.json",
      ),
      [1],
      key,
    );
  assert.deepEqual(
    violations(
      planted,
      LEGAL,
      "apps/academorix/landing/src/constants/marketing/content/ar/pages.constant.ts",
    ),
    [1],
  );
  assert.deepEqual(
    violations(planted, LEGAL, "apps/academorix/docs/src/internal/policies/legal/v1.0/terms.ar.md"),
    [1],
  );
  assert.equal(
    documentViolations({ _type: "siteSettings", _id: "siteSettings-ar", legalName: planted }, LEGAL)
      .length,
    1,
  );
  assert.equal(
    documentViolations(
      { _type: "legal", _id: "legal-terms-ar", summary: planted },
      new Set([...LEGAL, planted]),
    ).length,
    1,
  );
});

test("ACA-2174: shell, Python and Go files are read, and a planted old form in one fails", () => {
  for (const f of ["a.sh", "a.bash", "a.zsh", "a.py", "a.go"]) assert.match(f, TEXT, f);
  const scripts = scopeFiles().filter(
    (f) => /\.(sh|py|go)$/.test(f) && TEXT.test(f.split("/").pop()) && !isAllowlisted(f),
  );
  for (const ext of ["sh", "py"])
    assert.ok(
      scripts.some((f) => f.endsWith(`.${ext}`)),
      `the repository scan reads .${ext} files`,
    );
  const plant = {
    sh: `echo "© 2026 ${UNREGISTERED_NAME}"`,
    py: `COMPANY = "${COMPANY_NAME}"  # RAKEZ licence 47034892`,
    go: `const company = "${COMPANY_NAME}, Ras Al Khaimah"`,
  };
  // Every committed script is clean as it stands; the planted line is the one that fails.
  for (const f of scripts) {
    const text = readFileSync(resolve(ROOT, f), "utf8");
    assert.deepEqual(violations(text, LEGAL, f), [], f);
    const lines = text.split("\n");
    const planted = [...lines.slice(0, 1), plant[f.split(".").pop()], ...lines.slice(1)].join("\n");
    assert.deepEqual(violations(planted, LEGAL, f), [2], f);
  }
  // No Go file is committed in scope yet: a new one is held to the rule from its first line.
  const main = `package main\n\n${plant.go}\n`;
  assert.deepEqual(violations(main, LEGAL, "services/example/main.go"), [3]);
  assert.deepEqual(
    violations("الشركة مرخّصة في المنطقة الحرة", LEGAL, "tools/scripts/example.py"),
    [1],
  );
});

test("ACA-2547: one switch point, the legal form in @academorix/domain", async () => {
  const facts = await import("../../../../../packages/academorix/domain/src/core/company-facts.ts");
  assert.equal(LEGAL_FORM, "FZ-LLC");
  assert.equal(LEGAL_FORM, facts.LEGAL_FORM, "the rule's legal form is the domain's");
  assert.equal(COMPANY_NAME, facts.COMPANY_FACTS.legalName);
  assert.equal(COMPANY_NAME, facts.LEGAL_NAME);
  assert.equal(COMPANY_NAME, "Figentra Technologies FZ-LLC");
  // The switch point says when to switch, and passes the rule as committed.
  const path = "packages/academorix/domain/src/core/company-facts.ts";
  const source = readFileSync(resolve(ROOT, path), "utf8");
  assert.match(
    source,
    /LLC conversion pending \(ACA-2113\); switch when the new licence is issued\./,
  );
  assert.match(source, /export const LEGAL_FORM = "FZ-LLC";/);
  assert.match(source, /legalName: LEGAL_NAME,/);
  assert.equal(path, SWITCH_POINT);
  assert.deepEqual(violations(source, LEGAL, path), []);
  // Only the two exact declarations are exempt, and only there: anything else fails.
  for (const line of [
    'export const COMPANY_NAME_STEM = "Figentra Technologies";',
    'export const LEGAL_FORM = "FZ-LLC";',
  ]) {
    assert.deepEqual(violations(line, LEGAL, SWITCH_POINT), [], line);
    assert.deepEqual(violations(line, LEGAL, "packages/academorix/domain/src/x.ts"), [1], line);
  }
  for (const line of [
    'export const LEGAL_NAME = "Figentra Technologies LLC";',
    'export const LEGAL_FORM = "LLC"; // RAKEZ',
    " * Figentra Technologies LLC, licence 47034892",
    'export const LEGAL_FORM = "FZE";',
  ])
    assert.deepEqual(violations(line, LEGAL, SWITCH_POINT), [1], line);
});

test("ACA-2547: the unregistered name fails in served copy, and only dated docs may quote it", () => {
  assert.equal(UNREGISTERED_NAME, ["Figentra", "Technologies", "LLC"].join(" "));
  assert.notEqual(UNREGISTERED_NAME, COMPANY_NAME);
  for (const [path, reason] of Object.entries(HISTORY)) assert.ok(reason.length > 20, path);
  const served = [
    "apps/academorix/landing/src/constants/marketing/content/docs/site.constant.ts",
    "apps/academorix/landing/public/i18n/de.json",
    "apps/academorix/landing/src/constants/marketing/content/ar/site.constant.ts",
    "apps/academorix/mobile/store.config.json",
    "packages/academorix/domain/src/core/company-facts.ts",
    "services/comms/notifications/email/footer.ts",
    "apps/academorix/docs/src/internal/policies/legal/company-facts.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.1/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.1/CHANGES.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.2/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.2/CHANGES.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.3/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.3/CHANGES.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.4/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.4/CHANGES.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.5/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.5/CHANGES.md",
    "apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md",
    // Living documents are not history (CTO ruling, option a: exact paths only).
    "apps/academorix/docs/src/internal/runbooks/mobile-release.md",
    "apps/academorix/docs/src/internal/product/stackra-and-brand-engine-recommendation.md",
    "apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md",
    "apps/academorix/docs/src/internal/policies/dpia-ai-us-inference-addendum-2026-11-25.md",
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-11.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md.orig",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.10/terms.en.md",
    "docs/reviewsx/a.md",
    "LICENSE",
    undefined,
  ];
  const history = [
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md",
    "docs/history/reviews/testimonials/arabic-review.csv",
    "docs/history/launch-2026-10/notes.md",
  ];
  for (const path of served) {
    assert.equal(isHistory(path), false, String(path));
    // Must fail: the unregistered name, in a footer, a brand line or a dictionary entry.
    for (const line of [
      `© 2026 ${UNREGISTERED_NAME}. All rights reserved.`,
      `Academorix is a brand of ${UNREGISTERED_NAME}, United Arab Emirates.`,
      `  "Academorix is a brand of ${UNREGISTERED_NAME}.": "Academorix — бренд ${UNREGISTERED_NAME}.",`,
    ])
      assert.deepEqual(violations(line, LEGAL, path), [1], `${path}: ${line}`);
    // Must pass: the registered name, FZ-LLC included, in the same places.
    for (const line of [
      `© 2026 ${COMPANY_NAME}. All rights reserved.`,
      `Academorix is a brand of ${COMPANY_NAME}, United Arab Emirates.`,
      `  "Academorix is a brand of ${COMPANY_NAME}.": "Academorix — бренд ${COMPANY_NAME}.",`,
    ])
      assert.deepEqual(violations(line, LEGAL, path), [], `${path}: ${line}`);
  }
  for (const path of history) {
    assert.equal(isHistory(path), true, path);
    assert.deepEqual(violations(`The company was ${UNREGISTERED_NAME}.`, LEGAL, path), [], path);
    // History quotes the unregistered name only: every other form and licence detail still fails.
    for (const bad of [
      `${UNREGISTERED_NAME}-FZ`,
      `${UNREGISTERED_NAME} (FZ)`,
      `${UNREGISTERED_NAME}, RAKEZ licence 47034892`,
      `${UNREGISTERED_NAME}, VUNE3340, Compass Building, Al Hulaila`,
      `${UNREGISTERED_NAME}, a free zone company licensed by the authority`,
      "Figentra Technologies FZE",
      "Renamed Holdings FZ-LLC",
    ])
      assert.deepEqual(violations(bad, LEGAL, path), [1], `${path}: ${bad}`);
  }
  // Sanity documents are served: never history.
  assert.equal(
    documentViolations(
      { _type: "siteSettings", _id: "siteSettings-en", legalNotice: UNREGISTERED_NAME },
      LEGAL,
    ).length,
    1,
  );
  assert.deepEqual(
    documentViolations(
      { _type: "siteSettings", _id: "siteSettings-en", legalNotice: COMPANY_NAME },
      LEGAL,
    ),
    [],
  );
});

test("CTO ruling (FIG-88, option a): the exemption list is exactly these paths, one reason each", () => {
  assert.deepEqual(Object.keys(EXEMPT), [
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/",
  ]);
  assert.deepEqual(Object.keys(HISTORY_SCOPE), ["docs/history/reviews/", "docs/history/"]);
  assert.deepEqual(Object.keys(HISTORY), [...Object.keys(EXEMPT), ...Object.keys(HISTORY_SCOPE)]);
  for (const [path, reason] of Object.entries(HISTORY)) {
    assert.ok(reason.length > 20, path);
    assert.equal(reason.includes("\n"), false, `${path}: one line`);
  }
  // Exact paths: a sibling, a longer name or a lookalike folder is not exempt.
  for (const path of [
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/SHA256SUMS",
  ])
    assert.equal(isHistory(path), true, path);
  for (const path of [
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md.bak",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.1/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0",
    "apps/academorix/docs/src/internal/policies/legal/company-facts.md",
    "apps/academorix/docs/src/internal/runbooks/mobile-release.md",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/CHANGES.md",
    // The v2.2 approval record left the repository (CTO, 28 Nov 2026): no entry covers it.
    "apps/academorix/docs/src/internal/policies/legal/v2.2/approval-record.html",
  ])
    assert.equal(isHistory(path), false, path);
  // The scan skips a whole file only for dated evidence inside the exemption list (it quotes the
  // former licence) and for the rule's own two files (they hold the patterns). Every other file is
  // read; a place carve-out (`PLACE_ONLY`) is read with the name and licence bans in force.
  for (const path of [
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md",
  ]) {
    assert.equal(isAllowlisted(path), true, path);
    assert.equal(isHistory(path), true, path);
  }
});

test("r2c: whole-file skips are the dated evidence in EXEMPT and the rule's own two files, only", () => {
  const RULE_FILES = [
    "apps/academorix/landing/scripts/company-name-rule.mjs",
    "apps/academorix/landing/scripts/__tests__/company-name.test.mjs",
  ];
  assert.deepEqual(Object.keys(ALLOWLIST), [
    "apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md",
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md",
    ...RULE_FILES,
  ]);
  const exempt = Object.keys(EXEMPT);
  for (const [path, reason] of Object.entries(ALLOWLIST)) {
    assert.ok(reason.length > 20, path);
    if (RULE_FILES.includes(path)) continue;
    // A dated-evidence path: inside one of the three exact paths of the CTO ruling.
    assert.ok(
      exempt.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p)),
      `${path}: a whole-file skip outside EXEMPT`,
    );
    assert.equal(reason.startsWith("dated evidence in EXEMPT:"), true, path);
  }
  // No skipped file is a place carve-out, and no carve-out is skipped.
  for (const path of Object.keys(PLACE_ONLY)) {
    assert.equal(isAllowlisted(path), false, path);
    assert.equal(isPlaceOnly(path), true, path);
  }
  for (const path of Object.keys(ALLOWLIST)) assert.equal(isPlaceOnly(path), false, path);
  assert.equal(
    isPlaceOnly("apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md.orig"),
    false,
  );
  assert.equal(isPlaceOnly("packages/academorix/domain/src/core/company-facts.ts"), false);
  assert.equal(isPlaceOnly(undefined), false);
});

test("ACA-2952: a negative test may spell a licence detail on its exact pinned lines only", () => {
  const PATH = "services/academorix/assistant/src/__tests__/security/legal-wording.test.ts";
  assert.deepEqual(Object.keys(NEGATIVE_TEST_LINES), [PATH]);
  const licence = new RegExp(LICENCE_DETAILS.source, "giu");
  const other = "services/academorix/assistant/src/__tests__/security/other.test.ts";
  for (const [path, { reason, lines }] of Object.entries(NEGATIVE_TEST_LINES)) {
    assert.ok(reason.length > 40, path);
    assert.match(path, /\.test\.(?:ts|mts|mjs)$/, `${path}: only a test file`);
    // Read, never skipped whole, and no other carve-out.
    for (const is of [isAllowlisted, isPlaceOnly, isHistory, isEmirateOnly, holdsLegalText])
      assert.equal(is(path), false, `${path}: ${is.name}`);
    const source = readFileSync(resolve(ROOT, path), "utf8");
    const own = source.split("\n");
    assert.deepEqual(violations(source, LEGAL, path), [], path);
    for (const line of lines) {
      assert.ok(own.includes(line), `${path}: the pinned line still stands: ${line}`);
      // It spells a licence detail (else it needs no exemption), and nothing else of the rule.
      assert.match(line, LICENCE_DETAILS, line);
      assert.doesNotMatch(line.replace(licence, ""), FORBIDDEN, line);
      assert.equal(isNegativeTestLine(path, line), true, line);
      // The same line in any other file, or changed by a character, fails.
      assert.equal(isNegativeTestLine(other, line), false, line);
      assert.deepEqual(violations(line, LEGAL, other), [1], line);
      assert.deepEqual(violations(`${line} `, LEGAL, path), [1], line);
    }
    // Planted in the same file: a name form, another licence detail, the authority on a new line.
    for (const bad of [
      `const company = "${UNREGISTERED_NAME}";`,
      "      expect(text, where).not.toMatch(/47034892|Al Hulaila/);",
      '  it("names no RAKEZ", () => {',
    ])
      assert.deepEqual(
        violations(`${source}\n${bad}\n`, LEGAL, path),
        [own.length + 1],
        `${path}: ${bad}`,
      );
  }
  assert.equal(isNegativeTestLine(undefined, NEGATIVE_TEST_LINES[PATH].lines[0]), false);
  assert.equal(isNegativeTestLine("constructor", "x"), false);
});

test("r2c: a place carve-out may name a place or a third party's free zone, never the name or a licence detail", () => {
  const ordinary = "apps/academorix/landing/src/constants/marketing/content/docs/about.constant.ts";
  const places = [
    "Stripe accepts connected accounts licensed in a UAE free zone (DMCC, DIFC).",
    "Free zones such as ADGM have their own data protection law.",
    "شركة العميل مسجّلة في المنطقة الحرة",
    "Ras Al Khaimah, United Arab Emirates",
    "رأس الخيمة",
  ];
  const licence = [
    "RAKEZ",
    "المنطقة الاقتصادية (راكز)",
    "licence 47034892",
    "registration 0000004092655",
    "VUNE3340",
    "Compass Building",
    "Al Hulaila",
    "a free zone company licensed by the authority",
  ];
  /** The unregistered name: fails in a carve-out unless the file is also history (`HISTORY`). */
  const unregistered = [
    "Figentra Technologies LLC",
    "Academorix is a brand of Figentra\nTechnologies LLC.",
  ];
  const names = [
    "Figentra Technologies FZE",
    "Figentra Technologies L.L.C.",
    "Figentra Technologies LLC-FZ",
    "Renamed Holdings FZ-LLC",
  ];
  for (const s of licence) assert.match(s, LICENCE_DETAILS, s);
  for (const path of Object.keys(PLACE_ONLY)) {
    for (const s of places) assert.deepEqual(violations(s, LEGAL, path), [], `${path}: ${s}`);
    for (const s of [...licence, ...names])
      assert.deepEqual(violations(s, LEGAL, path), [1], `${path}: ${s}`);
    for (const s of unregistered)
      assert.deepEqual(violations(s, LEGAL, path), isHistory(path) ? [] : [1], `${path}: ${s}`);
    // Next to an allowed place, a licence detail or a name form still fails its line.
    assert.deepEqual(
      violations(
        `A customer in a free zone.\n${COMPANY_NAME}, RAKEZ licence 47034892`,
        LEGAL,
        path,
      ),
      [2],
      path,
    );
  }
  // Outside a carve-out the same place sentences fail (the carve-out is by path only).
  for (const s of places) assert.deepEqual(violations(s, LEGAL, ordinary), [1], s);
  // LICENCE_DETAILS fails in every place the scan reads: history, governing-law paths and Sanity.
  for (const path of [
    ordinary,
    "docs/history/reviews/testimonials/request-message.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/terms.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0.1/terms.en.md",
    "apps/academorix/landing/public/i18n/de.json",
  ])
    for (const s of licence) assert.deepEqual(violations(s, LEGAL, path), [1], `${path}: ${s}`);
  for (const s of licence)
    assert.equal(
      documentViolations({ _type: "legal", _id: "legal-terms", summary: s }, new Set([...LEGAL, s]))
        .length,
      1,
      s,
    );
});

test("r2c: planted name and licence details in carve-out files fail, on temp copies", () => {
  const dir = mkdtempSync(join(tmpdir(), "company-name-r2c-"));
  try {
    const plants = [
      [
        "apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md",
        "Payout to Figentra Technologies LLC, RAKEZ licence 47034892.",
      ],
      [
        "apps/academorix/docs/src/internal/blueprints/mobile-app-publishing.md",
        "Figentra Technologies LLC, Compass Building.",
      ],
      [
        "packages/academorix/domain/src/core/platform/cities.ts",
        '// Seller of record: "Figentra Technologies LLC".',
      ],
      [
        "apps/academorix/docs/src/internal/integrations/kyc-phase-0-decisions.md",
        "Our own licence: Figentra Technologies LLC, VUNE3340, Al Hulaila.",
      ],
    ];
    for (const [path, plant] of plants) {
      assert.equal(isPlaceOnly(path), true, path);
      assert.equal(isAllowlisted(path), false, path);
      const original = readFileSync(resolve(ROOT, path), "utf8");
      // Must pass: the file as committed.
      assert.deepEqual(violations(original, LEGAL, path), [], `${path} as committed`);
      const copy = join(dir, path.replaceAll("/", "__"));
      writeFileSync(copy, `${original.endsWith("\n") ? original : `${original}\n`}${plant}\n`);
      const planted = readFileSync(copy, "utf8");
      const line = planted.split("\n").length - 1;
      // Must fail: the planted line, and only it.
      assert.deepEqual(violations(planted, LEGAL, path), [line], `${path}: ${plant}`);
    }
    // Must pass: a third party's free zone appended to a carve-out file.
    const adr = "apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md";
    const copy = join(dir, "adr-free-zone.md");
    writeFileSync(
      copy,
      `${readFileSync(resolve(ROOT, adr), "utf8")}\nA customer academy licensed in a free zone (DMCC) passes KYB.\n`,
    );
    assert.deepEqual(violations(readFileSync(copy, "utf8"), LEGAL, adr), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("r2a: a name split over two lines is read as one", () => {
  const path = "apps/academorix/landing/src/constants/marketing/content/docs/about.constant.ts";
  // Must fail: another form of the name split after "Figentra": no line holds a form on its own,
  // only the join does (the verifier's case), in served copy and in Arabic copy.
  for (const text of [
    "Academorix is a brand of Figentra\nTechnologies LLC.",
    "  Academorix is a brand of Figentra   \n     Technologies LLC, United Arab Emirates.",
    "© 2026 Figentra\nTechnologies, United Arab Emirates",
    "Questions: legal@academorix.com. Figentra\nTechnologies LLC, United Arab Emirates.",
    "the office, Compass\nBuilding 4",
    "علامة تجارية لشركة Figentra\nTechnologies LLC",
  ]) {
    for (const line of text.split("\n"))
      assert.deepEqual(violations(line, LEGAL, path), [], `alone: ${JSON.stringify(line)}`);
    assert.deepEqual(violations(text, LEGAL, path), [1], JSON.stringify(text));
    assert.deepEqual(violations(`first line\n${text}`, LEGAL, path), [2], JSON.stringify(text));
  }
  // Split elsewhere, a line holds a form on its own and is reported on its line, once.
  for (const [text, lines] of [
    ["Academorix is a brand of Figentra Technologies\nLLC.", [1]],
    ["intro\n© 2026 Figentra\nTechnologies FZE", [3]],
    ["Figentra Technologies LLC\n(FZ)", [1]],
    ["Figentra Technologies LLC\nnext line", [1]],
  ])
    assert.deepEqual(violations(text, LEGAL, path), lines, JSON.stringify(text));
  // Must pass: the registered name split across lines, however it is split.
  for (const text of [
    "Academorix is a brand of Figentra\nTechnologies FZ-LLC.",
    "Academorix is a brand of Figentra Technologies\nFZ-LLC, United Arab Emirates.",
    "© 2026 Figentra\nTechnologies\nFZ-LLC. All rights reserved.",
    "  Academorix is a brand of Figentra  \n   Technologies FZ-LLC",
  ])
    assert.deepEqual(violations(text, LEGAL, path), [], JSON.stringify(text));
  // History: the joined text is stripped too, and only of the unregistered name.
  const history = "docs/history/reviews/testimonials/request-message.md";
  assert.deepEqual(violations("The company was Figentra\nTechnologies LLC.", LEGAL, history), []);
  assert.deepEqual(
    violations("The company was Figentra\nTechnologies LLC-FZ.", LEGAL, history),
    [2],
  );
  assert.deepEqual(violations("The company was Figentra\nTechnologies FZE.", LEGAL, history), [2]);
  assert.deepEqual(
    violations("The company was Figentra\nTechnologies, in 2025.", LEGAL, history),
    [1],
  );
  assert.deepEqual(violations("Figentra Technologies\nLLC, RAKEZ", LEGAL, history), [2]);
});

/*
 * The base's tests (train 22c, ece73e826e), restored on b22's API after the merge (7ae8294739)
 * kept only b22's file. Each keeps its base title and its assertions' strength; where b22 changed
 * the API (`HISTORY_EXEMPT` → `EXEMPT`/`isHistory`, `RULE_FILES` → `ALLOWLIST`, `PLACES_ONLY` →
 * `PLACE_ONLY`, no exported `stripHistory` or `NAME_OR_LICENCE`) the same check is made through
 * b22's names or through `violations`. What a b22 ruling contradicts is left out, named in place.
 */
const UNREGISTERED = UNREGISTERED_NAME;
/** The served legal text (v1.0.5) and the frozen one production served (v1.0). */
const SERVED = "apps/academorix/docs/src/internal/policies/legal/v1.0.5";
const FROZEN = "apps/academorix/docs/src/internal/policies/legal/v1.0";
/** The rule's own two files: skipped whole because they hold the patterns. */
const RULE_FILES = [
  "apps/academorix/landing/scripts/company-name-rule.mjs",
  "apps/academorix/landing/scripts/__tests__/company-name.test.mjs",
];
const inExempt = (f) =>
  Object.keys(EXEMPT).some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p));

test("the pattern tells the company's name from the other forms and licence details", () => {
  // The base's cases that b22's list does not hold.
  for (const bad of [
    `${UNREGISTERED}-এর`,
    "Figentra Technologies FZ-LLCX",
    "Figentra Technologies FZLLC",
    "Academorix FZ-LLC",
    `${COMPANY_NAME} (RAKEZ)`,
  ])
    assert.match(bad, FORBIDDEN, bad);
  // The switch point's note says when to switch; it names no form. (The base's other two "good"
  // switch-point strings are left out: b22 exempts only the switch point's two exact declarations,
  // by path and line, and builds the name as `LEGAL_NAME`; see "ACA-2547: one switch point".)
  assert.doesNotMatch(
    " * LLC conversion pending (ACA-2113); switch when the new licence is issued.",
    FORBIDDEN,
  );
});

test("the frozen v1.0 texts are exempt evidence and hold no licence number, authority or address", () => {
  // What production served and academies accepted: never edited, every file in EXEMPT. (b22 reads
  // the texts with the name exempt and skips only CHANGES.md whole, so the base's "every file is
  // skipped" is b22's "every file is history, CHANGES.md is skipped".)
  for (const f of readdirSync(resolve(ROOT, FROZEN)))
    assert.equal(isHistory(`${FROZEN}/${f}`), true, f);
  assert.equal(isAllowlisted(`${FROZEN}/CHANGES.md`), true);
  // The six texts themselves carry no licence detail (only CHANGES.md, the drafting log, quotes
  // the former licence as the history of the draft).
  const texts = readdirSync(resolve(ROOT, FROZEN)).filter(
    (n) => n.endsWith(".md") && n !== "CHANGES.md",
  );
  assert.equal(texts.length, 6);
  for (const f of texts) {
    const lines = readFileSync(resolve(ROOT, FROZEN, f), "utf8").split("\n");
    assert.deepEqual(
      lines.flatMap((l, i) => (LICENCE_DETAILS.test(l) ? [i + 1] : [])),
      [],
      `${FROZEN}/${f}`,
    );
  }
  for (const bad of ["RAKEZ", "licence 47034892", "0000004092655", "VUNE3340", "Compass Building"])
    assert.match(bad, LICENCE_DETAILS, bad);
  assert.doesNotMatch("للصالات ومراكز الأنشطة", LICENCE_DETAILS);
});

test("the exemptions are exactly the CTO-ruled paths and the two history folders", () => {
  // CTO ruling on FIG-88 (28 Nov 2026): exact paths only, each with a one-line reason.
  assert.deepEqual(Object.keys(EXEMPT), [
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md",
    "apps/academorix/docs/src/internal/policies/legal/v1.0/",
  ]);
  assert.deepEqual(Object.keys(HISTORY_SCOPE), ["docs/history/reviews/", "docs/history/"]);
  for (const [path, reason] of [...Object.entries(EXEMPT), ...Object.entries(HISTORY_SCOPE)]) {
    assert.ok(reason.length > 20, path);
    assert.equal(reason.includes("\n"), false, `${path}: one line`);
  }
  // The place files (a city list, customers' free zones) are exact files, no folder and no legal
  // text, and they are READ: never skipped whole like the dated evidence.
  for (const path of Object.keys(PLACE_ONLY)) {
    assert.equal(path.endsWith("/"), false, path);
    assert.equal(
      /^apps\/academorix\/docs\/src\/internal\/policies\/legal\/v\d/.test(path),
      false,
      path,
    );
    assert.equal(isAllowlisted(path), false, path);
  }
  // Exact: a sibling of an exempt file, or the served v1.0.1 folder, is read in full.
  assert.equal(
    isHistory("apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-11.md"),
    false,
  );
  assert.equal(
    isHistory("apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2327.md"),
    false,
  );
  assert.equal(isHistory(`${SERVED}/terms.en.md`), false);
  assert.equal(isAllowlisted(`${SERVED}/CHANGES.md`), false);
  assert.equal(
    isAllowlisted("apps/academorix/docs/src/internal/runbooks/mobile-release.md"),
    false,
  );
  assert.equal(isHistory("docs/history/reviews/testimonials/README.md"), true);
  assert.equal(isHistory("docs/history/MOBILE-UI-AUDIT.md"), true);
  assert.equal(
    isHistory(
      "apps/academorix/docs/src/internal/product/stackra-and-brand-engine-recommendation.md",
    ),
    false,
  );
  assert.equal(
    isHistory("apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md"),
    false,
  );
});

test("only the dated evidence and the rule's own two files are skipped whole", () => {
  // CTO ruling on FIG-88: whole-file skips are dated evidence inside EXEMPT, plus the rule and its
  // test because they hold the patterns. Nothing else, a place file included, is skipped whole.
  for (const path of RULE_FILES) {
    assert.equal(isAllowlisted(path), true, path);
    assert.ok(existsSync(resolve(ROOT, path)), `${path} exists`);
  }
  const skipped = scopeFiles().filter((f) => isAllowlisted(f));
  for (const f of skipped)
    assert.ok(
      inExempt(f) || RULE_FILES.includes(f),
      `${f} is skipped whole but is neither dated evidence nor the rule`,
    );
  for (const path of [
    "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md",
    "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md",
    `${FROZEN}/CHANGES.md`,
    ...RULE_FILES,
  ])
    assert.ok(skipped.includes(path), `${path} is skipped`);
  // Every place file is in the repository scan and is read.
  const scanned = scopeFiles().filter((f) => TEXT.test(f.split("/").pop()) && !isAllowlisted(f));
  for (const path of Object.keys(PLACE_ONLY)) {
    assert.ok(scanned.includes(path), `${path} is read by the repository scan`);
    assert.equal(isPlaceOnly(path), true, path);
  }
  // A place file is never also legal text: the emirate exception there is its own rule.
  for (const path of Object.keys(PLACE_ONLY)) {
    assert.equal(isEmirateOnly(path), false, path);
    assert.equal(holdsLegalText(path), false, path);
  }
});

test("a place file may name a free zone or the emirate, never a form of the name or a licence detail", () => {
  for (const path of Object.keys(PLACE_ONLY)) {
    // Must fail, in every place file: a form of the name, or any licence detail.
    for (const bad of [
      "Figentra Technologies FZE",
      "Figentra Technologies L.L.C.",
      "RAKEZ",
      "راكز",
      "licence 47034892",
      "registration 0000004092655",
      "VUNE3340",
      "Compass Building",
      "Al Hulaila Industrial Zone",
      `${COMPANY_NAME}, a free zone company licensed by RAKEZ`,
    ])
      assert.deepEqual(violations(bad, LEGAL, path), [1], `${path}: ${bad}`);
    // The unregistered name fails there too, unless the file is also history (b22, r2c: a place
    // file in a history folder keeps the history allowance; the base ruled the other way, so its
    // "make.mjs gets the place allowance, not the history one" check is left out).
    for (const bad of [UNREGISTERED, `© 2026 ${UNREGISTERED}.`])
      assert.deepEqual(violations(bad, LEGAL, path), isHistory(path) ? [] : [1], `${path}: ${bad}`);
    // ... split over two lines too.
    assert.deepEqual(
      violations("a brand of Figentra\nTechnologies LLC", LEGAL, path),
      isHistory(path) ? [] : [1],
      path,
    );
    assert.deepEqual(violations("Compass\nBuilding", LEGAL, path), [1], path);
    // Must pass: a third party's free zone and the emirate as a place.
    for (const good of [
      "Verify a customer's company licensed in a UAE free zone (DMCC, JAFZA).",
      "Free-zone licences go to manual review.",
      "Ras Al Khaimah",
      "رأس الخيمة",
      "المنطقة الحرة",
      "a UAE free zone, Ras Al Khaimah",
      COMPANY_NAME,
    ])
      assert.deepEqual(violations(good, LEGAL, path), [], `${path}: ${good}`);
  }
  // Outside a place file the same free-zone sentence fails, as before.
  assert.equal(isPlaceOnly("apps/academorix/docs/src/internal/runbooks/mobile-release.md"), false);
  assert.deepEqual(
    violations(
      "licensed in a UAE free zone",
      LEGAL,
      "apps/academorix/docs/src/internal/runbooks/mobile-release.md",
    ),
    [1],
  );
});

test("a history folder may quote the unregistered name, and nothing else of the rule", () => {
  const path = "docs/history/reviews/example/notes.md";
  assert.deepEqual(violations(`The site said ${UNREGISTERED} until 28 Nov.`, LEGAL, path), []);
  assert.deepEqual(violations(`The site said ${UNREGISTERED.toUpperCase()}.`, LEGAL, path), []);
  // Never another form, a licence detail, a free zone or the emirate, even next to the quote.
  for (const bad of [
    `${UNREGISTERED}, RAKEZ licence 47034892`,
    "Figentra Technologies LLC-FZ",
    "Figentra Technologies LLC (FZ)",
    "Figentra Technologies FZE",
    "VUNE3340, Compass Building, Al Hulaila",
    "a free zone company",
    "registered in Ras Al Khaimah",
  ])
    assert.deepEqual(violations(bad, LEGAL, path), [1], bad);
  // Outside the history folders the quote fails: living documents name the registered company.
  for (const p of [
    "apps/academorix/docs/src/internal/product/stackra-and-brand-engine-recommendation.md",
    "apps/academorix/docs/src/internal/policies/legal/company-facts.md",
    "apps/academorix/docs/src/internal/runbooks/mobile-release.md",
  ])
    assert.deepEqual(violations(`copyright ${UNREGISTERED}`, LEGAL, p), [1], p);
});

test("the two living documents name the company by its registered name", () => {
  for (const p of [
    "apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md",
    "apps/academorix/docs/src/internal/product/stackra-and-brand-engine-recommendation.md",
  ]) {
    const text = readFileSync(resolve(ROOT, p), "utf8");
    assert.ok(text.includes(COMPANY_NAME), p);
    assert.equal(/Figentra\s+Technologies\s+LLC\b/i.test(text), false, p);
  }
});

test("a name split over two lines is read as one line", () => {
  const path = "apps/academorix/landing/src/functions/marketing/x.ts";
  // Must fail: the unregistered form (and other forms) split between two lines.
  for (const [text, want] of [
    ["Academorix is a brand of Figentra\nTechnologies LLC, United Arab Emirates.", [1]],
    ["Academorix is a brand of Figentra   \n   Technologies LLC.", [1]],
    ["© 2026 Figentra\r\nTechnologies LLC.", [1]],
    ["© 2026 FIGENTRA\nTECHNOLOGIES LLC.", [1]],
    ["intro\nAcademorix is a brand of Figentra\nTechnologies, a UAE company.", [2]],
    ["a free\nzone company", [1]],
    ["registered in Ras Al\nKhaimah", [1]],
  ])
    assert.deepEqual(violations(text, LEGAL, path), want, JSON.stringify(text));
  // A split company form fails even where the emirate is allowed (legal text, dictionaries).
  assert.deepEqual(
    violations("brand of Figentra\nTechnologies LLC", LEGAL, `${SERVED}/terms.en.md`),
    [1],
  );
  assert.deepEqual(
    violations(
      '  "x": "brand of Figentra\n  Technologies LLC",',
      LEGAL,
      "apps/academorix/landing/public/i18n/de.json",
    ),
    [1],
  );
  // A line that breaks the rule alone is reported once, on its own line (not again as a join).
  assert.deepEqual(violations(`${UNREGISTERED}\nnext`, LEGAL, path), [1]);
  assert.deepEqual(violations(`first\n${UNREGISTERED}`, LEGAL, path), [2]);
  // ... and in a comment, where the next line starts with its comment or quote marker.
  for (const text of [
    "/**\n * Academorix is a brand of Figentra\n * Technologies LLC.\n */",
    "// brand of Figentra\n// Technologies LLC",
    "# brand of Figentra\n# Technologies LLC",
    "> brand of Figentra\n> Technologies LLC",
  ])
    assert.equal(violations(text, LEGAL, path).length, 1, JSON.stringify(text));
  // Must pass: the registered name split over two lines, at either word.
  for (const text of [
    " * the processor is Figentra Technologies\n * FZ-LLC, the controller the academy",
    "Academorix is a brand of Figentra\nTechnologies FZ-LLC, United Arab Emirates.",
    "Academorix is a brand of Figentra Technologies\nFZ-LLC, United Arab Emirates.",
    "© 2026 Figentra  \n  Technologies   FZ-LLC. All rights reserved.",
    "Figentra Technologies\r\nFZ-LLC",
  ])
    assert.deepEqual(violations(text, LEGAL, path), [], JSON.stringify(text));
  // ... and a neighbour that breaks the rule itself is still reported. (The base also reported the
  // first line here; b22 reads a line with its neighbours and clears the registered name split over
  // two lines, so only the line holding the other form fails: the file still fails.)
  assert.deepEqual(
    violations("Figentra Technologies\nFZ-LLC and Renamed Holdings FZ-LLC", LEGAL, path),
    [2],
  );
  // In a history folder a split quote of the unregistered name is history, like a whole one.
  assert.deepEqual(
    violations(
      "the site said Figentra\nTechnologies LLC until 28 Nov",
      LEGAL,
      "docs/history/reviews/x.md",
    ),
    [],
  );
  assert.deepEqual(
    violations("registered with\nRAKEZ, licence 47034892", LEGAL, "docs/history/reviews/x.md"),
    [2],
  );
});

test("ACA-2547: the rule's name is the company facts' name, built at the one switch point", async () => {
  const facts = await import("../../../../../packages/academorix/domain/src/core/company-facts.ts");
  assert.equal(facts.COMPANY_FACTS.legalName, COMPANY_NAME);
  assert.equal(facts.COMPANY_FACTS.legalName, `Figentra Technologies ${facts.LEGAL_FORM}`);
  const source = readFileSync(resolve(ROOT, SWITCH_POINT), "utf8");
  assert.match(source, /^export const LEGAL_FORM = "FZ-LLC";$/m);
  // b22 builds the name once as LEGAL_NAME (the base's `legalName: \`… ${LEGAL_FORM}\`` line is
  // b22's `legalName: LEGAL_NAME,`).
  assert.match(source, /^ {2}legalName: LEGAL_NAME,$/m);
  // The switch point is clean as committed; written out with the unregistered form, it fails.
  assert.deepEqual(violations(source, LEGAL, SWITCH_POINT), []);
  const planted = source.replace("legalName: LEGAL_NAME,", `legalName: "${UNREGISTERED}",`);
  assert.notEqual(planted, source);
  assert.equal(violations(planted, LEGAL, SWITCH_POINT).length, 1);
});

test("ACA-2547: served copy passes with the legal name and fails with the unregistered one", () => {
  for (const path of [
    "apps/academorix/landing/src/constants/marketing/content/docs/land/company.constant.ts",
    "apps/academorix/landing/src/constants/marketing/content/ar/site.constant.ts",
    "apps/academorix/landing/src/constants/marketing/content/ru/site.constant.ts",
    "apps/academorix/landing/public/i18n/de.json",
    "apps/academorix/landing/public/i18n/ar.json",
    "apps/academorix/mobile/store.config.json",
    "LICENSE",
    `${SERVED}/terms.en.md`,
    `${SERVED}/privacy.ar.md`,
  ]) {
    const text = readFileSync(resolve(ROOT, path), "utf8");
    assert.ok(text.includes(COMPANY_NAME), `${path} names ${COMPANY_NAME}`);
    assert.deepEqual(violations(text, LEGAL, path), [], `${path} as committed`);
    // Must fail: every name written as the unregistered form.
    const planted = text.replaceAll(COMPANY_NAME, UNREGISTERED);
    assert.ok(violations(planted, LEGAL, path).length >= 1, `${path} with the unregistered form`);
  }
  // Must fail: licence details next to the legal name, wherever they are written.
  for (const detail of [
    "RAKEZ",
    "licence 47034892",
    "registration 0000004092655",
    "VUNE3340",
    "Compass Building",
    "Al Hulaila Industrial Zone",
    "a free zone company licensed by the authority",
  ])
    assert.deepEqual(
      violations(
        `  body: "${COMPANY_NAME}, ${detail}.",`,
        LEGAL,
        "apps/academorix/landing/src/functions/marketing/x.ts",
      ),
      [1],
      detail,
    );
  // Must pass: the footer's two lines and the brand line, in English and Arabic.
  for (const line of [
    `  copyright: "© {year} ${COMPANY_NAME}. All rights reserved.",`,
    `  legalNotice: "Academorix is a brand of ${COMPANY_NAME}, United Arab Emirates.",`,
    `  "x": "Academorix علامة تجارية لشركة ${COMPANY_NAME}، الإمارات العربية المتحدة.",`,
  ])
    assert.deepEqual(
      violations(line, LEGAL, "apps/academorix/landing/src/functions/marketing/x.ts"),
      [],
      line,
    );
});

/**
 * The legal text v2.2 (Legal Framework v2.2): its nine sources and the module built from them, as
 * its generator names them (`packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs`).
 */
const V22 =
  await import("../../../../../packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs");
const V22_SERVED = [...V22.SLUGS.map((s) => join(V22.SRC, `${s}.en.md`)), V22.OUT].map((p) =>
  relative(ROOT, p),
);

test("legal v2.2: the served texts refuse the unregistered name and the former licence, authority and address", () => {
  const former = [
    UNREGISTERED_NAME,
    "a free zone company registered with RAKEZ",
    "licence number 47034892",
    "VUNE3340, Compass Building, Al Hulaila",
  ];
  assert.equal(V22_SERVED.length, 10);
  for (const path of V22_SERVED) {
    const text = readFileSync(resolve(ROOT, path), "utf8");
    assert.deepEqual(violations(text, LEGAL, path), [], `${path} as committed`);
    // The texts never type the company's name ({{company}} is filled from COMPANY_FACTS) and hold
    // no licence detail.
    for (const f of ["Figentra Technologies", "RAKEZ", "47034892", "Al Hulaila"])
      assert.equal(text.includes(f), false, `${path}: ${f}`);
    // A planted line naming any of them fails, even where the courts' emirate may stand.
    const n = text.split("\n").length + 1;
    for (const bad of former)
      assert.deepEqual(violations(`${text}\n${bad}`, LEGAL, path), [n], `${path}: ${bad}`);
    assert.deepEqual(
      violations(`${text}\n${COMPANY_NAME}, licence 47034892, RAKEZ`, LEGAL, path),
      [n],
      `${path}: a licence line after the name`,
    );
  }
});

test("the v2.2 approval record has no entry: it is kept in the private legal store, not the repository", () => {
  // CTO ruling, 28 Nov 2026 (FIG-88, option b): the signed record left the repository, so no list
  // of the rule names it, and its former path is held to the rule in full like any other.
  for (const list of [ALLOWLIST, EXEMPT, HISTORY, PLACE_ONLY, EMIRATE_ONLY])
    assert.deepEqual(
      Object.keys(list).filter((k) => /approval/i.test(k)),
      [],
    );
  const former = `${COMPANY_NAME}, RAKEZ Services Licence No. 47034892, Al Hulaila`;
  for (const other of [
    "apps/academorix/docs/src/internal/policies/legal/v2.2/approval-record.html",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/approval-record-copy.html",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/approval-record.html.bak",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/approval-record.htm",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/privacy.en.md",
    "apps/academorix/docs/src/internal/policies/legal/v2.2/",
    "apps/academorix/docs/src/internal/policies/legal/v2.3/approval-record.html",
    "apps/academorix/landing/public/approval-record.html",
  ]) {
    assert.equal(isAllowlisted(other), false, other);
    assert.equal(isHistory(other), false, other);
    assert.equal(isEmirateOnly(other), false, other);
    assert.deepEqual(violations(former, LEGAL, other), [1], other);
  }
});

test("legal v2.2: the courts' emirate (decision 24) only in Academy Terms 20 and its module", () => {
  const [terms, module] = [V22_SERVED[0], V22_SERVED.at(-1)];
  assert.match(terms, /\/terms\.en\.md$/);
  assert.equal(isEmirateOnly(terms), true);
  assert.equal(isEmirateOnly(module), true);
  assert.equal(isAllowlisted(terms), false);
  // Every other v2.2 text and its notes are held to the rule in full (no emirate entry).
  for (const path of [
    ...V22_SERVED.slice(1, -1),
    ...["CHANGES.md", "README.md"].map((f) => join(dirname(terms), f)),
  ])
    assert.equal(isEmirateOnly(path), false, path);
  const courts = "Competent courts of Ras Al Khaimah have jurisdiction for B2B disputes.";
  assert.deepEqual(violations(courts, LEGAL, terms), []);
  assert.deepEqual(violations(courts, LEGAL, module), []);
  assert.deepEqual(violations(courts, LEGAL, V22_SERVED[1]), [1]);
  // The emirate entry never lets a company form or a licence detail through.
  for (const bad of [`${UNREGISTERED_NAME}, Ras Al Khaimah`, "RAKEZ licence 47034892, Al Hulaila"])
    assert.deepEqual(violations(bad, LEGAL, terms), [1], bad);
  // Served as one sentence, in terms 20 only.
  const text = readFileSync(resolve(ROOT, terms), "utf8");
  assert.equal(text.split("\n").filter((l) => EMIRATE.test(l)).length, 1);
});

test("served legal fields never come from the CMS: each is built from the company facts", () => {
  assert.deepEqual(Object.keys(CODE_ONLY_FIELDS), [
    "siteSettings.footer.copyright",
    "siteSettings.footer.legalNotice",
    "siteSettings.legalEntity.legalName",
  ]);
  const web = (p) => readFileSync(resolve(ROOT, "apps/academorix/landing", p), "utf8");
  // The footer's two legal lines: the loader's one way out goes through withLegalFooter, which
  // overwrites both fields with the snapshot's (built from LEGAL_ENTITY, never typed).
  const index = web("src/constants/marketing/content/index.ts");
  const start = index.indexOf("async function readSiteSettings(");
  const body = index.slice(start, index.indexOf("\n}\n", start));
  assert.deepEqual(body.match(/\breturn\b[^;]*;/gs), [
    "return localizeHrefs(withLegalFooter(settings, await draft(LOCAL_SITE_SETTINGS, locale)), locale);",
  ]);
  assert.match(
    web("src/functions/marketing/legal-footer.function.ts"),
    /LEGAL_FOOTER_FIELDS = \["copyright", "legalNotice"\] as const/,
  );
  const site = web("src/constants/marketing/content/docs/site.constant.ts");
  assert.match(site, /copyright: `© \{year\} \$\{LEGAL_ENTITY\.legalName\}/);
  assert.match(site, /legalNotice: `Academorix is a brand of \$\{LEGAL_ENTITY\.legalName\}/);
  // The Organization's legal name: legalEntityOf reads the facts, and seo.ts passes no name.
  assert.match(
    web("src/functions/marketing/site.function.ts"),
    /return \{\n\s+legalName: facts\.legalName,/,
  );
  const call =
    web("src/functions/marketing/seo.function.ts").match(/legalEntityOf\(\{[^}]*\}\)/s)?.[0] ?? "";
  assert.ok(call.length > 0, "organizationLd calls legalEntityOf");
  assert.equal(/legalName:/.test(call), false, call);
  // A dataset document holding a former form in any of these fields is still a violation for the
  // seed's --check (so the content team corrects it), even though the site never serves it.
  const stale = {
    _type: "siteSettings",
    _id: "siteSettings-ar",
    footer: { copyright: `© {year} ${UNREGISTERED_NAME}.`, legalNotice: "RAKEZ 47034892" },
    legalEntity: { legalName: UNREGISTERED_NAME },
  };
  assert.equal(documentViolations(stale, LEGAL).length, 3);
});

test("English content reads the company name from LEGAL_ENTITY, never types it", () => {
  const DOCS = "apps/academorix/landing/src/constants/marketing/content/docs/";
  assert.deepEqual(Object.keys(TYPED_NAME_SOURCES), [`${DOCS}legal-v1.generated.ts`]);
  const comment = (line) => /^\s*(\*|\/\*|\/\/)/.test(line);
  const typed = scopeFiles()
    .filter((f) => f.startsWith(DOCS) && f.endsWith(".ts") && !(f in TYPED_NAME_SOURCES))
    .flatMap((f) =>
      readFileSync(resolve(ROOT, f), "utf8")
        .split("\n")
        .flatMap((line, i) =>
          !comment(line) && line.includes(COMPANY_NAME) ? [`${f}:${i + 1}`] : [],
        ),
    );
  assert.deepEqual(typed, []);
  // Planted: a typed name in a page's copy fails.
  const planted = `      body: "Academorix is a brand of ${COMPANY_NAME}.",`;
  assert.equal(!comment(planted) && planted.includes(COMPANY_NAME), true);
  // The pages that name it build the sentence from LEGAL_ENTITY.
  for (const f of [
    "about.constant.ts",
    "land/company.constant.ts",
    "land/pricing.constant.ts",
    "land/trust.constant.ts",
  ])
    assert.match(readFileSync(resolve(ROOT, DOCS, f), "utf8"), /\$\{LEGAL_ENTITY\.legalName\}/, f);
});

test(`the repository names the company only as ${COMPANY_NAME}`, () => {
  const files = scopeFiles().filter((f) => TEXT.test(f.split("/").pop()) && !isAllowlisted(f));
  assert.ok(files.length > 5000, `read ${files.length} files`);
  const found = files.flatMap((f) => {
    const p = resolve(ROOT, f);
    if (!existsSync(p)) return [];
    return violations(readFileSync(p, "utf8"), LEGAL, f).map((n) => `${f}:${n}`);
  });
  assert.deepEqual(found, []);
});

test(`the change set names the company only as ${COMPANY_NAME}`, (t) => {
  if (!existsSync(CHANGE_SET)) return t.skip("not written (run the Studio seed)");
  const text = readFileSync(CHANGE_SET, "utf8");
  assert.ok(text.includes(COMPANY_NAME));
  const docs = text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const found = docs.flatMap((doc) =>
    documentViolations(doc, LEGAL).map((s) => `${doc._id}: ${s.slice(0, 80)}`),
  );
  assert.deepEqual(found, []);
  // The /legal hub in every language: its cards (what /llms.txt reads) name no former form.
  const hubs = docs.filter((d) => /^page-legal(-[a-z-]+)?$/.test(d._id));
  assert.equal(hubs.length, 15, hubs.map((d) => d._id).join(", "));
  for (const hub of hubs) {
    const cards = hub.sections
      .filter((s) => s._type === "linkGrid")
      .flatMap((s) => s.items)
      .filter((i) => /\/legal\/(terms|privacy|dpa)$/.test(i.href));
    assert.equal(cards.length, 3, hub._id);
    for (const c of cards) assert.doesNotMatch(c.body, FORBIDDEN, `${hub._id}: ${c.body}`);
  }
});

/*
 * The footer's legal lines are served from code on every page and in every language (ACA-2113). A
 * `next build` reads the Sanity `siteSettings` documents, and those still held the former footer
 * (the former licence's authority, licence number and registered address), which won over the
 * snapshot's lines built from COMPANY_FACTS. The settings loader now always puts the snapshot's
 * `footer.copyright` and `footer.legalNotice`, drafted into the page's language, over the dataset's
 * (`withLegalFooter`, `src/functions/marketing/legal-footer.function.ts`).
 */
const C = "../../src/constants/marketing/content";
const { LEGAL_FOOTER_FIELDS, withLegalFooter } =
  await import("../../src/functions/marketing/legal-footer.function.ts");
const { LOCAL_SITE_SETTINGS } = await import(`${C}/local.constant.ts`);
const { translate } = await import(`${C}/translate.constant.ts`);
const { COMPANY_FACTS } = await import("@academorix/domain/company-facts");

/** Every language's dictionary as the loader reads it (`public/i18n/<locale>.json`); English has none. */
const FOOTER_LOCALES = [
  ["en", null],
  ...readdirSync(I18N)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const { strings = {}, marks = {} } = JSON.parse(readFileSync(resolve(I18N, f), "utf8"));
      return [f.replace(/\.json$/, ""), { strings, marks }];
    }),
];

/**
 * The footer a stale dataset document holds: another form of the name (the unregistered one) and the
 * former licence, its authority and address.
 */
const STALE = {
  copyright: `© {year} ${UNREGISTERED_NAME}. All rights reserved.`,
  legalNotice:
    "Academorix is a brand of Figentra Technologies FZ-LLC, a free zone company licensed by the Ras Al Khaimah Economic Zone Authority (RAKEZ), Services Licence No. 47034892. Registered address: VUNE3340, Compass Building – Al Hulaila, Ras Al Khaimah, United Arab Emirates.",
};
const STALE_AR = {
  copyright: "© {year} فيجينترا تكنولوجيز ش.م.ح-ذ.م.م. جميع الحقوق محفوظة.",
  legalNotice:
    "Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC (رخصة راكز رقم 47034892)، رأس الخيمة، الإمارات.",
};

/** The snapshot's settings in a language, as the loader drafts them. */
const drafted = (dict) => (dict ? translate(LOCAL_SITE_SETTINGS, dict).value : LOCAL_SITE_SETTINGS);

test("the stale footer is what the company-name rule refuses", () => {
  for (const s of [...Object.values(STALE), ...Object.values(STALE_AR)])
    assert.match(s, FORBIDDEN, s);
  const doc = { _type: "siteSettings", _id: "siteSettings-en", footer: STALE };
  assert.equal(documentViolations(doc, new Set()).length, 2);
});

test("15 languages: a dataset footer naming the former company is replaced by the code's lines", () => {
  assert.equal(FOOTER_LOCALES.length, 15, FOOTER_LOCALES.map(([l]) => l).join(", "));
  for (const [locale, dict] of FOOTER_LOCALES) {
    const local = drafted(dict);
    for (const stale of [STALE, STALE_AR]) {
      const dataset = {
        ...local,
        footer: { ...local.footer, ...stale, tagline: "The dataset's own tagline" },
      };
      const served = withLegalFooter(dataset, local);
      for (const field of LEGAL_FOOTER_FIELDS) {
        assert.equal(served.footer[field], local.footer[field], `${locale}: ${field}`);
        assert.doesNotMatch(served.footer[field], FORBIDDEN, `${locale}: ${field}`);
        assert.ok(served.footer[field].includes(COMPANY_NAME), `${locale}: ${field}`);
      }
      // Only the two legal lines: the rest of the dataset's footer and settings stand.
      assert.equal(served.footer.tagline, "The dataset's own tagline", locale);
      assert.equal(served.footer.motto, local.footer.motto, locale);
      assert.equal(served.chrome, dataset.chrome, locale);
      // The dataset's object is not changed in place.
      assert.equal(dataset.footer.copyright, stale.copyright, locale);
    }
  }
});

test("the copyright names the registered name in Latin letters in en, ar and ru", () => {
  // English reads exactly the English line; Arabic and Russian read their dictionary's translation
  // of it, which keeps the legal name in Latin letters (owner, 28 Nov 2026, ACA-2547).
  const line = `© {year} ${COMPANY_NAME}. All rights reserved.`;
  for (const [locale, dict] of FOOTER_LOCALES.filter(([l]) => ["en", "ar", "ru"].includes(l))) {
    const served = withLegalFooter({ footer: STALE_AR }, drafted(dict)).footer.copyright;
    assert.equal(served, dict ? dict.strings[line] : line, locale);
    assert.ok(served.startsWith(`© {year} ${COMPANY_NAME}. `), `${locale}: ${served}`);
    assert.doesNotMatch(served, FORBIDDEN, locale);
  }
});

test("the code's lines come from COMPANY_FACTS, never a typed name", () => {
  assert.equal(COMPANY_FACTS.legalName, COMPANY_NAME);
  const { copyright, legalNotice } = LOCAL_SITE_SETTINGS.footer;
  assert.equal(copyright, `© {year} ${COMPANY_FACTS.legalName}. All rights reserved.`);
  assert.equal(
    legalNotice,
    `Academorix is a brand of ${COMPANY_FACTS.legalName}, United Arab Emirates.`,
  );
  const src = readFileSync(
    resolve(
      ROOT,
      "apps",
      "academorix",
      "landing",
      "src",
      "constants",
      "marketing",
      "content",
      "docs",
      "site.constant.ts",
    ),
    "utf8",
  );
  assert.match(
    src,
    /copyright: `© \{year\} \$\{LEGAL_ENTITY\.legalName\}\. All rights reserved\.`/,
  );
  assert.match(src, /legalNotice: `Academorix is a brand of \$\{LEGAL_ENTITY\.legalName\}, /);
  assert.equal(src.includes("Figentra"), false, "docs/site.ts types no company name");
});

test("the settings loader always serves the code's legal lines over the dataset's", () => {
  assert.deepEqual([...LEGAL_FOOTER_FIELDS], ["copyright", "legalNotice"]);
  const index = readFileSync(
    resolve(
      ROOT,
      "apps",
      "academorix",
      "landing",
      "src",
      "constants",
      "marketing",
      "content",
      "index.ts",
    ),
    "utf8",
  );
  const start = index.indexOf("async function readSiteSettings(");
  assert.ok(start > 0, "readSiteSettings was not found");
  const body = index.slice(start, index.indexOf("\n}\n", start));
  // One way out of the dataset path, and it goes through withLegalFooter (not only as a default).
  const returns = body.match(/\breturn\b[^;]*;/gs) ?? [];
  assert.deepEqual(returns, [
    "return localizeHrefs(withLegalFooter(settings, await draft(LOCAL_SITE_SETTINGS, locale)), locale);",
  ]);
  assert.equal(/if \([^)]*\)\s*settings\s*=\s*withLegalFooter/.test(body), false);
});

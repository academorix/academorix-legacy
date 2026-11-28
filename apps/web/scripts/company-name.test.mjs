/**
 * Guardrail (ACA-2113; flipped by the owner's ruling of 28 Nov 2026, ACA-2547, logged on FIG-88):
 * the company is "Figentra Technologies FZ-LLC", its only registered entity (`@academorix/domain`
 * `COMPANY_FACTS`, whose `LEGAL_FORM` is the one switch point). No file we ship, and no document
 * of the Sanity change set, names it another way (the unregistered "… LLC" form, "… FZE",
 * "… FZ LLC", "… L.L.C.") or prints the licence details (its authority, numbers, registered
 * address, emirate or "free zone company licensed by"). The rule, its scope and its allowlist live
 * in `company-name-rule.mjs` (the Studio seed's `--check` uses the same):
 *
 *   1. every tracked text file (shell, Python and Go scripts included, ACA-2174) of every app,
 *      every package, the services, docs, .github, LICENSE, README.md, AGENTS.md and
 *      REMAINING-TASKS.md;
 *   2. `apps/studio/seed/change-legal-v1.ndjson` when the seed has written it (it is not committed).
 *
 * The served legal text (v1.0.1, ACA-2547) follows the rule too: it holds no company form. Its
 * governing law (the Emirate of Ras Al Khaimah, counsel's choice, ACA-2138) is the one thing that
 * may still match, by path and by exact string only, and never next to a company form: see
 * `EMIRATE_ONLY`, `LEGAL_TEXT_PATHS` and `isLegalTextDocument`. Dated evidence is exempt by exact
 * path only (`HISTORY_EXEMPT`, CTO ruling on FIG-88): those three paths and the rule's own two files
 * (`RULE_FILES`, which hold the patterns) are the only files not read. The history folders
 * (`HISTORY_SCOPE`) may quote the unregistered name and nothing else. The place files
 * (`PLACES_ONLY`: a city list, customers' free zones) are read, and may name a free zone or the
 * emirate, never a form of the name or a licence detail. A form split over two lines is caught too.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import "../../../tools/scripts/ts-resolve.mjs";

import {
  COMPANY_FORMS,
  COMPANY_NAME,
  EMIRATE,
  EMIRATE_ONLY,
  FORBIDDEN,
  HISTORY_EXEMPT,
  HISTORY_SCOPE,
  LEGAL_TEXT_PATHS,
  LICENCE_DETAILS,
  NAME_OR_LICENCE,
  PLACES_ONLY,
  RULE_FILES,
  SCOPE,
  TEXT,
  documentViolations,
  holdsLegalText,
  isAllowlisted,
  isEmirateOnly,
  isHistory,
  isHistoryExempt,
  isLegalTextDocument,
  isLegalTranslation,
  isPlacesOnly,
  legalTextStrings,
  stripHistory,
  violations,
} from "./company-name-rule.mjs";

const { COMPANY_FACTS, LEGAL_FORM } = await import("@academorix/domain/company-facts");

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** The unregistered form (ACA-2547): no such company exists until the LLC conversion. */
const UNREGISTERED = "Figentra Technologies LLC";
/** The served legal text (v1.0.1) and the frozen one production served (v1.0, exempt). */
const SERVED = "docs/legal/v1.0.1";
const FROZEN = "docs/legal/v1.0";
/** The switch point of the name (`LEGAL_FORM`). */
const SWITCH_POINT = "packages/academorix/domain/src/company-facts.ts";
const CHANGE_SET = resolve(ROOT, "apps/studio/seed/change-legal-v1.ndjson");
const I18N = resolve(ROOT, "apps/web/public/i18n");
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

test("the pattern tells the company's name from the other forms and licence details", () => {
  for (const bad of [
    // The unregistered form (ACA-2547), however it is written.
    UNREGISTERED,
    "FIGENTRA TECHNOLOGIES LLC",
    "figentra technologies llc",
    `© 2026 ${UNREGISTERED}. All rights reserved.`,
    `Academorix is a brand of ${UNREGISTERED}, United Arab Emirates.`,
    `${UNREGISTERED}-এর`,
    "Figentra Technologies L.L.C.",
    "Figentra Technologies FZE",
    "Figentra Technologies",
    "Figentra Technologies FZ-LLCX",
    "Figentra Technologies FZ LLC",
    "Figentra Technologies FZLLC",
    "Figentra Technologies LLC-FZ",
    "Figentra Technologies LLC (FZ)",
    "a free zone company registered with RAKEZ",
    "registered with rakez",
    "registered in the RAK free zone",
    "licensed in a free zone",
    "a Free-Zone company",
    "licence 47034892",
    "registration 0000004092655",
    "VUNE3340, Compass Building, Al Hulaila",
    `${COMPANY_NAME}, a free zone company licensed by the authority`,
    `${COMPANY_NAME}, licence 47034892`,
    `${COMPANY_NAME} (RAKEZ)`,
    `${COMPANY_NAME}, Compass Building`,
    "Renamed Holdings FZ-LLC",
    "Academorix FZ-LLC",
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
    "Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، الإمارات العربية المتحدة.",
    // The switch point: the legal form alone in a string, and the name built from it.
    'export const LEGAL_FORM = "FZ-LLC";',
    "  legalName: `Figentra Technologies ${LEGAL_FORM}`,",
    " * LLC conversion pending (ACA-2113); switch when the new licence is issued.",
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
    "apps/web/public/i18n/de.json",
    "apps/web/lib/marketing/content/ru/legal.ts",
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
    violations(`    ${JSON.stringify(part)}: "x",`, LEGAL, "apps/web/public/i18n/de.json"),
    [1],
  );
  // The exemption is the emirate only: a company form in the translation of a v1.0 sentence fails.
  for (const bad of [UNREGISTERED, "RAKEZ licence 47034892", "a free zone company"])
    assert.deepEqual(
      violations(
        `    ${JSON.stringify(V1_SENTENCE)}: ${JSON.stringify(`${bad} ${COMPANY_NAME}`)},`,
        LEGAL,
        "apps/web/public/i18n/de.json",
      ),
      [1],
      bad,
    );
  assert.deepEqual(
    violations(
      `  "Academorix is a brand of ${UNREGISTERED}.": "x",`,
      LEGAL,
      "apps/web/public/i18n/de.json",
    ),
    [1],
  );
});

test("a v1.0 sentence outside the legal text paths fails", () => {
  // How finding 1 got through: a hub card (or any page) reusing a v1.0 summary.
  for (const path of [
    "apps/web/lib/marketing/content/docs/pages.ts",
    "apps/web/lib/marketing/content/docs/land/library.ts",
    "apps/web/lib/marketing/facts.ts",
    "apps/console/src/pages/legal.tsx",
    undefined,
  ]) {
    assert.equal(holdsLegalText(path), false, String(path));
    assert.deepEqual(violations(`  body: ${JSON.stringify(V1_SENTENCE)},`, LEGAL, path), [1]);
    assert.deepEqual(violations(`  ${JSON.stringify(V1_SENTENCE)}: "x",`, LEGAL, path), [1]);
  }
});

test("planted regression: a 'Registered in' row naming the former emirate in about.ts fails", () => {
  const path = "apps/web/lib/marketing/content/docs/about.ts";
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
    { legalName: UNREGISTERED, addressCountry: "AE" },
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
    const legal = new Set([...LEGAL, `${UNREGISTERED} runs Academorix, in Ras Al Khaimah.`]);
    const former = { ...doc, summary: `${UNREGISTERED} runs Academorix, in Ras Al Khaimah.` };
    assert.equal(documentViolations(former, legal).length, 1, _id);
  }
  // The draft documents (cookies, delete account) are held to the rule in full.
  const cookies = { _type: "legal", _id: "legal-cookies", summary: V1_SENTENCE };
  assert.equal(isLegalTextDocument(cookies), false);
  assert.equal(documentViolations(cookies, LEGAL).length, 1);
});

test("the served legal text holds no company form: only its governing-law emirate is left", () => {
  assert.ok(LEGAL.size > 500, "the legal modules are read");
  const formed = [...LEGAL].filter((s) => COMPANY_FORMS.test(s));
  assert.deepEqual(formed, [], "a served legal string names a former company form");
  const mentionsCompany = [...LEGAL].filter((s) => s.includes(COMPANY_NAME));
  assert.ok(mentionsCompany.length >= 10, `the text names ${COMPANY_NAME}`);
  // Its sources, in both languages, hold no company form on any line (the emirate may stay).
  for (const f of readdirSync(resolve(ROOT, SERVED)).filter((n) => n.endsWith(".md"))) {
    const text = readFileSync(resolve(ROOT, SERVED, f), "utf8");
    assert.deepEqual(violations(text, LEGAL, `${SERVED}/${f}`), [], f);
    assert.equal(text.includes(UNREGISTERED), false, f);
    assert.ok(text.includes(COMPANY_NAME), f);
  }
  // A planted company form in a legal source fails, where the emirate alone does not.
  const terms = readFileSync(resolve(ROOT, SERVED, "terms.en.md"), "utf8");
  const planted = terms.replace(COMPANY_NAME, UNREGISTERED);
  assert.notEqual(planted, terms);
  assert.equal(violations(planted, LEGAL, `${SERVED}/terms.en.md`).length >= 1, true);
  assert.deepEqual(
    violations("the courts of the Emirate of Ras Al Khaimah", LEGAL, `${SERVED}/terms.en.md`),
    [],
  );
});

test("the frozen v1.0 texts are exempt evidence and hold no licence number, authority or address", () => {
  // What production served and academies accepted: never edited, so never read by the rule.
  for (const f of readdirSync(resolve(ROOT, FROZEN))) {
    assert.equal(isAllowlisted(`${FROZEN}/${f}`), true, f);
    assert.equal(isHistoryExempt(`${FROZEN}/${f}`), true, f);
  }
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
  assert.deepEqual(Object.keys(HISTORY_EXEMPT), [
    "docs/runbooks/owner-decisions-2026-11-10.md",
    "docs/legal/review-pack-aca-2326.md",
    "docs/legal/v1.0/",
  ]);
  assert.deepEqual(Object.keys(HISTORY_SCOPE), ["docs/reviews/", "docs/history/"]);
  for (const [path, reason] of [
    ...Object.entries(HISTORY_EXEMPT),
    ...Object.entries(HISTORY_SCOPE),
  ]) {
    assert.ok(reason.length > 20, path);
    assert.equal(reason.includes("\n"), false, `${path}: one line`);
  }
  // The place files (a city list, customers' free zones) are exact files, no folder and no legal
  // text, and they are READ: never skipped whole like the dated evidence (see the next tests).
  for (const path of Object.keys(PLACES_ONLY)) {
    assert.equal(path.endsWith("/"), false, path);
    assert.equal(/^docs\/legal\/v\d/.test(path), false, path);
    assert.equal(isAllowlisted(path), false, path);
  }
  // Exact: a sibling of an exempt file, or the served v1.0.1 folder, is read in full.
  assert.equal(isHistoryExempt("docs/runbooks/owner-decisions-2026-11-11.md"), false);
  assert.equal(isHistoryExempt("docs/legal/review-pack-aca-2327.md"), false);
  assert.equal(isHistoryExempt(`${SERVED}/terms.en.md`), false);
  assert.equal(isAllowlisted(`${SERVED}/CHANGES.md`), false);
  assert.equal(isAllowlisted("docs/runbooks/mobile-release.md"), false);
  assert.equal(isHistory("docs/reviews/testimonials/README.md"), true);
  assert.equal(isHistory("docs/history/MOBILE-UI-AUDIT.md"), true);
  assert.equal(isHistory("docs/plans/stackra-and-brand-engine-recommendation.md"), false);
  assert.equal(isHistory("docs/adr/0006-research-pay-go-live-checks.md"), false);
});

test("only the dated evidence and the rule's own two files are skipped whole", () => {
  // CTO ruling on FIG-88: whole-file skips are the three dated-evidence paths, plus the rule and its
  // test because they hold the patterns. Nothing else, a place file included, is skipped whole.
  assert.deepEqual(Object.keys(RULE_FILES), [
    "apps/web/scripts/company-name-rule.mjs",
    "apps/web/scripts/company-name.test.mjs",
  ]);
  for (const path of Object.keys(RULE_FILES))
    assert.ok(existsSync(resolve(ROOT, path)), `${path} exists`);
  const skipped = scopeFiles().filter((f) => isAllowlisted(f));
  for (const f of skipped)
    assert.ok(
      Object.keys(HISTORY_EXEMPT).some((p) => (p.endsWith("/") ? f.startsWith(p) : f === p)) ||
        Object.hasOwn(RULE_FILES, f),
      `${f} is skipped whole but is neither dated evidence nor the rule`,
    );
  for (const path of [
    "docs/runbooks/owner-decisions-2026-11-10.md",
    "docs/legal/review-pack-aca-2326.md",
    ...Object.keys(RULE_FILES),
  ])
    assert.ok(skipped.includes(path), `${path} is skipped`);
  assert.ok(
    skipped.some((f) => f.startsWith("docs/legal/v1.0/")),
    "the frozen v1.0 texts are skipped",
  );
  // Every place file is in the repository scan and is read.
  const scanned = scopeFiles().filter((f) => TEXT.test(f.split("/").pop()) && !isAllowlisted(f));
  for (const path of Object.keys(PLACES_ONLY)) {
    assert.ok(scanned.includes(path), `${path} is read by the repository scan`);
    assert.equal(isPlacesOnly(path), true, path);
  }
  // A place file is never also legal text: the emirate exception there is its own rule.
  for (const path of Object.keys(PLACES_ONLY)) {
    assert.equal(isEmirateOnly(path), false, path);
    assert.equal(holdsLegalText(path), false, path);
  }
});

test("a place file may name a free zone or the emirate, never a form of the name or a licence detail", () => {
  // Must fail, in every place file: a form of the name, or any licence detail.
  for (const path of Object.keys(PLACES_ONLY)) {
    for (const bad of [
      UNREGISTERED,
      `© 2026 ${UNREGISTERED}.`,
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
    // ... split over two lines too.
    assert.deepEqual(violations("a brand of Figentra\nTechnologies LLC", LEGAL, path), [1], path);
    assert.deepEqual(violations("Compass\nBuilding", LEGAL, path), [1], path);
    // Must pass: a third party's free zone and the emirate as a place.
    for (const good of [
      "Verify a customer's company licensed in a UAE free zone (DMCC, JAFZA).",
      "Free-zone licences go to manual review.",
      "Ras Al Khaimah",
      "رأس الخيمة",
      "المنطقة الحرة",
      COMPANY_NAME,
    ])
      assert.deepEqual(violations(good, LEGAL, path), [], `${path}: ${good}`);
  }
  // A place file in a history folder gets the place allowance, not the history one.
  const wordList = "docs/reviews/community-word-lists/make.mjs";
  assert.equal(isHistory(wordList), true);
  assert.deepEqual(violations(`The site said ${UNREGISTERED}.`, LEGAL, wordList), [1]);
  assert.deepEqual(violations(`The site said ${UNREGISTERED}.`, LEGAL, "docs/reviews/x.md"), []);
  assert.match(UNREGISTERED, NAME_OR_LICENCE);
  assert.match("VUNE3340", NAME_OR_LICENCE);
  assert.doesNotMatch("a UAE free zone, Ras Al Khaimah", NAME_OR_LICENCE);
  // Outside a place file the same free-zone sentence fails, as before.
  assert.equal(isPlacesOnly("docs/runbooks/mobile-release.md"), false);
  assert.deepEqual(
    violations("licensed in a UAE free zone", LEGAL, "docs/runbooks/mobile-release.md"),
    [1],
  );
});

test("planted: the old name and licence details in temp copies of place files fail", () => {
  const dir = mkdtempSync(join(tmpdir(), "company-name-"));
  /** A temp copy of `path` with `line` appended: the violations and the appended line's number. */
  const plant = (path, line) => {
    const copy = join(dir, path.replaceAll("/", "__"));
    copyFileSync(resolve(ROOT, path), copy);
    const base = readFileSync(copy, "utf8");
    if (!base.endsWith("\n")) appendFileSync(copy, "\n");
    appendFileSync(copy, `${line}\n`);
    const text = readFileSync(copy, "utf8");
    return { found: violations(text, LEGAL, path), at: text.split("\n").length - 1 };
  };
  try {
    const plants = [
      [
        "docs/adr/0006-research-pay-go-live-checks.md",
        `Payout to ${UNREGISTERED}, RAKEZ licence 47034892.`,
      ],
      ["docs/EAS-REACT-NATIVE-PLAYBOOK.md", `${UNREGISTERED}, Compass Building.`],
      ["packages/academorix/domain/src/cities.ts", `export const OWNER = "${UNREGISTERED}";`],
      ["docs/plans/kyc-phase-0-decisions.md", `Our own licence: ${UNREGISTERED}, VUNE3340.`],
    ];
    for (const [path, line] of plants) {
      assert.equal(isPlacesOnly(path), true, path);
      // The real file is clean as committed.
      assert.deepEqual(
        violations(readFileSync(resolve(ROOT, path), "utf8"), LEGAL, path),
        [],
        path,
      );
      const { found, at } = plant(path, line);
      assert.deepEqual(found, [at], `${path}: ${line}`);
    }
    // Must pass: a third party's free zone appended to a place file.
    const { found } = plant(
      "docs/adr/0006-research-pay-go-live-checks.md",
      "A connected account licensed in a UAE free zone (DMCC, JAFZA) passes the same checks.",
    );
    assert.deepEqual(found, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a history folder may quote the unregistered name, and nothing else of the rule", () => {
  const path = "docs/reviews/example/notes.md";
  assert.deepEqual(violations(`The site said ${UNREGISTERED} until 28 Nov.`, LEGAL, path), []);
  assert.deepEqual(violations(`The site said ${UNREGISTERED.toUpperCase()}.`, LEGAL, path), []);
  assert.equal(stripHistory(`a ${UNREGISTERED} b`).includes("Figentra"), false);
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
    "docs/plans/stackra-and-brand-engine-recommendation.md",
    "docs/legal/company-facts.md",
    "docs/runbooks/mobile-release.md",
  ])
    assert.deepEqual(violations(`copyright ${UNREGISTERED}`, LEGAL, p), [1], p);
});

test("the two living documents name the company by its registered name", () => {
  for (const p of [
    "docs/adr/0006-research-pay-go-live-checks.md",
    "docs/plans/stackra-and-brand-engine-recommendation.md",
  ]) {
    const text = readFileSync(resolve(ROOT, p), "utf8");
    assert.ok(text.includes(COMPANY_NAME), p);
    assert.equal(/Figentra\s+Technologies\s+LLC\b/i.test(text), false, p);
  }
});

test("a name split over two lines is read as one line", () => {
  const path = "apps/web/lib/marketing/x.ts";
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
      "apps/web/public/i18n/de.json",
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
  // ... but a neighbour that breaks the rule itself never clears a line.
  assert.deepEqual(
    violations("Figentra Technologies\nFZ-LLC and Renamed Holdings FZ-LLC", LEGAL, path),
    [1, 2],
  );
  // In a history folder a split quote of the unregistered name is history, like a whole one.
  assert.deepEqual(
    violations("the site said Figentra\nTechnologies LLC until 28 Nov", LEGAL, "docs/reviews/x.md"),
    [],
  );
  assert.deepEqual(
    violations("registered with\nRAKEZ, licence 47034892", LEGAL, "docs/reviews/x.md"),
    [2],
  );
});

test("the allowlists give a reason for every path and keep the served legal text and the pilot agreement in", () => {
  for (const [path, reason] of [
    ...Object.entries(RULE_FILES),
    ...Object.entries(PLACES_ONLY),
    ...Object.entries(EMIRATE_ONLY),
    ...Object.entries(LEGAL_TEXT_PATHS),
  ])
    assert.ok(reason.length > 20, path);
  // The frozen v1.0 folder is exempt evidence; the served v1.0.1 text is read, the emirate allowed.
  assert.equal(isAllowlisted(`${FROZEN}/CHANGES.md`), true);
  assert.equal(isAllowlisted(`${FROZEN}/terms.en.md`), true);
  assert.equal(isAllowlisted(`${SERVED}/terms.en.md`), false);
  assert.equal(isEmirateOnly(`${SERVED}/terms.en.md`), true);
  assert.equal(isEmirateOnly(`${FROZEN}/terms.en.md`), false);
  assert.equal(isAllowlisted("docs/legal/pilot-agreement.md"), false);
  assert.equal(isEmirateOnly("docs/legal/pilot-agreement.md"), true);
  assert.equal(isEmirateOnly("apps/web/lib/marketing/content/docs/legal-v1.generated.ts"), true);
  assert.equal(isEmirateOnly("apps/web/lib/marketing/content/docs/about.ts"), false);
  assert.equal(isAllowlisted("docs/legal/company-facts.md"), false);
  assert.equal(isAllowlisted("apps/web/lib/marketing/content/docs/about.ts"), false);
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

test("the /legal hub's cards and llms.txt name no former form, in all 15 languages", () => {
  const pages = readFileSync(resolve(ROOT, "apps/web/lib/marketing/content/docs/pages.ts"), "utf8");
  const library = readFileSync(
    resolve(ROOT, "apps/web/lib/marketing/content/docs/land/library.ts"),
    "utf8",
  );
  const legal = readFileSync(resolve(ROOT, "apps/web/lib/marketing/content/docs/legal.ts"), "utf8");
  const facts = readFileSync(resolve(ROOT, "apps/web/lib/marketing/facts.ts"), "utf8");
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
  // Every language has the cards, and no translation names a former form.
  const files = readdirSync(I18N).filter((f) => f.endsWith(".json"));
  assert.equal(files.length, 14, "14 dictionaries + English");
  for (const f of files) {
    const { strings } = JSON.parse(readFileSync(resolve(I18N, f), "utf8"));
    for (const s of CARD_SUMMARIES) {
      assert.equal(typeof strings[s], "string", `${f}: ${s}`);
      assert.doesNotMatch(strings[s], FORBIDDEN, `${f}: ${s}`);
    }
  }
});

test("ACA-2174: a translation of a v1.0 sentence names the emirate only where the sentence does", () => {
  assert.ok(V1_PLAIN, "legal text v1.0 has a sentence naming the company and not the emirate");
  assert.ok(V1_SENTENCE);
  const dictionaries = [
    "apps/web/public/i18n/de.json",
    "apps/web/public/i18n/ar.json",
    "apps/web/lib/marketing/content/ar/legal.ts",
    "apps/web/lib/marketing/content/ru/legal.ts",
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
  assert.equal(isLegalTranslation(V1_SENTENCE, `${UNREGISTERED}, Ras Al Khaimah`, LEGAL), false);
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
        "apps/web/public/i18n/ar.json",
      ),
      [1],
      key,
    );
  assert.deepEqual(violations(planted, LEGAL, "apps/web/lib/marketing/content/ar/pages.ts"), [1]);
  assert.deepEqual(violations(planted, LEGAL, `${SERVED}/terms.ar.md`), [1]);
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
    sh: `echo "© 2026 ${UNREGISTERED}"`,
    py: `COMPANY = "${COMPANY_NAME}"  # RAKEZ licence 47034892`,
    go: `const company = "${UNREGISTERED}, Ras Al Khaimah"`,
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

test("ACA-2547: the rule's name is the company facts' name, built at the one switch point", () => {
  assert.equal(COMPANY_FACTS.legalName, COMPANY_NAME);
  assert.equal(COMPANY_FACTS.legalName, `Figentra Technologies ${LEGAL_FORM}`);
  const facts = readFileSync(resolve(ROOT, SWITCH_POINT), "utf8");
  assert.match(facts, /^export const LEGAL_FORM = "FZ-LLC";$/m);
  assert.match(
    facts,
    /LLC conversion pending \(ACA-2113\); switch when the new licence is issued\./,
  );
  assert.match(facts, /^ {2}legalName: `Figentra Technologies \$\{LEGAL_FORM\}`,$/m);
  // The switch point is clean as committed; written out with the unregistered form, it fails.
  assert.deepEqual(violations(facts, LEGAL, SWITCH_POINT), []);
  const planted = facts.replace("`Figentra Technologies ${LEGAL_FORM}`", `"${UNREGISTERED}"`);
  assert.notEqual(planted, facts);
  assert.equal(violations(planted, LEGAL, SWITCH_POINT).length, 1);
});

test("ACA-2547: served copy passes with the legal name and fails with the unregistered one", () => {
  for (const path of [
    "apps/web/lib/marketing/content/docs/land/company.ts",
    "apps/web/lib/marketing/content/ar/site.ts",
    "apps/web/lib/marketing/content/ru/site.ts",
    "apps/web/public/i18n/de.json",
    "apps/web/public/i18n/ar.json",
    "apps/mobile/store.config.json",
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
      violations(`  body: "${COMPANY_NAME}, ${detail}.",`, LEGAL, "apps/web/lib/marketing/x.ts"),
      [1],
      detail,
    );
  // Must pass: the footer's two lines and the brand line, in English and Arabic.
  for (const line of [
    `  copyright: "© {year} ${COMPANY_NAME}. All rights reserved.",`,
    `  legalNotice: "Academorix is a brand of ${COMPANY_NAME}, United Arab Emirates.",`,
    `  "x": "Academorix علامة تجارية لشركة ${COMPANY_NAME}، الإمارات العربية المتحدة.",`,
  ])
    assert.deepEqual(violations(line, LEGAL, "apps/web/lib/marketing/x.ts"), [], line);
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

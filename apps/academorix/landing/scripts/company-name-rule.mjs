/**
 * The company-name rule (ACA-2113), shared by `company-name.test.mjs` and the Studio seed's
 * `--check` (`apps/academorix/cms/scripts/seed.ts`): one pattern, one scope, one allowlist.
 *
 * The company is "Figentra Technologies FZ-LLC", the registered name (owner, 28 Nov 2026, ACA-2547,
 * logged on FIG-88; `@academorix/domain` `COMPANY_FACTS`, built from its `LEGAL_FORM`). The LLC
 * conversion is pending (ACA-2113): until the new licence is issued the unregistered name
 * ("Figentra Technologies" with the plain LLC form) would name a company that does not exist yet,
 * so it is flagged like every other form ("… FZE", "… L.L.C.", "… LLC-FZ"). No surface prints a
 * licence number, an issuing authority or a registered address: the former licence (its
 * authority, its numbers, its registered address, "free zone company licensed by …", its emirate
 * or its free zone) stays banned. "FZ-LLC" is allowed only as part of the legal name.
 *
 * The scan skips a whole file only for the dated evidence of `EXEMPT` that quotes the former licence
 * and for the rule's own two files (`ALLOWLIST`, CTO ruling of 28 Nov 2026 on FIG-88). A file that
 * names a place (a city, an authority's emirate) or a third party's free zone (a customer's company,
 * a volleyball court) is a narrow carve-out (`PLACE_ONLY`): it may name the emirate and a free zone,
 * never a form of the name or a licence detail (`LICENCE_DETAILS`).
 *
 * The switch point's two declarations (`SWITCH_POINT`: the stem and `LEGAL_FORM`) are exempt as
 * exact lines, and so are the exact lines of a negative test that must spell a licence detail to
 * refuse it (`NEGATIVE_TEST_LINES`, ACA-2952), in its own file only. The unregistered name may
 * stand as history only in the exact paths of `EXEMPT` (CTO ruling of 28 Nov 2026 on FIG-88, guard
 * exact-path exemptions, option a) and in the two history folders of `HISTORY_SCOPE` (docs/history/reviews,
 * docs/history): nothing else of the rule, and nowhere else. Every other file, living docs and the
 * legal texts we serve included, is held to the rule in full. A name split over two lines is read
 * as one (`violations` joins each line to the next).
 *
 * The legal text we serve is v1.0.5 (`apps/academorix/docs/src/internal/policies/legal/v1.0.5`, ACA-3137; v1.0.4 and v1.0.3, ACA-3058, v1.0.2, ACA-2753, and v1.0.1, ACA-2547, are the archive
 * that corrected the name): it names the company by its registered name and no licence detail. The frozen v1.0 (`apps/academorix/docs/src/internal/policies/legal/v1.0`, as production published
 * it) still names the unregistered company: it is in `EXEMPT`, never edited. The one thing in either
 * that still matches the pattern is the governing law and courts of the Emirate of Ras Al Khaimah
 * (Terms clause 20 and its short version): a legal choice for counsel (a later legal version,
 * ACA-2138), not a company detail. So the exception is the EMIRATE only, never a form of the name,
 * a licence number, an authority, an address or a free zone, and only where the text lives, by path
 * and by exact string, never by substring:
 *
 *   - its sources and the modules generated from them (`EMIRATE_ONLY`): a line fails only when it
 *     holds a company form (`COMPANY_FORMS`);
 *   - a dictionary entry whose English key is exactly a string of that text, in a dictionary file
 *     (`LEGAL_TEXT_PATHS`), with its translation, unless the line holds a company form; the
 *     translation may name the emirate only where its English key does (ACA-2174);
 *   - in a Sanity document, a string that is exactly a string of that text, inside the terms,
 *     privacy or DPA document itself (`isLegalTextDocument`), unless it holds a company form.
 *
 * Every other surface, the /legal hub's cards and /llms.txt included, names no former form.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The legal form on the registered name: the same as `LEGAL_FORM` in `@academorix/domain`
 * `company-facts.ts` (`company-name.test.mjs` pins the two equal).
 * LLC conversion pending (ACA-2113); switch when the new licence is issued.
 */
export const LEGAL_FORM = "FZ-LLC";

/** The registered legal name, "Figentra Technologies FZ-LLC" (`COMPANY_FACTS.legalName`). */
export const COMPANY_NAME = `Figentra Technologies ${LEGAL_FORM}`;

/** The legal form as a pattern (regex syntax characters escaped; a hyphen is literal as it is). */
const FORM = LEGAL_FORM.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * The unregistered name, as dated records may quote it (`HISTORY`): built here so the rule does
 * not spell it as a literal.
 */
export const UNREGISTERED_NAME = ["Figentra", "Technologies", "LLC"].join(" ");

/** Another form of the company's name: anything but the registered legal name. */
const NAME_PATTERNS = [
  // Another form of the name: anything but the registered legal name (the unregistered
  // "... LLC" included).
  // A suffix in another script may follow it ("…-এর"); a Latin one ("…-FZ") may not.
  // Between the words, any run of whitespace counts as one space (`\s+`: double spaces, NBSP
  // U+00A0, narrow NBSP U+202F, tabs), so a spacing trick hides no other form.
  String.raw`Figentra\s+Technologies(?!\s+${FORM}(?!\w|-[a-z0-9]))`,
  // "FZ-LLC" (or "FZ LLC") anywhere but as the legal form of the registered name.
  String.raw`(?<!Figentra\s+Technologies\s+)\bFZ[-\s]?LLC\b`,
  String.raw`\bLLC[-\s]FZ\b`,
  String.raw`\bLLC\s*\(FZ\)`,
  String.raw`\bFZE\b`,
  String.raw`\bL\.L\.C\b`,
  String.raw`ش\.م\.ح`,
];

/**
 * The former licence: its authority (RAKEZ, راكز), its numbers (47034892, 0000004092655, VUNE3340),
 * its registered address (Compass Building, Al Hulaila) and the licensing sentence. A licence detail
 * fails in every file the scan reads: the place carve-outs (`PLACE_ONLY`), the governing-law paths
 * (`EMIRATE_ONLY`, `LEGAL_TEXT_PATHS`), the history paths (`HISTORY`) and every Sanity document
 * included. Only the dated evidence the scan skips whole (`ALLOWLIST`) may quote one.
 * `company-name.test.mjs` pins this in each of those places.
 */
const LICENCE_PATTERNS = [
  String.raw`free[- ]?zone company licensed by`,
  String.raw`\bRAKEZ\b`,
  String.raw`(?<!\p{L})راكز(?!\p{L})`, // not the plural مراكز ("centres", "positions")
  String.raw`\b47034892\b`,
  String.raw`\b0000004092655\b`,
  String.raw`\bVUNE3340\b`,
  "Compass Building",
  "Al Hulaila",
];

/** The former licence's details, in any case (`LICENCE_PATTERNS`): banned wherever the scan reads. */
export const LICENCE_DETAILS = new RegExp(LICENCE_PATTERNS.join("|"), "iu");

/** A free zone (where the former company was licensed): a place carve-out may name a third party's. */
const FREE_ZONE_PATTERNS = [
  String.raw`\bfree[- ]?zones?\b`,
  // ... in Arabic: "المنطقة الحرة", "منطقة حرة", "بالمناطق الحرة", with or without vowel marks
  // (ACA-2174). Never "ركلة حرة" (a free kick) or "منطقة الجزاء" (the penalty area).
  String.raw`(?:منطق[ةه]|مناطق)[\u064B-\u0652]*[\s\u200c]+(?:ال)?حر[\u064B-\u0652]*[ةه](?!\p{L})`,
];

/** Another form of the company's name, a detail of the former free-zone licence, or a free zone. */
const COMPANY_PATTERNS = [...NAME_PATTERNS, ...LICENCE_PATTERNS, ...FREE_ZONE_PATTERNS];

/** What a place carve-out (`PLACE_ONLY`) may never hold: a form of the name or a licence detail. */
const NAME_OR_LICENCE_PATTERNS = [...NAME_PATTERNS, ...LICENCE_PATTERNS];

/** The former company's emirate, Ras Al Khaimah, as the site's languages write it. */
const EMIRATE_PATTERNS = [
  String.raw`\bRas[\s-]+(?:al|el)[\s-]*Kha[iï]mah?\b`,
  String.raw`\bRas al-Chaima\b`,
  "Рас-эль-Хайма",
  String.raw`ر[أا]س[\s‌]*ال[\s‌]*خ[يی]م[ةهہ]`, // ar, fa, ur
  "রাস আল খাইমা", // bn
  "रास अल ख़?ैमा", // hi
  "റാസ് അൽ ഖൈമ|റാസൽ ?ഖൈമ", // ml
  "哈伊马角", // zh-hans
];

/**
 * A company form: another form of the name, a licence detail or a free zone, in any case and in
 * the scripts the 15 site languages use. The legal text we serve may never hold one.
 */
export const COMPANY_FORMS = new RegExp(COMPANY_PATTERNS.join("|"), "iu");

/** `COMPANY_FORMS` for finding every match and where it is (`violations` across line ends). */
const COMPANY_FORMS_ALL = new RegExp(COMPANY_PATTERNS.join("|"), "giu");

/** A form of the name or a licence detail: what fails in a place carve-out (`PLACE_ONLY`). */
const NAME_OR_LICENCE = new RegExp(NAME_OR_LICENCE_PATTERNS.join("|"), "iu");

/** `NAME_OR_LICENCE` for finding every match and where it is. */
const NAME_OR_LICENCE_ALL = new RegExp(NAME_OR_LICENCE_PATTERNS.join("|"), "giu");

/** The former emirate, in the site's languages (a governing law in the legal text). */
export const EMIRATE = new RegExp(EMIRATE_PATTERNS.join("|"), "iu");

/** Everything the rule forbids: a company form or the former emirate. */
export const FORBIDDEN = new RegExp([...COMPANY_PATTERNS, ...EMIRATE_PATTERNS].join("|"), "iu");

/** The repository areas the rule reads (paths from the repository root). */
export const SCOPE = [
  "apps",
  "packages",
  "services",
  "docs",
  ".github",
  "LICENSE",
  "README.md",
  "AGENTS.md",
];

/** The file types the rule reads (by name): scripts (shell, Python, Go) too (ACA-2174). */
export const TEXT =
  /(\.(ts|tsx|mts|cts|mjs|js|cjs|json|md|mdx|txt|css|html|xml|svg|yml|yaml|webmanifest|ndjson|sql|toml|plist|strings|swift|kt|rs|sh|bash|zsh|py|go)|^LICENSE)$/;

/**
 * The only files the rule does not read at all, each with its reason: the dated evidence inside
 * `EXEMPT` that quotes the former licence (CTO ruling of 28 Nov 2026 on FIG-88: whole-file skips for
 * the dated-evidence paths only), and the rule's own two files, which hold the patterns.
 * `company-name.test.mjs` pins the list to exactly these entries. Every other file is read: one
 * that names a place or a third party's free zone is a narrow carve-out (`PLACE_ONLY`), never a skip.
 */
export const ALLOWLIST = {
  "apps/academorix/docs/src/internal/policies/legal/v1.0/CHANGES.md":
    "dated evidence in EXEMPT: the drafting log of the frozen legal text v1.0 quotes the former licence (authority, number, address) as the history of the draft; never edited",
  "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md":
    "dated evidence in EXEMPT: the 10 Nov 2026 decision record quotes the former licence (authority, number); superseded by ACA-2113, never edited",
  "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md":
    "dated evidence in EXEMPT: the 27 Nov 2026 review pack quotes the former licence authority as what changed in v1.0, for counsel to check; never edited",
  "apps/academorix/landing/scripts/company-name-rule.mjs": "the rule itself (its pattern)",
  "apps/academorix/landing/scripts/__tests__/company-name.test.mjs":
    "the rule's test (the forms it must catch)",
};

/**
 * Files that may name a place (the former emirate as a city or an authority's emirate) or a third
 * party's free zone (a customer's company, a volleyball court), each with its reason. Nothing else
 * of the rule: a form of the name (`NAME_PATTERNS`, the unregistered "… LLC" included) or a licence
 * detail (`LICENCE_DETAILS`) fails here as anywhere else, so a line fails when it holds one.
 */
export const PLACE_ONLY = {
  "apps/academorix/docs/src/internal/blueprints/mobile-app-publishing.md":
    "names the third-party company that owns the borrowed Apple team (its own registered name), not Figentra",
  "packages/academorix/domain/src/core/platform/cities.ts":
    "the city list of the address pickers: Ras Al Khaimah is a city academies are in (a place, not our company)",
  "packages/academorix/domain/src/core/platform/cities-names.ts":
    '"Ras Al Khaimah" is a city, not the old company form, and a city list is the right place for it',
  "packages/oversight/api/src/core/fixture/authorities.ts":
    "the government sports authorities of the oversight product, one per emirate (Ras Al Khaimah's included)",
  "packages/oversight/api/src/core/fixture/__tests__/contract.test.ts":
    "a test that keeps UAE place names (Ras Al Khaimah among them) out of the oversight contract",
  "packages/venue/venue/src/core/model/kinds.ts":
    "volleyball's court rules: the 'free zone' is the playing area around the court, not a licence",
  "apps/academorix/docs/src/internal/integrations/kyc-kyb-vendor-diligence.md":
    "KYB vendor questions about verifying customers' companies in UAE free zones, not our company",
  "apps/academorix/docs/src/internal/integrations/identity-verification-kyc-kyb.md":
    "the KYB plan: verifying customers' companies in UAE free zones, not our company",
  "apps/academorix/docs/src/internal/integrations/kyc-phase-0-decisions.md":
    "KYB decisions: customers' free-zone licences go to manual review, not our company",
  "apps/academorix/docs/src/internal/adr/0006-research-pay-go-live-checks.md":
    "Stripe's list of the UAE licence types a connected account (a customer's company) may hold, free zone ones included: not our company",
  "apps/academorix/docs/src/internal/policies/legal/staff-clock-location-counsel-note.md":
    "a counsel question about customer academies in a free zone with its own data protection law (DIFC, ADGM): not our company",
  "apps/academorix/docs/src/internal/policies/dpa-v1.1-draft.md":
    "the DPA v1.1 draft's PDPL mapping notes that academies in the DIFC or ADGM fall under those free zones' own laws: not our company",
  "apps/academorix/docs/src/internal/product/community-word-lists/make.mjs":
    "a word-list test sentence about a match won in Ras Al Khaimah (a place name that must pass the filter), not our company",
  "apps/academorix/docs/src/internal/product/community-word-lists/pack-ar.md":
    "generated from make.mjs: the same place-name test sentence (Ras Al Khaimah), not our company",
  "services/pay/commerce/src/modules/uae-einvoice/functions/pint-ae.function.ts":
    "the UAE PINT AE e-invoice schema's free-zone transaction flag (a supply in a designated zone, the tax authority's field name): a customer's supply, not our company (ACA-3144)",
  "services/pay/commerce/src/modules/uae-einvoice/__tests__/pint-ae.test.ts":
    "the PINT AE builder's test sets the schema's free-zone transaction flag: a customer's supply, not our company (ACA-3144)",
};

/**
 * Files that may name the former emirate as a governing law and nothing else: a line fails only
 * when it holds a company form (`COMPANY_FORMS`).
 */
export const EMIRATE_ONLY = {
  "apps/academorix/docs/src/internal/policies/legal/v1.0/":
    "the frozen legal text v1.0 (SHA256SUMS-pinned, as production published it): the governing law and courts are the Emirate of Ras Al Khaimah until counsel decides otherwise (ACA-2138)",
  "apps/academorix/docs/src/internal/policies/legal/v1.0.1/":
    "the legal text v1.0.1, archived (SHA256SUMS-pinned): the same governing law and courts as v1.0 (ACA-2138); the company is named by its registered name (COMPANY_NAME)",
  "apps/academorix/docs/src/internal/policies/legal/v1.0.2/":
    "the legal text v1.0.2, archived (SHA256SUMS-pinned): the same governing law and courts as v1.0 (ACA-2138); the company is named by its registered name (COMPANY_NAME)",
  "apps/academorix/docs/src/internal/policies/legal/v1.0.3/":
    "the legal text v1.0.3, archived (SHA256SUMS-pinned, ACA-3058): the same governing law and courts as v1.0 (ACA-2138); the company is named by its registered name (COMPANY_NAME)",
  "apps/academorix/docs/src/internal/policies/legal/v1.0.4/":
    "the legal text v1.0.4, archived (SHA256SUMS-pinned, ACA-3058): the same governing law and courts as v1.0 (ACA-2138); the company is named by its registered name (COMPANY_NAME)",
  "apps/academorix/docs/src/internal/policies/legal/v1.0.5/":
    "the legal text v1.0.5 we serve (SHA256SUMS-pinned, ACA-3137): the same governing law and courts as v1.0 (ACA-2138); the company is named by its registered name (COMPANY_NAME)",
  "apps/academorix/docs/src/internal/policies/legal/pilot-agreement.md":
    "the pilot agreement names its governing law and courts (Ras Al Khaimah); owned by a later legal version (ACA-2138), not edited here",
  "apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts":
    "generated from apps/academorix/docs/src/internal/policies/legal/v1.0.5 by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs: the same governing-law sentences",
  "apps/academorix/landing/src/constants/marketing/content/ar/legal-v1.generated.ts":
    "generated from apps/academorix/docs/src/internal/policies/legal/v1.0.5 by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs: the same governing-law sentences",
  "apps/academorix/docs/src/internal/policies/legal/v2.2/terms.en.md":
    "CTO-approved 27 Nov (Idris), decision 24 of the Legal Framework v2.2 record: Academy Terms 20, UAE law and the competent courts of Ras Al Khaimah for B2B disputes (the record's wording); the company is {{company}}, filled from COMPANY_FACTS (the registered name), with no licence details",
  "apps/academorix/docs/src/internal/policies/legal/v2.2.1/terms.en.md":
    "CTO-approved 27 Nov (Idris), decision 24, carried into v2.2.1 (ACA-3058, the AI route only): the same courts sentence of Academy Terms 20; the company is {{company}}, filled from COMPANY_FACTS (the registered name), with no licence details",
  "apps/academorix/landing/src/constants/marketing/content/docs/legal-v22.generated.ts":
    "CTO-approved 27 Nov (Idris), decision 24: generated from apps/academorix/docs/src/internal/policies/legal/v2.2.1 (v2.2 as corrected, ACA-3058) by packages/academorix/cli/src/core/scripts/gen/legal-v22.script.mjs, the same courts sentence of Academy Terms 20",
};

/**
 * The exact paths (a folder ends in "/") where the unregistered name (`UNREGISTERED_NAME`) may stand
 * as history, and nothing else of the rule: the CTO ruling of 28 Nov 2026 on FIG-88 (guard exact-path
 * exemptions, option a). One line of reason each; `company-name.test.mjs` pins the list to exactly
 * these entries. A dated record here that also quotes the former licence is evidence and is not read
 * at all (`ALLOWLIST`); the frozen v1.0 texts are read, and hold no licence detail.
 */
export const EXEMPT = {
  "apps/academorix/docs/src/internal/runbooks/owner-decisions-2026-11-10.md":
    "the dated record of the 10 Nov 2026 owner decisions: evidence of what was decided then, never edited",
  "apps/academorix/docs/src/internal/policies/legal/review-pack-aca-2326.md":
    "the dated review pack of 27 Nov 2026 (ACA-2326): it quotes what v1.0 said, for counsel, never edited",
  "apps/academorix/docs/src/internal/policies/legal/v1.0/":
    "the frozen legal text v1.0 as production published it (commit 1867a1d118, SHA256SUMS), CHANGES.md included: what academies accepted, superseded by v1.0.1, never edited",
};

/**
 * The history folders (the CTO's r2 scope: the guard covers everything outside docs/history/reviews and
 * docs/history): dated reviews and history may quote the unregistered name, and nothing else.
 */
export const HISTORY_SCOPE = {
  "docs/history/reviews/":
    "dated reviews (language sheets, partner drafts, testimonial reviews) quote the copy as it stood when reviewed",
  "docs/history/": "the history folder: records of earlier launches, kept as they were written",
};

/** Every path where the unregistered name may stand as history: `EXEMPT` and `HISTORY_SCOPE`. */
export const HISTORY = { ...EXEMPT, ...HISTORY_SCOPE };

/** Whether a file may quote the unregistered name as history (and nothing else of the rule). */
export const isHistory = (path) => typeof path === "string" && under(HISTORY, path);

/**
 * The one switch point (`@academorix/domain` `company-facts.ts`): its two declarations spell the
 * stem and the legal form apart, so only these exact lines there are exempt, nothing else in it.
 */
export const SWITCH_POINT = "packages/academorix/domain/src/core/company-facts.ts";
const SWITCH_LINES = [
  'export const COMPANY_NAME_STEM = "Figentra Technologies";',
  `export const LEGAL_FORM = "${LEGAL_FORM}";`,
];

/** Whether a line is one of the switch point's two declarations, in the switch point itself. */
export const isSwitchLine = (path, line) => path === SWITCH_POINT && SWITCH_LINES.includes(line);

/**
 * Negative tests outside the rule that must spell a licence detail to refuse it (ACA-2952): exact
 * lines in an exact path, each path with its reason, like the switch point's two declarations. Only
 * these lines, character for character, are exempt; every other line of the file, and these lines
 * in any other file, are read with the rule in full. Never a whole-file skip (`ALLOWLIST` stays the
 * dated evidence and the rule's own two files). `company-name.test.mjs` pins the list to exactly these
 * entries, proves each line still stands in its file and spells only a licence detail, and plants a
 * name form and another licence detail in the same file to see them fail.
 */
export const NEGATIVE_TEST_LINES = {
  "services/academorix/assistant/src/__tests__/security/legal-wording.test.ts": {
    reason:
      "ACA-2753's legal-wording test refuses the former licence authority in the AI drafts it checks (a negative test): only its title and its pattern spell the authority, nothing else of the rule",
    lines: [
      '  it("names no RAKEZ, no secret value and no personal detail", () => {',
      "      expect(text, where).not.toMatch(/rakez/i);",
    ],
  },
};

/** Whether a line is one of the exact lines of a negative test (`NEGATIVE_TEST_LINES`), in that file. */
export const isNegativeTestLine = (path, line) =>
  typeof path === "string" &&
  Object.hasOwn(NEGATIVE_TEST_LINES, path) &&
  NEGATIVE_TEST_LINES[path].lines.includes(line);

/**
 * The unregistered name standing alone, in any case and however its spaces are written (a line
 * break included, for a name split over two lines): not the start of "… LLC-FZ" or "… LLC (FZ)".
 * "… LLC (processor)" is the name standing alone.
 */
const UNREGISTERED_ALONE = new RegExp(
  UNREGISTERED_NAME.split(" ").join(String.raw`\s+`) + String.raw`(?![\w-]|\s*\(\s*FZ\s*\))`,
  "gi",
);

/** History quotes the unregistered name: blanked to spaces, so offsets and line ends stay put. */
const stripHistory = (text) => text.replace(UNREGISTERED_ALONE, (m) => m.replace(/\S/g, " "));

/**
 * The files that may hold a dictionary entry of the legal text we serve (its English key exactly a
 * string of that text, and its translation): the language dictionaries and the Arabic and Russian
 * TypeScript dictionaries they are generated from. Nowhere else is such an entry exempt.
 */
export const LEGAL_TEXT_PATHS = {
  "apps/academorix/landing/public/i18n/":
    "the language dictionaries: the translation of each sentence of the legal text (the documents' pages)",
  "apps/academorix/landing/src/constants/marketing/content/ar/legal.constant.ts":
    "the Arabic dictionary of the legal documents (source of public/i18n/ar.json)",
  "apps/academorix/landing/src/constants/marketing/content/ru/legal.constant.ts":
    "the Russian dictionary of the legal documents (source of public/i18n/ru.json)",
  "apps/academorix/landing/src/constants/marketing/content/ru/pages.constant.ts":
    "the Russian dictionary of the pages: the legal documents' own summaries (their hero)",
};

/**
 * The served fields that name the company and are always built from code (`COMPANY_FACTS`), never
 * read from the CMS: a Sanity document still holding a former form there changes nothing on the
 * site. Each maps to the code that overrides the dataset (`company-name.test.mjs` pins it).
 */
export const CODE_ONLY_FIELDS = {
  "siteSettings.footer.copyright":
    "the footer's copyright line: the settings loader always serves the snapshot's (`withLegalFooter`, `src/functions/marketing/legal-footer.function.ts`)",
  "siteSettings.footer.legalNotice":
    "the legal notice (footer, /facts, llms.txt): the settings loader always serves the snapshot's (`withLegalFooter`)",
  "siteSettings.legalEntity.legalName":
    "the Organization JSON-LD's legal name and parent: `legalEntityOf` takes it from the company facts only (ACA-2173)",
};

/**
 * The English content sources that may type the company's name: the module generated from the
 * versioned legal text we serve (`apps/academorix/docs/src/internal/policies/legal/v1.0.5`, its own source of truth, SHA256SUMS-pinned).
 * Every other English content source reads it from `LEGAL_ENTITY` (`src/functions/marketing/site.function.ts`).
 */
export const TYPED_NAME_SOURCES = {
  "apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts":
    "generated from apps/academorix/docs/src/internal/policies/legal/v1.0.5 by packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs: the pinned legal text names the company itself",
};

const under = (paths, path) =>
  Object.keys(paths).some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p));

export const isAllowlisted = (path) => under(ALLOWLIST, path);

/** Whether a file may name a place or a third party's free zone, but no name form or licence detail. */
export const isPlaceOnly = (path) => typeof path === "string" && under(PLACE_ONLY, path);

/** Whether a file may name the former emirate (a governing law) but no company form. */
export const isEmirateOnly = (path) => typeof path === "string" && under(EMIRATE_ONLY, path);

/** Whether a dictionary entry of the legal text in this file is exempt (by path). */
export const holdsLegalText = (path) => typeof path === "string" && under(LEGAL_TEXT_PATHS, path);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const GENERATED = [
  "apps/academorix/landing/src/constants/marketing/content/docs/legal-v1.generated.ts",
  "apps/academorix/landing/src/constants/marketing/content/ar/legal-v1.generated.ts",
];
const LITERAL = /"((?:[^"\\]|\\.)*)"/g;

const I18N = "apps/academorix/landing/public/i18n";

/**
 * Whether `value`, the translation of the dictionary key `key`, may stand as legal text: the
 * key is exactly a string of that text and the translation holds no company form, and names the
 * former emirate only where the key does (ACA-2174). A translation can add nothing the English
 * sentence does not say.
 */
export function isLegalTranslation(key, value, legal) {
  if (typeof key !== "string" || typeof value !== "string" || !legal.has(key)) return false;
  if (COMPANY_FORMS.test(value)) return false;
  return EMIRATE.test(key) || !EMIRATE.test(value);
}

/**
 * Every string of the legal text we serve (v1.0.5) as the generated modules hold it (English and
 * Arabic), plus the translation of each such string in the language dictionaries
 * (`public/i18n/*.json`; Arabic and Russian are generated from their TypeScript sources), e.g. a
 * document's summary in its hero, when it passes `isLegalTranslation`.
 */
export function legalTextStrings() {
  const out = new Set();
  for (const f of GENERATED)
    for (const m of readFileSync(resolve(ROOT, f), "utf8").matchAll(LITERAL)) {
      const s = JSON.parse(`"${m[1]}"`);
      if (s.length > 20) out.add(s);
    }
  const translations = [];
  for (const f of readdirSync(resolve(ROOT, I18N)).filter((n) => n.endsWith(".json"))) {
    const { strings = {} } = JSON.parse(readFileSync(resolve(ROOT, I18N, f), "utf8"));
    for (const [key, value] of Object.entries(strings))
      if (isLegalTranslation(key, value, out)) translations.push(value);
  }
  for (const value of translations) out.add(value);
  return out;
}

/** A string that is exactly a string of the legal text (never a part of one). */
export function isLegalText(s, legal) {
  return legal.has(s);
}

const literals = (line) => [...line.matchAll(LITERAL)].map((m) => JSON.parse(`"${m[1]}"`));

/** Lines of context read on each side of a line or a joint (a name of three words spans at most two). */
const CONTEXT = 2;

/** A comment or quote marker opening a continued line (` * `, `// `, `# `, `> `), never a comment's end. */
const MARKER = /^\s*(?:\/\/+|\*(?!\/)|#+|>+)/;

/** A line as it continues the one before it: its leading spaces and comment or quote marker dropped. */
const continued = (line) => line.replace(MARKER, "").trimStart();

/**
 * Lines `from`..`to` (0-based, inclusive) joined as `violations` reads them: each line end and the
 * spaces around it become one space (trimEnd + " " + trimStart), plus up to `CONTEXT` lines on each
 * side, so a lookbehind or lookahead sees across the line end. Returns the text, where line `from`
 * starts and where each of `from`..`to` ends in it, history quotes blanked when `history`.
 */
function window(lines, from, to, history) {
  const first = Math.max(0, from - CONTEXT);
  const last = Math.min(lines.length - 1, to + CONTEXT);
  let text = "";
  const starts = [];
  const ends = [];
  for (let k = first; k <= last; k++) {
    let part = lines[k];
    if (k > first) part = continued(part);
    if (k < last) part = part.trimEnd();
    if (k > first) text += " ";
    starts.push(text.length);
    text += part;
    ends.push(text.length);
  }
  return {
    text: history ? stripHistory(text) : text,
    start: (k) => starts[k - first],
    end: (k) => ends[k - first],
  };
}

/** Every match of `all` (a global pattern) in `text`, as [start, end) offsets. */
const formSpans = (text, all) =>
  [...text.matchAll(all)].map((m) => [m.index, m.index + m[0].length]);

/**
 * The lines of a text file (`path` from the repository root) that break the rule, 1-based. A file
 * in `HISTORY` may quote the unregistered name (and nothing else of the rule). A file
 * in `EMIRATE_ONLY` may name the former emirate (a governing law), so a line there breaks the rule
 * only when it holds a company form. A file in `PLACE_ONLY` may name the emirate and a free zone, so a
 * line there breaks the rule only when it holds a form of the name or a licence detail (a free zone
 * is not a company form there). Only in a dictionary file (`LEGAL_TEXT_PATHS`) is a line of
 * an entry whose English key is exactly a string of the legal text exempt, again only for the
 * emirate and only when that key names it (a translation never adds the emirate, ACA-2174): the
 * key on the same line (`"key": "value"`) or on the line before (`"key":` then the value).
 *
 * A name is read across a line end (the r2a verifier's finding: "… brand of Figentra" then
 * "Technologies LLC" on the next line): each line is also joined to the next (trimEnd + " " +
 * trimStart, the history strip applied to the joined text), and a company form that spans the joint
 * is a hit on the first line when neither line holds one alone. The other way round, a line that
 * holds a form only as a part of the registered name split over lines ("Technologies FZ-LLC" after a
 * line ending "Figentra") is read with its neighbours and passes.
 */
export function violations(text, legal, path) {
  const exempt = holdsLegalText(path);
  const emirateOnly = isEmirateOnly(path);
  const history = isHistory(path);
  const placeOnly = isPlaceOnly(path);
  const forms = placeOnly ? NAME_OR_LICENCE : COMPANY_FORMS;
  const formsAll = placeOnly ? NAME_OR_LICENCE_ALL : COMPANY_FORMS_ALL;
  const lines = text.split("\n");
  const read = lines.map((raw) => (history ? stripHistory(raw) : raw));
  // The exact lines exempt as written: the switch point's declarations and a negative test's lines.
  const switchLine = read.map((line) => isSwitchLine(path, line) || isNegativeTestLine(path, line));
  /** A line holds a company form on its own (the history quotes taken out). */
  const alone = read.map((line, i) => !switchLine[i] && forms.test(line));
  const found = new Set();
  lines.forEach((_, i) => {
    const line = read[i];
    if (switchLine[i]) return;
    if (alone[i]) {
      // Still a form once the neighbours are read: not a part of the registered name split over lines.
      const w = window(lines, i, i, history);
      const [s, e] = [w.start(i), w.end(i)];
      if (formSpans(w.text, formsAll).some(([a, b]) => a < e && b > s)) {
        found.add(i + 1);
        return;
      }
    }
    if (!EMIRATE.test(line)) return;
    // Only the emirate is left on this line.
    if (emirateOnly || placeOnly) return;
    if (exempt) {
      // The entry's English key: on the line before when this line is its value (`"key":` then
      // the value), else the first string on this line. Never the value itself.
      const before = i > 0 ? lines[i - 1].trimEnd() : "";
      const key = literals(before.endsWith(":") ? before : line)[0];
      if (key !== undefined && legal.has(key) && EMIRATE.test(key)) return;
    }
    found.add(i + 1);
  });
  // A form split over two lines: it spans the joint, and neither line holds a form alone.
  for (let i = 0; i + 1 < lines.length; i++) {
    if (alone[i] || alone[i + 1] || switchLine[i] || switchLine[i + 1]) continue;
    const joined = `${lines[i].trimEnd()} ${continued(lines[i + 1])}`;
    if (!forms.test(history ? stripHistory(joined) : joined)) continue;
    const w = window(lines, i, i + 1, history);
    const joint = w.end(i);
    if (formSpans(w.text, formsAll).some(([a, b]) => a < joint && b > joint)) found.add(i + 1);
  }
  // The former emirate split over two lines ("Ras Al" then "Khaimah"), where the emirate may not
  // stand: neither line names it alone, so the joint does.
  if (!emirateOnly && !placeOnly && !exempt)
    for (let i = 0; i + 1 < lines.length; i++) {
      if (switchLine[i] || switchLine[i + 1] || EMIRATE.test(read[i]) || EMIRATE.test(read[i + 1]))
        continue;
      if (EMIRATE.test(`${read[i].trimEnd()} ${continued(read[i + 1])}`)) found.add(i + 1);
    }
  return [...found].sort((x, y) => x - y);
}

/** Every string inside a JSON value. */
export function* stringsOf(value) {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const v of value) yield* stringsOf(v);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) yield* stringsOf(v);
}

/** The versioned legal documents (terms, privacy, DPA), in every language, draft or published. */
const LEGAL_V1_ID = /^(?:drafts\.)?legal-(?:terms|privacy|dpa)(?:-[a-z]{2,3}(?:-[a-z]+)?)?$/;

/** Whether a Sanity document is one of the versioned legal documents (terms, privacy, DPA). */
export function isLegalTextDocument(doc) {
  return (
    !!doc &&
    typeof doc === "object" &&
    doc._type === "legal" &&
    typeof doc._id === "string" &&
    LEGAL_V1_ID.test(doc._id)
  );
}

/**
 * The strings of a document that break the rule. Only inside a versioned legal document is a string
 * that is exactly a string of that text exempt, and only for the emirate (never a company form);
 * every other document (site settings, pages, the /legal hub) is held to the rule in full.
 */
export function documentViolations(doc, legal) {
  const exempt = isLegalTextDocument(doc);
  return [...stringsOf(doc)].filter(
    (s) => FORBIDDEN.test(s) && !(exempt && isLegalText(s, legal) && !COMPANY_FORMS.test(s)),
  );
}

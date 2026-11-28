/**
 * The company-name rule (ACA-2113), shared by `company-name.test.mjs` and the Studio seed's
 * `--check` (`apps/studio/scripts/seed.ts`): one pattern, one scope, one allowlist.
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
 * The switch point's two declarations (`SWITCH_POINT`: the stem and `LEGAL_FORM`) are exempt as
 * exact lines. Dated records may quote the unregistered name as history (`HISTORY`): every file under `docs/`
 * outside `docs/legal/`. The legal texts and the company facts (`docs/legal/`) are held to the
 * rule in full, like everything we serve.
 *
 * The legal text v1.0 (`docs/legal/v1.0`) follows the same rule since 25 Nov 2026 (owner, ACA-2113):
 * it names the company by its registered name and no licence detail. The one thing in it that
 * still matches the pattern is the governing law and courts of the Emirate of Ras Al Khaimah (Terms
 * clause 20 and its short version): a legal choice for counsel (legal v1.0.1, ACA-2138), not a
 * company detail. So the exception is the EMIRATE only, never a form of the name, a licence
 * number, an authority, an address or a free zone, and only where the text lives, by path and by
 * exact string, never by substring:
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

/** Another form of the company's name, a detail of the former free-zone licence, or a free zone. */
const COMPANY_PATTERNS = [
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
  // The former licence: its authority, numbers and registered address, and the licensing sentence.
  String.raw`free[- ]?zone company licensed by`,
  String.raw`\bRAKEZ\b`,
  String.raw`(?<!\p{L})راكز(?!\p{L})`, // not the plural مراكز ("centres", "positions")
  String.raw`\b47034892\b`,
  String.raw`\b0000004092655\b`,
  String.raw`\bVUNE3340\b`,
  "Compass Building",
  "Al Hulaila",
  // A free zone (where the former company was licensed).
  String.raw`\bfree[- ]?zones?\b`,
  // ... in Arabic: "المنطقة الحرة", "منطقة حرة", "بالمناطق الحرة", with or without vowel marks
  // (ACA-2174). Never "ركلة حرة" (a free kick) or "منطقة الجزاء" (the penalty area).
  String.raw`(?:منطق[ةه]|مناطق)[\u064B-\u0652]*[\s\u200c]+(?:ال)?حر[\u064B-\u0652]*[ةه](?!\p{L})`,
];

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
 * the scripts the 15 site languages use. The legal text v1.0 may never hold one.
 */
export const COMPANY_FORMS = new RegExp(COMPANY_PATTERNS.join("|"), "iu");

/** The former emirate, in the site's languages (a governing law in legal text v1.0). */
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
  "REMAINING-TASKS.md",
];

/** The file types the rule reads (by name): scripts (shell, Python, Go) too (ACA-2174). */
export const TEXT =
  /(\.(ts|tsx|mts|cts|mjs|js|cjs|json|md|mdx|txt|css|html|xml|svg|yml|yaml|webmanifest|ndjson|sql|toml|plist|strings|swift|kt|rs|sh|bash|zsh|py|go)|^LICENSE)$/;

/** Paths (or folders, ending in "/") the rule does not read, each with its reason. */
export const ALLOWLIST = {
  "docs/legal/v1.0/CHANGES.md":
    "the drafting log of the legal text v1.0: it quotes the former names and licence as the history of the draft (section 11 records the 25 Nov 2026 change)",
  "docs/runbooks/owner-decisions-2026-11-10.md":
    "a dated record of the 10 Nov 2026 decision; superseded by ACA-2113, kept as history",
  "docs/EAS-REACT-NATIVE-PLAYBOOK.md":
    "names the third-party company that owns the borrowed Apple team (its own registered name), not Figentra",
  "packages/academorix/domain/src/cities.ts":
    "the city list of the address pickers: Ras Al Khaimah is a city academies are in (a place, not our company)",
  "packages/academorix/domain/src/cities-names.ts":
    '"Ras Al Khaimah" is a city, not the old company form, and a city list is the right place for it',
  "packages/academorix/oversight-api/src/fixture/authorities.ts":
    "the government sports authorities of the oversight product, one per emirate (Ras Al Khaimah's included)",
  "packages/academorix/oversight-api/src/contract.test.ts":
    "a test that keeps UAE place names (Ras Al Khaimah among them) out of the oversight contract",
  "packages/academorix/venue/src/kinds.ts":
    "volleyball's court rules: the 'free zone' is the playing area around the court, not a licence",
  "docs/integrations/kyc-kyb-vendor-diligence.md":
    "KYB vendor questions about verifying customers' companies in UAE free zones, not our company",
  "docs/plans/identity-verification-kyc-kyb.md":
    "the KYB plan: verifying customers' companies in UAE free zones, not our company",
  "docs/plans/kyc-phase-0-decisions.md":
    "KYB decisions: customers' free-zone licences go to manual review, not our company",
  "docs/legal/review-pack-aca-2326.md":
    "a dated review pack (27 Nov 2026): it quotes the former name, licence and governing-law reasoning as what changed in v1.0 (history), for counsel to check",
  "docs/adr/0006-research-pay-go-live-checks.md":
    "Stripe's list of the UAE licence types a connected account (a customer's company) may hold, free zone ones included: not our company",
  "docs/legal/staff-clock-location-counsel-note.md":
    "a counsel question about customer academies in a free zone with its own data protection law (DIFC, ADGM): not our company",
  "docs/policies/dpa-v1.1-draft.md":
    "the DPA v1.1 draft's PDPL mapping notes that academies in the DIFC or ADGM fall under those free zones' own laws: not our company",
  "docs/reviews/community-word-lists/make.mjs":
    "a word-list test sentence about a match won in Ras Al Khaimah (a place name that must pass the filter), not our company",
  "docs/reviews/community-word-lists/pack-ar.md":
    "generated from make.mjs: the same place-name test sentence (Ras Al Khaimah), not our company",
  "apps/web/scripts/company-name-rule.mjs": "the rule itself (its pattern)",
  "apps/web/scripts/company-name.test.mjs": "the rule's test (the forms it must catch)",
};

/**
 * Files that may name the former emirate as a governing law and nothing else: a line fails only
 * when it holds a company form (`COMPANY_FORMS`).
 */
export const EMIRATE_ONLY = {
  "docs/legal/v1.0/":
    "the legal text v1.0 (SHA256SUMS-pinned): the governing law and courts are the Emirate of Ras Al Khaimah until counsel decides otherwise (legal v1.0.1, ACA-2138); the company is named by its registered name (COMPANY_NAME)",
  "docs/legal/pilot-agreement.md":
    "the pilot agreement names its governing law and courts (Ras Al Khaimah); owned by legal v1.0.1 (ACA-2138), not edited here",
  "apps/web/lib/marketing/content/docs/legal-v1.generated.ts":
    "generated from docs/legal/v1.0 by tools/scripts/legal-v1.mjs: the same governing-law sentences",
  "apps/web/lib/marketing/content/ar/legal-v1.generated.ts":
    "generated from docs/legal/v1.0 by tools/scripts/legal-v1.mjs: the same governing-law sentences",
};

/**
 * Where a dated record may quote the unregistered name (`UNREGISTERED_NAME`) as history, and
 * nothing else of the rule: plans, reviews, runbooks, ADRs, policies' counsel questions. Every
 * file under `docs/` except the legal texts and the company facts (`docs/legal/`), which are held
 * to the rule in full.
 */
export const HISTORY = {
  "docs/":
    "dated records, plans, reviews and counsel questions may quote the unregistered name as history (owner, 28 Nov 2026, ACA-2547); docs/legal/ is not history",
};

/** The folders under `HISTORY` that are not history: held to the rule in full. */
const NOT_HISTORY = ["docs/legal/"];

/** Whether a file is a dated record that may quote the unregistered name (and nothing else). */
export const isHistory = (path) =>
  typeof path === "string" && under(HISTORY, path) && !NOT_HISTORY.some((p) => path.startsWith(p));

/**
 * The one switch point (`@academorix/domain` `company-facts.ts`): its two declarations spell the
 * stem and the legal form apart, so only these exact lines there are exempt, nothing else in it.
 */
export const SWITCH_POINT = "packages/academorix/domain/src/company-facts.ts";
const SWITCH_LINES = [
  'export const COMPANY_NAME_STEM = "Figentra Technologies";',
  `export const LEGAL_FORM = "${LEGAL_FORM}";`,
];

/** Whether a line is one of the switch point's two declarations, in the switch point itself. */
export const isSwitchLine = (path, line) => path === SWITCH_POINT && SWITCH_LINES.includes(line);

/** The unregistered name standing alone (not the start of "… LLC-FZ" or "… LLC (FZ)"). */
const UNREGISTERED_ALONE = new RegExp(`${UNREGISTERED_NAME}(?![\\w-]| ?\\()`, "g");

/**
 * The files that may hold a dictionary entry of legal text v1.0 (its English key exactly a string
 * of that text, and its translation): the language dictionaries and the Arabic and Russian
 * TypeScript dictionaries they are generated from. Nowhere else is such an entry exempt.
 */
export const LEGAL_TEXT_PATHS = {
  "apps/web/public/i18n/":
    "the language dictionaries: the translation of each legal v1.0 sentence (the documents' pages)",
  "apps/web/lib/marketing/content/ar/legal.ts":
    "the Arabic dictionary of the legal documents (source of public/i18n/ar.json)",
  "apps/web/lib/marketing/content/ru/legal.ts":
    "the Russian dictionary of the legal documents (source of public/i18n/ru.json)",
  "apps/web/lib/marketing/content/ru/pages.ts":
    "the Russian dictionary of the pages: the legal documents' own summaries (their hero)",
};

const under = (paths, path) =>
  Object.keys(paths).some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p));

export const isAllowlisted = (path) => under(ALLOWLIST, path);

/** Whether a file may name the former emirate (a governing law) but no company form. */
export const isEmirateOnly = (path) => typeof path === "string" && under(EMIRATE_ONLY, path);

/** Whether a dictionary entry of legal text v1.0 in this file is exempt (by path). */
export const holdsLegalText = (path) => typeof path === "string" && under(LEGAL_TEXT_PATHS, path);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const GENERATED = [
  "apps/web/lib/marketing/content/docs/legal-v1.generated.ts",
  "apps/web/lib/marketing/content/ar/legal-v1.generated.ts",
];
const LITERAL = /"((?:[^"\\]|\\.)*)"/g;

const I18N = "apps/web/public/i18n";

/**
 * Whether `value`, the translation of the dictionary key `key`, may stand as legal text v1.0: the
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
 * Every string of legal text v1.0 as the generated modules hold it (English and Arabic), plus the
 * translation of each such string in the language dictionaries (`public/i18n/*.json`; Arabic and
 * Russian are generated from their TypeScript sources), e.g. a document's summary in its hero,
 * when it passes `isLegalTranslation`.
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

/** A string that is exactly a string of legal text v1.0 (never a part of one). */
export function isLegalText(s, legal) {
  return legal.has(s);
}

const literals = (line) => [...line.matchAll(LITERAL)].map((m) => JSON.parse(`"${m[1]}"`));

/**
 * The lines of a text file (`path` from the repository root) that break the rule, 1-based. A file
 * in `HISTORY` may quote the unregistered name (and nothing else of the rule). A file
 * in `EMIRATE_ONLY` may name the former emirate (a governing law), so a line there breaks the rule
 * only when it holds a company form. Only in a dictionary file (`LEGAL_TEXT_PATHS`) is a line of
 * an entry whose English key is exactly a string of legal text v1.0 exempt, again only for the
 * emirate and only when that key names it (a translation never adds the emirate, ACA-2174): the
 * key on the same line (`"key": "value"`) or on the line before (`"key":` then the value).
 */
export function violations(text, legal, path) {
  const exempt = holdsLegalText(path);
  const emirateOnly = isEmirateOnly(path);
  const history = isHistory(path);
  const lines = text.split("\n");
  const found = [];
  lines.forEach((raw, i) => {
    // A dated record may quote the unregistered name; any other form on the line still fails.
    const line = history ? raw.replace(UNREGISTERED_ALONE, "") : raw;
    if (isSwitchLine(path, line)) return;
    if (!FORBIDDEN.test(line)) return;
    if (COMPANY_FORMS.test(line)) {
      found.push(i + 1);
      return;
    }
    // Only the emirate is left on this line.
    if (emirateOnly) return;
    if (exempt) {
      // The entry's English key: on the line before when this line is its value (`"key":` then
      // the value), else the first string on this line. Never the value itself.
      const before = i > 0 ? lines[i - 1].trimEnd() : "";
      const key = literals(before.endsWith(":") ? before : line)[0];
      if (key !== undefined && legal.has(key) && EMIRATE.test(key)) return;
    }
    found.push(i + 1);
  });
  return found;
}

/** Every string inside a JSON value. */
export function* stringsOf(value) {
  if (typeof value === "string") yield value;
  else if (Array.isArray(value)) for (const v of value) yield* stringsOf(v);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) yield* stringsOf(v);
}

/** The legal v1.0 documents (terms, privacy, DPA), in every language, draft or published. */
const LEGAL_V1_ID = /^(?:drafts\.)?legal-(?:terms|privacy|dpa)(?:-[a-z]{2,3}(?:-[a-z]+)?)?$/;

/** Whether a Sanity document is one of the legal v1.0 documents (terms, privacy, DPA). */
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
 * The strings of a document that break the rule. Only inside a legal v1.0 document is a string
 * that is exactly a string of that text exempt, and only for the emirate (never a company form);
 * every other document (site settings, pages, the /legal hub) is held to the rule in full.
 */
export function documentViolations(doc, legal) {
  const exempt = isLegalTextDocument(doc);
  return [...stringsOf(doc)].filter(
    (s) => FORBIDDEN.test(s) && !(exempt && isLegalText(s, legal) && !COMPANY_FORMS.test(s)),
  );
}

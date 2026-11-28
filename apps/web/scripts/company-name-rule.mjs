/**
 * The company-name rule (ACA-2113), shared by `company-name.test.mjs` and the Studio seed's
 * `--check` (`apps/studio/scripts/seed.ts`): one pattern, one scope, one set of exemptions.
 *
 * The company is "Figentra Technologies FZ-LLC", its only registered entity (owner, 28 Nov 2026,
 * ACA-2547 / ACA-2113, logged on FIG-88; `@academorix/domain` `COMPANY_FACTS`, whose `LEGAL_FORM`
 * is the one switch point of the name). Until the new licence is issued no surface prints a licence
 * number, an issuing authority or a registered address. So nothing we ship names the company
 * another way: not the unregistered "LLC" form (an LLC conversion is pending and no such company
 * exists yet), nor "… FZE", "… FZ LLC", "… L.L.C."; and nothing carries the licence details (its
 * authority, its numbers, its registered address, its emirate or "free zone company licensed by").
 * "FZ-LLC" itself is allowed only as the end of the legal name, or as the legal form standing alone
 * in a string literal (`LEGAL_FORM = "FZ-LLC"`).
 *
 * History (CTO ruling on FIG-88, 28 Nov 2026: guard exact-path exemptions). Dated evidence is
 * exempt by EXACT PATH only, each with its reason (`HISTORY_EXEMPT`): the frozen legal text v1.0
 * (`docs/legal/v1.0/`, what production served and academies accepted, never edited), the 10 Nov
 * owner-decisions record and the ACA-2326 review pack. These three, and the rule's own two files
 * (`RULE_FILES`: they hold the patterns), are the only files the rule does not read
 * (`isAllowlisted`). The history folders (`HISTORY_SCOPE`: `docs/reviews/`, `docs/history/`) may
 * quote the unregistered name as history and nothing else of the rule (`stripHistory`): licence
 * numbers, the authority, the address, a free zone and the emirate stay banned there.
 *
 * Places (`PLACES_ONLY`): a few files name a third party's place, never our company (a city list,
 * an emirate's sports authority, customers' companies in UAE free zones, a court's "free zone").
 * They are read like every other file, but may name a free zone or the emirate: a line there fails
 * when it holds a form of the name or a licence detail (`NAME_OR_LICENCE`).
 *
 * The served legal text is v1.0.1 (`docs/legal/v1.0.1`, ACA-2547): it names the company
 * "Figentra Technologies FZ-LLC" and no licence detail. The one thing in it that still matches the
 * pattern is the governing law and courts of the Emirate of Ras Al Khaimah (Terms clause 20 and its
 * short version): a legal choice for counsel (ACA-2138), not a company detail. So the exception is
 * the EMIRATE only, never a form of the name, a licence number, an authority, an address or a free
 * zone, and only where the text lives, by path and by exact string, never by substring:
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

/** The legal name: `COMPANY_FACTS.legalName` (the guard's test holds the two equal). */
export const COMPANY_NAME = "Figentra Technologies FZ-LLC";

/** Another form of the company's name. */
const NAME_PATTERNS = [
  // Another form of the name: the unregistered "… LLC" included (ACA-2547). The switch point
  // composes the name from its legal form (`Figentra Technologies ${LEGAL_FORM}`).
  // Between the words, any run of whitespace counts as one space (`\s+`: double spaces, NBSP
  // U+00A0, narrow NBSP U+202F, tabs), so a spacing trick hides no other form.
  String.raw`Figentra\s+Technologies(?!\s+FZ-LLC\b|\s+\$\{LEGAL_FORM\})`,
  // "FZ-LLC" only after the company's name or as the legal form alone in a string ("FZ-LLC").
  String.raw`(?<!Figentra\s+Technologies\s+|")\bFZ-LLC\b`,
  String.raw`\bFZ\s*LLC\b`,
  String.raw`\bLLC[-\s]FZ\b`,
  String.raw`\bLLC\s*\(FZ\)`,
  String.raw`\bFZE\b`,
  String.raw`\bL\.L\.C\b`,
  String.raw`ش\.م\.ح`,
];

/** The licence: its authority, numbers and registered address (never in served copy). */
const LICENCE_PATTERNS = [
  String.raw`\bRAKEZ\b`,
  String.raw`(?<!\p{L})راكز(?!\p{L})`, // not the plural مراكز ("centres", "positions")
  String.raw`\b47034892\b`,
  String.raw`\b0000004092655\b`,
  String.raw`\bVUNE3340\b`,
  "Compass Building",
  "Al Hulaila",
];

/** A free zone (where the former company was licensed; a customer's company may be in one). */
const FREE_ZONE_PATTERNS = [
  String.raw`\bfree[- ]?zones?\b`,
  // ... in Arabic: "المنطقة الحرة", "منطقة حرة", "بالمناطق الحرة", with or without vowel marks
  // (ACA-2174). Never "ركلة حرة" (a free kick) or "منطقة الجزاء" (the penalty area).
  String.raw`(?:منطق[ةه]|مناطق)[\u064B-\u0652]*[\s\u200c]+(?:ال)?حر[\u064B-\u0652]*[ةه](?!\p{L})`,
];

/** Another form of the company's name, a detail of the licence, or a free zone. */
const COMPANY_PATTERNS = [...NAME_PATTERNS, ...LICENCE_PATTERNS, ...FREE_ZONE_PATTERNS];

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
 * the scripts the 15 site languages use. The served legal text may never hold one.
 */
export const COMPANY_FORMS = new RegExp(COMPANY_PATTERNS.join("|"), "iu");

/** The former emirate, in the site's languages (a governing law in the served legal text). */
export const EMIRATE = new RegExp(EMIRATE_PATTERNS.join("|"), "iu");

/** Everything the rule forbids: a company form or the former emirate. */
export const FORBIDDEN = new RegExp([...COMPANY_PATTERNS, ...EMIRATE_PATTERNS].join("|"), "iu");

/**
 * The licence details (its authority, numbers and registered address): banned in every file the
 * rule reads, the history folders (`HISTORY_SCOPE`) and the place files (`PLACES_ONLY`) included.
 * Only the files the rule does not read at all (`isAllowlisted`: the exact-path dated evidence in
 * `HISTORY_EXEMPT`, and the rule's own two files in `RULE_FILES`, which hold the patterns) may
 * carry one.
 */
export const LICENCE_DETAILS = new RegExp(LICENCE_PATTERNS.join("|"), "iu");

/**
 * A form of the name or a licence detail: what a place file (`PLACES_ONLY`) may never hold, where a
 * free zone or the emirate may stand.
 */
export const NAME_OR_LICENCE = new RegExp([...NAME_PATTERNS, ...LICENCE_PATTERNS].join("|"), "iu");

/**
 * The unregistered name standing alone ("… LLC", never the start of "… LLC-FZ" or "… LLC (FZ)"),
 * the one thing a history folder may quote. The words are built apart so the rule does not spell it.
 */
const UNREGISTERED_ALONE = new RegExp(
  `${["Figentra", "Technologies", "LLC"].join(String.raw`\s+`)}(?![\\w-]|\\s*\\()`,
  "giu",
);

/** A text with every quote of the unregistered name taken out (what a history folder may hold). */
export const stripHistory = (text) => text.replace(UNREGISTERED_ALONE, " ");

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

/**
 * Dated evidence the rule does not read, by EXACT path (a folder only where the whole folder is
 * frozen), each with its one-line reason (CTO ruling on FIG-88, 28 Nov 2026). The test pins this
 * list to exactly these entries; nothing is added without a new ruling.
 */
export const HISTORY_EXEMPT = {
  "docs/runbooks/owner-decisions-2026-11-10.md":
    "the dated record of the 10 Nov 2026 owner decision (superseded by ACA-2113 and ACA-2547), kept as evidence",
  "docs/legal/review-pack-aca-2326.md":
    "the dated review pack of 27 Nov 2026: it quotes what changed in v1.0 (former name, licence, governing law) for counsel",
  "docs/legal/v1.0/":
    "the frozen legal text v1.0 with its CHANGES.md: byte for byte what production served and academies accepted (1867a1d118)",
};

/**
 * The history folders (Idris's r2 scope: the rule covers everything outside them in full): a dated
 * record there may quote the unregistered name as history (`stripHistory`), and nothing else of the
 * rule. The test pins this list to exactly these two folders.
 */
export const HISTORY_SCOPE = {
  "docs/reviews/":
    "dated review records: they may quote the unregistered name as history, never a licence detail",
  "docs/history/":
    "retired documents kept as history: they may quote the unregistered name, never a licence detail",
};

/**
 * The rule's own two files, which hold its patterns (and the forms the test must catch): not read,
 * like the dated evidence. The test pins this list to exactly these two files.
 */
export const RULE_FILES = {
  "apps/web/scripts/company-name-rule.mjs": "the rule itself (its patterns)",
  "apps/web/scripts/company-name.test.mjs": "the rule's test (the forms it must catch)",
};

/**
 * Files that name a third party's place, never our company (a city, an emirate's authority,
 * customers' companies in UAE free zones, a court's "free zone"), each with its reason. Exact paths
 * only. They ARE read: a line there may name a free zone or the emirate, and fails when it holds a
 * form of the name or a licence detail (`NAME_OR_LICENCE`). A place file inside a history folder
 * gets this allowance instead of the history one, so a quote of the unregistered name fails there.
 */
export const PLACES_ONLY = {
  "docs/EAS-REACT-NATIVE-PLAYBOOK.md":
    "a pointer to the mobile publishing blueprint; it named the third party that owns the borrowed Apple team, never Figentra",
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
};

/**
 * Files that may name the former emirate as a governing law and nothing else: a line fails only
 * when it holds a company form (`COMPANY_FORMS`).
 */
export const EMIRATE_ONLY = {
  "docs/legal/v1.0.1/":
    "the served legal text v1.0.1 (SHA256SUMS-pinned): the governing law and courts are the Emirate of Ras Al Khaimah until counsel decides otherwise (ACA-2138); the company is Figentra Technologies FZ-LLC",
  "docs/legal/pilot-agreement.md":
    "the pilot agreement names its governing law and courts (Ras Al Khaimah); owned by counsel's governing-law decision (ACA-2138), not edited here",
  "apps/web/lib/marketing/content/docs/legal-v1.generated.ts":
    "generated from docs/legal/v1.0.1 by tools/scripts/legal-v1.mjs: the same governing-law sentences",
  "apps/web/lib/marketing/content/ar/legal-v1.generated.ts":
    "generated from docs/legal/v1.0.1 by tools/scripts/legal-v1.mjs: the same governing-law sentences",
};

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

/**
 * Whether the rule does not read a file at all: the exact-path dated evidence (`HISTORY_EXEMPT`)
 * or the rule's own two files (`RULE_FILES`). Nothing else is skipped whole.
 */
export const isAllowlisted = (path) =>
  typeof path === "string" && (under(HISTORY_EXEMPT, path) || under(RULE_FILES, path));

/** Whether a file is dated evidence the rule does not read (`HISTORY_EXEMPT`). */
export const isHistoryExempt = (path) => typeof path === "string" && under(HISTORY_EXEMPT, path);

/** Whether a file sits in a history folder (`HISTORY_SCOPE`): it may quote the unregistered name. */
export const isHistory = (path) => typeof path === "string" && under(HISTORY_SCOPE, path);

/** Whether a file names a third party's place: a free zone or the emirate, never name or licence. */
export const isPlacesOnly = (path) => typeof path === "string" && under(PLACES_ONLY, path);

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

/** A comment or quote marker opening a line (`*`, `//`, `#`, `>`), with the spaces after it. */
const MARKER = /^(?:\*|\/\/|#+|>)\s*/;

/**
 * Two neighbouring lines read as one: the first trimmed at its end, the second at its start and
 * without the comment or quote marker that opens it (a name split inside a comment is still a name).
 */
const joinLines = (a, b) => `${a.trimEnd()} ${b.trimStart().replace(MARKER, "")}`;

/**
 * The lines of a text file (`path` from the repository root) that break the rule, 1-based. A file
 * in `EMIRATE_ONLY` may name the former emirate (a governing law), so a line there breaks the rule
 * only when it holds a company form. Only in a dictionary file (`LEGAL_TEXT_PATHS`) is a line of
 * an entry whose English key is exactly a string of the served legal text exempt, again only for
 * the emirate and only when that key names it (a translation never adds the emirate, ACA-2174):
 * the key on the same line (`"key": "value"`) or on the line before (`"key":` then the value). In
 * a history folder (`HISTORY_SCOPE`) a quote of the unregistered name is taken out first. A place
 * file (`PLACES_ONLY`) may name a free zone or the emirate: a line there breaks the rule only when it
 * holds a form of the name or a licence detail (`NAME_OR_LICENCE`), alone or joined to the next,
 * history folder or not.
 *
 * A form split over two lines ("… a brand of Figentra" then "Technologies LLC") is caught too: each
 * line is read joined to the next (`joinLines`), and the first line is reported when the joined
 * text breaks the rule and neither line does alone. A line that breaks the rule alone only because
 * the line ends there ("Figentra Technologies" then "FZ-LLC" on the next line) is not reported when
 * joining it to that neighbour leaves nothing to report.
 */
export function violations(text, legal, path) {
  const exempt = holdsLegalText(path);
  const emirateOnly = isEmirateOnly(path);
  const placesOnly = isPlacesOnly(path);
  // A place file in a history folder gets the place allowance instead of the history one.
  const history = isHistory(path) && !placesOnly;
  const lines = text.split("\n").map((l) => (history ? stripHistory(l) : l));
  /** Whether a line (or two lines joined) breaks the rule, before the dictionary exemption. */
  const breaks = (t) =>
    placesOnly
      ? NAME_OR_LICENCE.test(t)
      : FORBIDDEN.test(t) && (COMPANY_FORMS.test(t) || !emirateOnly);
  const lineBreaks = (line, i) => {
    // A place file: a free zone or the emirate may stand, a form of the name or a licence detail not.
    if (placesOnly) return NAME_OR_LICENCE.test(line);
    if (!FORBIDDEN.test(line)) return false;
    if (COMPANY_FORMS.test(line)) return true;
    // Only the emirate is left on this line.
    if (emirateOnly) return false;
    if (exempt) {
      // The entry's English key: on the line before when this line is its value (`"key":` then
      // the value), else the first string on this line. Never the value itself.
      const before = i > 0 ? lines[i - 1].trimEnd() : "";
      const key = literals(before.endsWith(":") ? before : line)[0];
      if (key !== undefined && legal.has(key) && EMIRATE.test(key)) return false;
    }
    return true;
  };
  const joined = (a, b) => {
    const t = joinLines(lines[a], lines[b]);
    return history ? stripHistory(t) : t;
  };
  const alone = lines.map((line, i) => lineBreaks(line, i));
  const found = [];
  lines.forEach((_, i) => {
    if (alone[i]) {
      // Only the line's end (or start) made it break: its neighbour completes the name.
      const completedByNext = i + 1 < lines.length && !breaks(joined(i, i + 1));
      const completedByPrev = i > 0 && !breaks(joined(i - 1, i));
      if (!completedByNext && !completedByPrev) found.push(i + 1);
      return;
    }
    if (i + 1 >= lines.length || alone[i + 1]) return;
    // A form split over this line and the next: in a legal text or dictionary file only a company
    // form counts across lines (the emirate there is judged line by line).
    const t = joined(i, i + 1);
    const across = placesOnly ? NAME_OR_LICENCE : emirateOnly || exempt ? COMPANY_FORMS : FORBIDDEN;
    if (across.test(t)) found.push(i + 1);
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

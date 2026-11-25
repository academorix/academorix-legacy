/**
 * The company-name rule (ACA-2113), shared by `company-name.test.mjs` and the Studio seed's
 * `--check` (`apps/studio/scripts/seed.ts`): one pattern, one scope, one allowlist.
 *
 * The company is "Figentra Technologies LLC" (owner, 23 Nov 2026; `@academorix/domain`
 * `COMPANY_FACTS`). Until the new licence is issued no surface prints a licence number, an issuing
 * authority or a registered address, and never the former free-zone details. So nothing we ship
 * names the company another way ("… FZ-LLC", "… FZE", "… L.L.C.") or carries the former licence
 * (its authority, its numbers, its registered address, its emirate or its free zone).
 *
 * The one exception is the owner-approved legal text v1.0 (`docs/legal/v1.0`), which names the
 * former company on purpose until legal v1.0.1 (ACA-2138). It is exempt only where it lives, by
 * path and by exact string, never by substring:
 *
 *   - its sources and the modules generated from them (`ALLOWLIST`);
 *   - a dictionary entry whose English key is exactly a string of that text, in a dictionary file
 *     (`LEGAL_TEXT_PATHS`), with its translation;
 *   - in a Sanity document, a string that is exactly a string of that text, inside the terms,
 *     privacy or DPA document itself (`isLegalTextDocument`).
 *
 * Every other surface, the /legal hub's cards and /llms.txt included, names no former form.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const COMPANY_NAME = "Figentra Technologies LLC";

/**
 * Any other form of the company's name, or a detail of the former free-zone licence, in any case
 * and in the scripts the 15 site languages use.
 */
export const FORBIDDEN = new RegExp(
  [
    // Another form of the name.
    String.raw`Figentra Technologies(?! LLC\b)`,
    String.raw`\bFZ[- ]?LLC\b`,
    String.raw`\bLLC[- ]FZ\b`,
    String.raw`\bLLC ?\(FZ\)`,
    String.raw`\bFZE\b`,
    String.raw`\bL\.L\.C\b`,
    String.raw`ش\.م\.ح`,
    // The former licence: its authority, numbers and registered address.
    String.raw`\bRAKEZ\b`,
    String.raw`(?<!\p{L})راكز(?!\p{L})`, // not the plural مراكز ("centres", "positions")
    String.raw`\b47034892\b`,
    String.raw`\b0000004092655\b`,
    String.raw`\bVUNE3340\b`,
    "Compass Building",
    "Al Hulaila",
    // Its emirate, Ras Al Khaimah, as the site's languages write it.
    String.raw`\bRas[\s-]+(?:al|el)[\s-]*Kha[iï]mah?\b`,
    String.raw`\bRas al-Chaima\b`,
    "Рас-эль-Хайма",
    String.raw`ر[أا]س[\s‌]*ال[\s‌]*خ[يی]م[ةهہ]`, // ar, fa, ur
    "রাস আল খাইমা", // bn
    "रास अल ख़?ैमा", // hi
    "റാസ് അൽ ഖൈമ|റാസൽ ?ഖൈമ", // ml
    "哈伊马角", // zh-hans
    // A free zone (where the former company was licensed).
    String.raw`\bfree[- ]?zones?\b`,
  ].join("|"),
  "iu",
);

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

/** The file types the rule reads (by name). */
export const TEXT =
  /(\.(ts|tsx|mts|cts|mjs|js|cjs|json|md|mdx|txt|css|html|xml|svg|yml|yaml|webmanifest|ndjson|sql|toml|plist|strings|swift|kt|rs)|^LICENSE)$/;

/** Paths (or folders, ending in "/") the rule does not read, each with its reason. */
export const ALLOWLIST = {
  "docs/legal/v1.0/":
    "the owner-approved legal text v1.0 (SHA256SUMS-pinned, its CHANGES.md quotes the former names as history); it changes name with legal v1.0.1 (ACA-2138)",
  "docs/legal/pilot-agreement.md":
    "the pilot agreement names its governing law and courts (Ras Al Khaimah); owned by legal v1.0.1 (ACA-2138), not edited here",
  "apps/web/lib/marketing/content/docs/legal-v1.generated.ts":
    "generated from docs/legal/v1.0 by tools/scripts/legal-v1.mjs; changes with legal v1.0.1",
  "apps/web/lib/marketing/content/ar/legal-v1.generated.ts":
    "generated from docs/legal/v1.0 by tools/scripts/legal-v1.mjs; changes with legal v1.0.1",
  "docs/runbooks/owner-decisions-2026-11-10.md":
    "a dated record of the 10 Nov 2026 decision; superseded by ACA-2113, kept as history",
  "docs/EAS-REACT-NATIVE-PLAYBOOK.md":
    "names the third-party company that owns the borrowed Apple team (its own registered name), not Figentra",
  "packages/academorix/domain/src/cities.ts":
    "the city list of the address pickers: Ras Al Khaimah is a city academies are in (a place, not our company)",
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
  "apps/web/scripts/company-name-rule.mjs": "the rule itself (its pattern)",
  "apps/web/scripts/company-name.test.mjs": "the rule's test (the forms it must catch)",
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

export const isAllowlisted = (path) => under(ALLOWLIST, path);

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
 * Every string of legal text v1.0 as the generated modules hold it (English and Arabic), plus the
 * translation of each such string in the language dictionaries (`public/i18n/*.json`; Arabic and
 * Russian are generated from their TypeScript sources), e.g. a document's summary in its hero.
 */
export function legalTextStrings() {
  const out = new Set();
  for (const f of GENERATED)
    for (const m of readFileSync(resolve(ROOT, f), "utf8").matchAll(LITERAL)) {
      const s = JSON.parse(`"${m[1]}"`);
      if (s.length > 20) out.add(s);
    }
  for (const f of readdirSync(resolve(ROOT, I18N)).filter((n) => n.endsWith(".json"))) {
    const { strings = {} } = JSON.parse(readFileSync(resolve(ROOT, I18N, f), "utf8"));
    for (const [key, value] of Object.entries(strings))
      if (out.has(key) && typeof value === "string") out.add(value);
  }
  return out;
}

/** A string that is exactly a string of legal text v1.0 (never a part of one). */
export function isLegalText(s, legal) {
  return legal.has(s);
}

const literals = (line) => [...line.matchAll(LITERAL)].map((m) => JSON.parse(`"${m[1]}"`));

/**
 * The lines of a text file (`path` from the repository root) that break the rule, 1-based. Only
 * in a dictionary file (`LEGAL_TEXT_PATHS`) is a line of an entry whose English key is exactly a
 * string of legal text v1.0 exempt: the key on the same line (`"key": "value"`) or on the line
 * before (`"key":` then the value).
 */
export function violations(text, legal, path) {
  const exempt = holdsLegalText(path);
  const lines = text.split("\n");
  const found = [];
  lines.forEach((line, i) => {
    if (!FORBIDDEN.test(line)) return;
    if (exempt) {
      const key = literals(line)[0];
      if (key !== undefined && legal.has(key)) return;
      const before = i > 0 ? lines[i - 1].trimEnd() : "";
      if (before.endsWith(":")) {
        const prev = literals(before)[0];
        if (prev !== undefined && legal.has(prev)) return;
      }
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
 * that is exactly a string of that text exempt; every other document (site settings, pages, the
 * /legal hub) is held to the rule in full.
 */
export function documentViolations(doc, legal) {
  const exempt = isLegalTextDocument(doc);
  return [...stringsOf(doc)].filter((s) => FORBIDDEN.test(s) && !(exempt && isLegalText(s, legal)));
}

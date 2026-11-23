/**
 * The company-name rule (ACA-2113), shared by `company-name.test.mjs` and the Studio seed's
 * `--check` (`apps/studio/scripts/seed.ts`): one pattern, one allowlist.
 *
 * The company is "Figentra Technologies LLC" (owner, 23 Nov 2026; `@academorix/domain`
 * `COMPANY_FACTS`). Until the new licence is issued no surface prints a licence number, an issuing
 * authority or a registered address, and never the former free-zone details. So nothing we ship
 * names the company another way ("… FZ-LLC", "… FZE", "… L.L.C.") or carries the former licence
 * (RAKEZ, its numbers, its registered address).
 *
 * The one exception is the owner-approved legal text v1.0 (`docs/legal/v1.0`), which names the
 * former company on purpose until legal v1.0.1 (ACA-2138): its sources, the modules generated from
 * them, and a dictionary entry whose English key is a sentence of that text (with its translation).
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const COMPANY_NAME = "Figentra Technologies LLC";

/** Any other form of the company's name, or a detail of the former free-zone licence. */
export const FORBIDDEN =
  /Figentra Technologies(?! LLC\b)|\bFZ-LLC\b|\bFZE\b|\bL\.L\.C\b|\bRAKEZ\b|\b47034892\b|\b0000004092655\b|\bVUNE3340\b|Compass Building|Al Hulaila/;

/** The repository areas the rule reads (paths from the repository root). */
export const SCOPE = [
  "apps/web",
  "apps/studio",
  "apps/pitch",
  "apps/mobile/store.config.json",
  "apps/mobile/store",
  "services",
  "packages/academorix/emails",
  "packages/academorix/domain",
  "docs",
  "LICENSE",
  "REMAINING-TASKS.md",
];

/** Paths (or folders, ending in "/") the rule does not read, each with its reason. */
export const ALLOWLIST = {
  "docs/legal/v1.0/CHANGES.md":
    "the changelog of legal text v1.0: it quotes the former names on purpose (history)",
  "docs/legal/v1.0/":
    "the owner-approved legal text v1.0 (SHA256SUMS-pinned); it changes name with legal v1.0.1 (ACA-2138)",
  "apps/web/lib/marketing/content/docs/legal-v1.generated.ts":
    "generated from docs/legal/v1.0 by tools/scripts/legal-v1.mjs; changes with legal v1.0.1",
  "apps/web/lib/marketing/content/ar/legal-v1.generated.ts":
    "generated from docs/legal/v1.0 by tools/scripts/legal-v1.mjs; changes with legal v1.0.1",
  "docs/runbooks/owner-decisions-2026-11-10.md":
    "a dated record of the 10 Nov 2026 decision; superseded by ACA-2113, kept as history",
  "docs/EAS-REACT-NATIVE-PLAYBOOK.md":
    "names the third-party company that owns the borrowed Apple team (its own registered name), not Figentra",
  "apps/web/scripts/company-name-rule.mjs": "the rule itself (its pattern)",
  "apps/web/scripts/company-name.test.mjs": "the rule's test (the forms it must catch)",
};

export const isAllowlisted = (path) =>
  Object.keys(ALLOWLIST).some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p));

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
 * Russian are generated from their TypeScript sources), e.g. a document's summary on the legal
 * index page.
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

/** A string that is, or is part of, legal text v1.0 (a span of a paragraph counts). */
export function isLegalText(s, legal) {
  if (legal.has(s)) return true;
  for (const t of legal) if (t.includes(s)) return true;
  return false;
}

const literals = (line) => [...line.matchAll(LITERAL)].map((m) => JSON.parse(`"${m[1]}"`));

/**
 * The lines of a text file that break the rule, 1-based. A line of a dictionary entry whose
 * English key is legal text v1.0 is exempt: the key on the same line (`"key": "value"`) or on the
 * line before (`"key":` then the value).
 */
export function violations(text, legal) {
  const lines = text.split("\n");
  const found = [];
  lines.forEach((line, i) => {
    if (!FORBIDDEN.test(line)) return;
    const key = literals(line)[0];
    if (key !== undefined && legal.has(key)) return;
    const before = i > 0 ? lines[i - 1].trimEnd() : "";
    if (before.endsWith(":")) {
      const prev = literals(before)[0];
      if (prev !== undefined && legal.has(prev)) return;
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

/** The strings of a document that break the rule (legal text v1.0 is exempt). */
export function documentViolations(doc, legal) {
  return [...stringsOf(doc)].filter((s) => FORBIDDEN.test(s) && !isLegalText(s, legal));
}

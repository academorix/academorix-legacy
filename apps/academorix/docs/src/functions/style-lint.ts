import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, sep } from "node:path";

import { bodyShots, checkFrontmatter, parseFrontmatter } from "./frontmatter.ts";

/**
 * docs:lint, the Help Centre style check (docs plan section 7, ACA-2685; for writers:
 * the docs style guide). It reads one article and reports what a script can see: sentence length,
 * banned and internal words, academy and cast names, sport words, the terminology line, bold text
 * that is not an interface label in that language's catalogue, shot ids missing from the screenshot
 * catalogue, and every frontmatter v2 problem. The Docs checker reads the rest.
 *
 * Plain TypeScript a Node script can run as it is: no enums, imports with their extension. The
 * scripts (scripts/docs-lint.mjs, scripts/docs-check.mjs) and the tests import it.
 */

export const STYLE_RULES = [
  "frontmatter",
  "shot",
  "sentence-length",
  "average-length",
  "punctuation",
  "banned-word",
  "internal-name",
  "name",
  "sport-word",
  "terminology-line",
  "bold-label",
] as const;
export type StyleRule = (typeof STYLE_RULES)[number];

export const DOC_LANGS = ["en", "ar", "ru"] as const;
export type DocLang = (typeof DOC_LANGS)[number];

export interface StyleFinding {
  rule: StyleRule;
  /** 1-based line in the file. */
  line: number;
  message: string;
}

/** lib/style-words.json: the lists the code does not hold. */
export interface StyleWords {
  banned: Readonly<Record<string, readonly string[]>>;
  internal: readonly string[];
  names: readonly string[];
  sportWords: Readonly<Record<string, readonly string[]>>;
  /** Pages (`product/section/page`) about sports themselves, where sport names are the subject. */
  sportPages: readonly string[];
  terminology: { terms: readonly string[]; line: Readonly<Record<string, string>> };
  limits: { sentenceMax: number; averageMax: number };
}

export interface StyleContext {
  words: StyleWords;
  /** The sport names in packages/academorix/domain/src/core/sports/sports.ts (English). */
  sportNames: readonly string[];
  /** The fictional cast's first names (apps/academorix/console/public/cast). */
  castNames: readonly string[];
  /** Every label in the page's language catalogue. */
  labels: ReadonlySet<string>;
  /** Every shot id in lib/shots.catalogue.json. */
  shotIds: ReadonlySet<string>;
}

/** One article: its absolute path, its page (`academorix/people/athletes`), language and text. */
export interface ArticleRef {
  path: string;
  page: string;
  lang: DocLang;
  source: string;
}

/** A run of prose: a heading, a paragraph, a list item, a table cell or a part's title. */
export interface ProseUnit {
  text: string;
  line: number;
  heading: boolean;
}

function isDocLang(value: string): value is DocLang {
  return DOC_LANGS.some((l) => l === value);
}

/** `academorix/people/athletes.ar.mdx` → page `academorix/people/athletes`, lang `ar`. */
export function articleRef(contentDir: string, file: string, source: string): ArticleRef {
  const rel = file
    .split(sep)
    .join("/")
    .replace(/\.mdx$/, "");
  const path = join(contentDir, file);
  const m = /^(.*)\.([a-z]{2})$/.exec(rel);
  const code = m?.[2] ?? "";
  if (m && isDocLang(code)) return { path, page: m[1] ?? rel, lang: code, source };
  return { path, page: rel, lang: "en", source };
}

const FENCE = /^\s*(```|~~~)/;

/** Inline markup a sentence does not read: code, images, links (their text stays), parts. */
function clean(line: string): string {
  return line
    .replace(/`[^`]*`/g, "x")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/\{[^}]*\}/g, " ")
    .replace(/[ \t]+/g, " ");
}

/**
 * The prose of an article, unit by unit, without its frontmatter, code, components and link
 * targets. A part's `title="…"` or `label="…"` is prose too.
 */
export function proseUnits(source: string): ProseUnit[] {
  const lines = source.split(/\r?\n/);
  const out: ProseUnit[] = [];
  let start = 0;
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    start = end < 0 ? lines.length : end + 1;
  }
  let block: string[] = [];
  let blockLine = 0;
  const flush = () => {
    const text = block.join(" ").trim();
    if (text !== "") out.push({ text, line: blockLine, heading: false });
    block = [];
  };
  let inFence = false;
  let inTag = false;
  for (let i = start; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const line = i + 1;
    if (FENCE.test(raw)) {
      flush();
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    for (const m of raw.matchAll(/\b(?:title|label)="([^"]+)"/g))
      out.push({ text: (m[1] ?? "").trim(), line, heading: false });
    let rest = raw;
    if (inTag) {
      const close = rest.indexOf(">");
      if (close < 0) continue;
      inTag = false;
      rest = rest.slice(close + 1);
    }
    const open = rest.lastIndexOf("<");
    if (open >= 0 && rest.indexOf(">", open) < 0) {
      inTag = true;
      rest = rest.slice(0, open);
    }
    const text = clean(rest);
    if (text.trim() === "") {
      flush();
      continue;
    }
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(text);
    if (heading) {
      flush();
      out.push({ text: (heading[1] ?? "").trim(), line, heading: true });
      continue;
    }
    if (/^\s*\|/.test(text)) {
      flush();
      if (/^\s*\|[\s|:-]+\|\s*$/.test(text)) continue;
      for (const cell of text.split("|")) {
        const t = cell.trim();
        if (t !== "") out.push({ text: t, line, heading: false });
      }
      continue;
    }
    const item = /^\s*(?:[-*+]|\d+\.)\s+(.*)$/.exec(text);
    if (item) {
      flush();
      block = [item[1] ?? ""];
      blockLine = line;
      continue;
    }
    if (block.length === 0) blockLine = line;
    block.push(text.trim());
  }
  flush();
  return out;
}

/** The sentences of a unit (bold markers dropped). */
export function sentences(text: string): string[] {
  return text
    .replace(/\*\*/g, "")
    .split(/(?<=[.?!؟])\s+/u)
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

/** Words as a reader counts them: "AED 1,250.00" is two, "can't" is one. */
export function wordCount(text: string): number {
  return (text.match(/[\p{L}\p{N}]+(?:[’'.,-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

/** The bold spans of a unit, as written. */
export function boldSpans(text: string): string[] {
  return [...text.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => (m[1] ?? "").trim());
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A whole word or phrase, in any case (Latin and Cyrillic word edges). */
function wordPattern(word: string, flags = "iu"): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, flags);
}

/** Where a word may appear in a language: Arabic joins prefixes, Russian inflects its endings. */
function sportPattern(word: string, lang: DocLang): RegExp {
  if (lang === "ar") return new RegExp(escape(word), "u");
  if (lang === "ru") return new RegExp(`(?<![\\p{L}])${escape(word)}`, "iu");
  return wordPattern(word);
}

/**
 * Whether the catalogue holds `label` word for word (a trailing ellipsis or colon aside). A path
 * through the menus, `**Settings → Security**`, is a label at every step. Arabic pages write the
 * product name as أكاديموريكس (owner, 30 Nov), while the console catalogue keeps the Latin
 * "Academorix" in its labels: the two spellings are the same label.
 */
export function isCatalogueLabel(label: string, labels: ReadonlySet<string>): boolean {
  const steps = label.split("→").map((s) => s.trim());
  const held = (bare: string) =>
    labels.has(bare) ||
    labels.has(`${bare}…`) ||
    labels.has(`${bare}...`) ||
    labels.has(`${bare}:`);
  return steps.every((step) => {
    const bare = step.replace(/[:：]$/, "").trim();
    return bare !== "" && (held(bare) || held(bare.replaceAll("أكاديموريكس", "Academorix")));
  });
}

const quote = (text: string, words = 8) => {
  const parts = text.replace(/\*\*/g, "").split(/\s+/);
  return parts.length > words ? `${parts.slice(0, words).join(" ")} …` : parts.join(" ");
};

/** Lint one article. Findings come in file order within each rule. */
export function lintArticle(article: ArticleRef, ctx: StyleContext): StyleFinding[] {
  const findings: StyleFinding[] = [];
  const add = (rule: StyleRule, line: number, message: string) =>
    findings.push({ rule, line, message });
  const { source, lang } = article;
  const lines = source.split(/\r?\n/);
  const lineOf = (needle: string) => {
    const at = lines.findIndex((l) => l.includes(needle));
    return at < 0 ? 1 : at + 1;
  };

  const data = parseFrontmatter(source);
  if (data === null) add("frontmatter", 1, "no frontmatter (the docs frontmatter standard)");
  else {
    const checked = checkFrontmatter(data, { path: article.path, source });
    for (const issue of checked.issues ?? []) add("frontmatter", 1, issue.message);
  }

  for (const id of bodyShots(source))
    if (!ctx.shotIds.has(id))
      add("shot", lineOf(`"${id}"`), `shot "${id}" is not in lib/shots.catalogue.json`);

  const units = proseUnits(source);
  const { sentenceMax, averageMax } = ctx.words.limits;
  let words = 0;
  let count = 0;
  for (const unit of units) {
    if (unit.heading) continue;
    for (const s of sentences(unit.text)) {
      const n = wordCount(s);
      if (n === 0) continue;
      words += n;
      count++;
      if (n > sentenceMax)
        add(
          "sentence-length",
          unit.line,
          `a sentence of ${n} words (at most ${sentenceMax}): "${quote(s)}"`,
        );
    }
  }
  if (count >= 5 && words / count > averageMax)
    add(
      "average-length",
      1,
      `sentences average ${(words / count).toFixed(1)} words (about 15, at most ${averageMax})`,
    );

  const banned = ctx.words.banned[lang] ?? [];
  const sportPage = ctx.words.sportPages.includes(article.page);
  const sportWords = [
    ...(lang === "en" ? ctx.sportNames : []),
    ...(ctx.words.sportWords[lang] ?? []),
  ];
  const names = [...ctx.words.names, ...ctx.castNames];
  for (const unit of units) {
    const t = unit.text.replace(/\*\*/g, "");
    if (t.includes("—")) add("punctuation", unit.line, "an em dash: use a full stop or a comma");
    if (/!/.test(t)) add("punctuation", unit.line, "an exclamation mark");
    if (/\p{Extended_Pictographic}/u.test(t)) add("punctuation", unit.line, "an emoji");
    for (const w of banned)
      if (wordPattern(w).test(t)) add("banned-word", unit.line, `"${w}" (banned word)`);
    for (const w of ctx.words.internal)
      if (wordPattern(w).test(t))
        add("internal-name", unit.line, `"${w}" is an internal name: use the product's words`);
    for (const w of names)
      if (wordPattern(w, "u").test(t))
        add("name", unit.line, `"${w}": write "your academy", never a real or sample name`);
    if (!sportPage)
      for (const w of sportWords)
        if (sportPattern(w, lang).test(t))
          add("sport-word", unit.line, `"${w}" is a sport word: use the default terms`);
    if (!unit.heading)
      for (const label of boldSpans(unit.text))
        if (!isCatalogueLabel(label, ctx.labels))
          add(
            "bold-label",
            unit.line,
            `bold "${label}" is not a label in the ${lang} catalogue (bold is for interface labels, word for word)`,
          );
  }

  const line = ctx.words.terminology.line[lang];
  if (line !== undefined && !source.includes(line)) {
    const term = ctx.words.terminology.terms.find((w) =>
      units.some((u) => wordPattern(w).test(u.text)),
    );
    if (term !== undefined)
      add(
        "terminology-line",
        1,
        `the page uses "${term}" but not the line "${line}" (academies can rename these terms)`,
      );
  }

  return findings;
}

/** Findings counted per rule: the shape of the baseline. */
export function countByRule(findings: readonly StyleFinding[]): Partial<Record<StyleRule, number>> {
  const out: Partial<Record<StyleRule, number>> = {};
  for (const f of findings) out[f.rule] = (out[f.rule] ?? 0) + 1;
  return out;
}

export type StyleBaseline = Readonly<Record<string, Readonly<Partial<Record<string, number>>>>>;

export interface BaselineDiff {
  /** Files and rules with more findings than the baseline allows: these fail. */
  over: { file: string; rule: StyleRule; count: number; allowed: number }[];
  /** Files and rules with fewer: the baseline can come down. */
  under: { file: string; rule: string; count: number; allowed: number }[];
}

/**
 * Compare a run with the baseline (lib/style-lint.baseline.json). The baseline holds what the
 * articles written before the style guide still break; it only ever comes down.
 */
export function compareBaseline(
  counts: Readonly<Record<string, Partial<Record<StyleRule, number>>>>,
  baseline: StyleBaseline,
): BaselineDiff {
  const over: BaselineDiff["over"] = [];
  const under: BaselineDiff["under"] = [];
  for (const [file, rules] of Object.entries(counts))
    for (const rule of STYLE_RULES) {
      const count = rules[rule] ?? 0;
      const allowed = baseline[file]?.[rule] ?? 0;
      if (count > allowed) over.push({ file, rule, count, allowed });
    }
  for (const [file, rules] of Object.entries(baseline))
    for (const [rule, allowed] of Object.entries(rules)) {
      const known = STYLE_RULES.find((r) => r === rule);
      const count = known === undefined ? 0 : (counts[file]?.[known] ?? 0);
      if (allowed !== undefined && count < allowed) under.push({ file, rule, count, allowed });
    }
  return { over, under };
}

/** Every string value in a catalogue file, however deep. */
function collectStrings(value: unknown, out: Map<string, string>, prefix: string): void {
  if (typeof value === "string") {
    out.set(prefix, value.trim());
    return;
  }
  if (typeof value === "object" && value !== null && !Array.isArray(value))
    for (const [k, v] of Object.entries(value))
      collectStrings(v, out, prefix === "" ? k : `${prefix}.${k}`);
}

/**
 * A language's interface catalogue as key → text: packages/figentra/i18n/assets/lang/<lang>.json and
 * every file in locales/<lang>/ (their keys carry the file's name).
 */
export function loadCatalogue(root: string, lang: DocLang): Map<string, string> {
  const dir = join(root, "packages", "figentra", "i18n", "assets", "lang");
  const out = new Map<string, string>();
  const main = join(dir, `${lang}.json`);
  if (existsSync(main)) collectStrings(JSON.parse(readFileSync(main, "utf8")), out, "");
  const sub = join(dir, lang);
  if (existsSync(sub) && statSync(sub).isDirectory())
    for (const name of readdirSync(sub)
      .filter((n) => n.endsWith(".json"))
      .sort())
      collectStrings(JSON.parse(readFileSync(join(sub, name), "utf8")), out, "");
  return out;
}

/** The sport names of the registry, read from its source (the generic fallback is no sport). */
export function registrySportNames(root: string): string[] {
  const text = readFileSync(
    join(root, "packages", "academorix", "domain", "src", "core", "sports", "sports.ts"),
    "utf8",
  );
  const names: string[] = [];
  for (const m of text.matchAll(/^ {2}([a-z_]+): \{\n {4}key: "[a-z_]+",\n {4}name: "([^"]+)",$/gm))
    if (m[1] !== "generic" && m[2]) names.push(m[2]);
  return names;
}

/** The fictional cast's first names, from the cast pictures (`char-<name>.webp`). */
export function castNames(root: string): string[] {
  const dir = join(root, "apps", "academorix", "console", "public", "cast");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((n) => /^char-([a-z]+)\.webp$/.exec(n)?.[1])
    .filter((n): n is string => typeof n === "string")
    .map((n) => `${n.charAt(0).toUpperCase()}${n.slice(1)}`)
    .sort();
}

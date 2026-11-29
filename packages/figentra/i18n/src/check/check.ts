import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";

/*
 * The i18n check: catalog parity (every source key translated, same ICU arguments, valid
 * syntax) and a heuristic scan of shell files for strings that bypass the catalog.
 * Pure functions — `scripts/check.mjs` wires them to the repo; the tests drive them directly.
 * Imports stay extension-free-safe: this file is run by Node's type stripping from the CLI,
 * so it imports packages only, never sibling TS files.
 */

type Catalog = Readonly<Record<string, string>>;

function collectArguments(els: readonly MessageFormatElement[], into: Set<string>): Set<string> {
  for (const el of els) {
    if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
    if (el.type === TYPE.tag) {
      collectArguments(el.children, into);
      continue;
    }
    into.add(el.value);
    if (el.type === TYPE.plural || el.type === TYPE.select)
      for (const opt of Object.values(el.options)) collectArguments(opt.value, into);
  }
  return into;
}

/** The ICU argument names a message uses (`{count, plural, …}` → count). Throws on bad syntax. */
export function icuArguments(message: string): string[] {
  return [...collectArguments(parse(message, { ignoreTag: true }), new Set())].sort();
}

/** The literal (translatable) text of a message — what is left when every `{argument}` is removed. */
function literalText(els: readonly MessageFormatElement[]): string {
  let out = "";
  for (const el of els) {
    if (el.type === TYPE.literal) out += el.value;
    else if (el.type === TYPE.tag) out += literalText(el.children);
    else if (el.type === TYPE.plural || el.type === TYPE.select)
      for (const opt of Object.values(el.options)) out += " " + literalText(opt.value);
  }
  return out;
}

/** True when a message has Latin words of its own — a template like `{who} · {when}` has none. */
function hasLatinWords(message: string): boolean {
  try {
    return /[A-Za-z]{2}/.test(literalText(parse(message, { ignoreTag: true })));
  } catch {
    return /[A-Za-z]{2}/.test(message);
  }
}

export interface CatalogReport {
  /** In the source, not in the target. */
  missing: string[];
  /** In the target, not in the source (stale). */
  extra: string[];
  /** Keys whose target message uses different arguments than the source. */
  argumentMismatch: { key: string; source: string[]; target: string[] }[];
  /** Keys whose message (either side) is not valid ICU. */
  invalid: { key: string; side: "source" | "target"; error: string }[];
  /** Target equal to the source and containing Latin letters — probably untranslated (warning). */
  untranslated: string[];
}

export function compareCatalogs(
  source: Catalog,
  target: Catalog,
  opts?: { allowIdentical?: readonly string[] },
): CatalogReport {
  const allow = new Set(opts?.allowIdentical ?? []);
  const report: CatalogReport = {
    missing: [],
    extra: [],
    argumentMismatch: [],
    invalid: [],
    untranslated: [],
  };
  const args = (key: string, message: string, side: "source" | "target") => {
    try {
      return icuArguments(message);
    } catch (e) {
      report.invalid.push({ key, side, error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  };
  for (const [key, message] of Object.entries(source)) {
    const translated = target[key];
    const src = args(key, message, "source");
    if (translated === undefined || translated.trim() === "") {
      report.missing.push(key);
      continue;
    }
    const tgt = args(key, translated, "target");
    if (src && tgt && src.join("|") !== tgt.join("|"))
      report.argumentMismatch.push({ key, source: src, target: tgt });
    if (translated === message && hasLatinWords(message) && !allow.has(key))
      report.untranslated.push(key);
  }
  for (const key of Object.keys(target)) if (!(key in source)) report.extra.push(key);
  return report;
}

export interface HardcodedString {
  line: number;
  text: string;
  kind: "jsx-text" | "attribute" | "option";
}

/** Props whose string value is read by people (or screen readers). */
const TEXT_PROPS = [
  "aria-label",
  "aria-description",
  "accessibilityLabel",
  "accessibilityHint",
  "placeholder",
  "title",
  "label",
  "heading",
  "textValue",
  "alt",
  "description",
  "ariaLabel",
  "caption",
  "subtitle",
  "helper",
  "searchPlaceholder",
  "allLabel",
];
/** Object keys holding UI text in config objects (screen options, menu items). */
const TEXT_KEYS = [
  "title",
  "headerTitle",
  "tabBarLabel",
  "label",
  "placeholder",
  "description",
  "header",
  "ariaLabel",
  "caption",
  "subtitle",
  "helper",
];

/** Letters outside `${…}` interpolations — `${first} ${last}` alone is not copy. */
const hasWords = (s: string) => /\p{L}{2,}/u.test(s.replace(/\$\{[^}]*\}/g, ""));

export interface ScanOptions {
  /** Literal strings that are allowed (brand names, units). */
  allow?: readonly string[];
}

/** A catalog key held in a lookup table (`status: "console.x.y.z"`) is not UI text. */
const MESSAGE_KEY = /^[a-z][\w]*(?:\.[\w-]+){2,}$/;
/** `>` of a TS generic (`as Id<"team">`) can open a fake JSX text; real copy never reads like this. */
const TS_FRAGMENT =
  /\bas\s+[A-Z]\w*$|^[|,\]]|^\[|\w\.\w+\s+as\b|"\s*:|\?\s*"|\|\s*Id\b|Exclude$|^\d+\s*:\s*\w+\./;

/**
 * Finds user-facing strings written straight into a React/React Native source file.
 * Heuristic by design: JSX text between tags, string literals on text props
 * (`aria-label="…"`), and `title: "…"`-style option keys. A line containing
 * `i18n-ignore` is skipped.
 */
export function findHardcodedStrings(source: string, opts?: ScanOptions): HardcodedString[] {
  const allow = new Set(opts?.allow ?? []);
  const found: HardcodedString[] = [];
  const lines = source.split("\n");
  const lineAt = (index: number) => source.slice(0, index).split("\n").length;
  const ignored = (line: number) => lines[line - 1]?.includes("i18n-ignore") ?? false;
  const push = (index: number, text: string, kind: HardcodedString["kind"]) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (!t || !hasWords(t) || allow.has(t) || MESSAGE_KEY.test(t) || TS_FRAGMENT.test(t)) return;
    const line = lineAt(index);
    if (!ignored(line)) found.push({ line, text: t, kind });
  };

  // Comments hold prose, not UI: blank them out, keeping offsets (and so line numbers).
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, (m, pre: string) => pre + " ".repeat(m.length - pre.length));

  // JSX text: `>Some words<` — not after `=`/`-` (arrow, `->`), no code punctuation inside.
  for (const m of code.matchAll(/(?<![=-])>([^<>{}]+)</g)) {
    const text = m[1] ?? "";
    if (/[;=()`]|&&|\|\||=>/.test(text)) continue;
    push((m.index ?? 0) + 1 + (text.length - text.trimStart().length), text, "jsx-text");
  }

  const props = TEXT_PROPS.map((p) => p.replace("-", "\\-")).join("|");
  for (const m of code.matchAll(
    new RegExp(
      `(?<![\\w-])(?:${props})=(?:"([^"]*)"|'([^']*)'|\\{\\s*["'\`]([^"'\`]*)["'\`]\\s*\\})`,
      "g",
    ),
  ))
    push(m.index ?? 0, m[1] ?? m[2] ?? m[3] ?? "", "attribute");

  const keys = TEXT_KEYS.join("|");
  for (const m of code.matchAll(
    new RegExp(`(?<![\\w.])(?:${keys})\\s*:\\s*(?:"([^"]*)"|'([^']*)'|\`([^\`$]*)\`)`, "g"),
  ))
    push(m.index ?? 0, m[1] ?? m[2] ?? m[3] ?? "", "option");

  return found.sort((a, b) => a.line - b.line);
}

/** Keys passed as string literals to `t("…")` / `<T k="…">` in a source file. */
export function usedKeys(source: string): string[] {
  const keys = new Set<string>();
  for (const m of source.matchAll(/(?<![\w.])t\(\s*["']([\w.-]+)["']|<T\s+k=["']([\w.-]+)["']/g))
    keys.add((m[1] ?? m[2]) as string);
  return [...keys].sort();
}

/**
 * Keys that appear more than once in the same JSON object. `JSON.parse` silently keeps the
 * last one, so a duplicate hides a translation: scan the raw text instead. Nested keys are
 * reported as a dotted path. Assumes the text is valid JSON (it is parsed separately).
 */
export function duplicateKeys(json: string): string[] {
  const dupes = new Set<string>();
  // One frame per open container: an object's seen keys and its current key, or null for an array.
  const stack: { seen: Set<string> | null; last?: string }[] = [];
  for (let i = 0; i < json.length; i++) {
    const ch = json[i];
    if (ch === "{") stack.push({ seen: new Set() });
    else if (ch === "[") stack.push({ seen: null });
    else if (ch === "}" || ch === "]") stack.pop();
    else if (ch === '"') {
      let end = i + 1;
      while (end < json.length && json[end] !== '"') end += json[end] === "\\" ? 2 : 1;
      const raw = json.slice(i, end + 1);
      i = end;
      let next = end + 1;
      while (/\s/.test(json[next] ?? "")) next++;
      const frame = stack.at(-1);
      if (json[next] !== ":" || !frame?.seen) continue;
      const key = JSON.parse(raw) as string;
      const path = [...stack.slice(0, -1).map((f) => f.last), key]
        .filter((p): p is string => p !== undefined)
        .join(".");
      if (frame.seen.has(key)) dupes.add(path);
      frame.seen.add(key);
      frame.last = key;
    }
  }
  return [...dupes].sort();
}

/**
 * Legal and consent texts (CTO ruling of 29 Nov 2026): a machine-translated catalogue never
 * carries them, so each shows its approved text (English) until counsel or a native reader signs
 * the translation off. `check.config.json` `legalTexts` names them by pattern and by key, each
 * with its reason; `except` holds the keys a ruling put in every language.
 */
export interface LegalTexts {
  why: string;
  /** The catalogue that holds the approved text. */
  approvedLanguage: string;
  /** The catalogues that may not carry these keys (the machine-translated ones). */
  targets: readonly string[];
  patterns: readonly { match: string; why: string }[];
  /** Key → why. */
  keys: Readonly<Record<string, string>>;
  /** Key → the ruling that puts it in every language. */
  except: Readonly<Record<string, string>>;
}

/** The source keys `legal` names: a listed key or one a pattern matches, minus the exceptions. */
export function legalTextKeys(
  source: Catalog,
  legal: Pick<LegalTexts, "patterns" | "keys" | "except">,
): string[] {
  const patterns = legal.patterns.map((p) => new RegExp(p.match));
  return Object.keys(source).filter(
    (k) =>
      !Object.hasOwn(legal.except, k) &&
      (Object.hasOwn(legal.keys, k) || patterns.some((re) => re.test(k))),
  );
}

/** Legal keys a catalogue carries with words other than the approved text (it should carry none). */
export function translatedLegalTexts(
  source: Catalog,
  target: Catalog,
  legal: Pick<LegalTexts, "patterns" | "keys" | "except">,
): string[] {
  return legalTextKeys(source, legal).filter(
    (k) => Object.hasOwn(target, k) && target[k] !== source[k],
  );
}

import type { Catalog } from "./translator";

/*
 * Server text in the reader's language. Services and the shared validators write English
 * sentences (API errors, push / in-app copy, report labels); `locales/<lang>/server.json` holds
 * each one as `server.*` → the English text, with `{p0}`, `{p1}`… where the source interpolates a
 * value. `localizeServerText` maps an English sentence back to its key — exactly, or by pattern for
 * the ones with values — and returns the target language's text with the same values; anything
 * it does not know comes back unchanged. Plain `{pN}` substitution, not ICU: these sentences carry
 * no plurals.
 */

type Entry = { key: string; re: RegExp; args: string[]; literal: number };

const ARG = /\{p(\d+)\}/g;
const HAS_ARG = /\{p\d+\}/;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Built once per English catalog. */
const indexes = new WeakMap<Catalog, { exact: Map<string, string>; patterns: Entry[] }>();

function indexOf(source: Catalog) {
  const hit = indexes.get(source);
  if (hit) return hit;
  const exact = new Map<string, string>();
  const patterns: Entry[] = [];
  for (const [key, text] of Object.entries(source)) {
    if (!HAS_ARG.test(text)) {
      exact.set(text, key);
      continue;
    }
    const parts = text.split(ARG);
    // split with a capture group alternates literal / arg index: [lit, i, lit, i, lit]
    let re = "^";
    const args: string[] = [];
    for (let i = 0; i < parts.length; i++)
      if (i % 2 === 0) re += escape(parts[i]!);
      else {
        args.push(parts[i]!);
        re += "([\\s\\S]+?)"; // positional groups: older Hermes builds lack named groups
      }
    patterns.push({
      key,
      re: new RegExp(`${re}$`),
      args,
      literal: text.replace(ARG, "").length,
    });
  }
  // The most specific (longest literal) pattern wins.
  patterns.sort((a, b) => b.literal - a.literal);
  const index = { exact, patterns };
  indexes.set(source, index);
  return index;
}

const firstUpper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const firstLower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * `text` (an English server sentence) in `target`'s language; unchanged when `target` is null,
 * the sentence is unknown or its translation is missing.
 */
export function localizeServerText(
  text: string,
  source: Catalog,
  target: Catalog | null | undefined,
): string {
  if (!target || !text) return text;
  const { exact, patterns } = indexOf(source);
  // Callers sometimes capitalise the first letter; the catalog keeps the source's casing.
  for (const candidate of new Set([text, firstLower(text), firstUpper(text)])) {
    const key = exact.get(candidate);
    if (key && target[key]) return target[key]!;
  }
  for (const p of patterns) {
    const m = p.re.exec(text) ?? p.re.exec(firstLower(text)) ?? p.re.exec(firstUpper(text));
    if (!m) continue;
    const message = target[p.key];
    if (!message) return text;
    return message.replace(ARG, (whole, i: string) => {
      const at = p.args.indexOf(i);
      return at < 0 ? whole : (m[at + 1] ?? whole);
    });
  }
  return text;
}

/** `{p0}`… arguments a server message uses (sorted, unique). */
export function serverTextArguments(message: string): string[] {
  return [...new Set([...message.matchAll(ARG)].map((m) => `p${m[1]}`))].sort();
}

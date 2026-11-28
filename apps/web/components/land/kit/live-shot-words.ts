/**
 * A live screen in the visitor's language (ui.md 5e Frames, "Product pictures speak the visitor's
 * language", owner 28 Nov). A generated screen (`lib/marketing/live-shots/generated/**`, drawn by
 * `LiveShot`) is the design board's markup in English. Its words are looked up by their exact
 * English text in the page's website dictionary, the same lookup as the content
 * (`lib/marketing/content/translate.ts`): every text node and the `aria-label`, `title`, `alt` and
 * `placeholder` attributes. Markup, classes, numbers and times are never touched.
 *
 * Not words (kept as they are, and never owed a translation): text with no letters (times, counts,
 * amounts), and text whose only letters are codes in capitals and digits ("AED 1,050.00", "U14",
 * "SHO", "50 BK": a currency code, an age group, a stat code). Everything else is a word: a word
 * with no entry stays English and is reported in `missing` (the test
 * `scripts/mockup-words.test.mjs` requires none on the home's screens, in every language).
 */

/**
 * The sense a screen's short words carry where one English word has two (the dictionary is keyed by
 * the exact English text): a word is first looked up as "<word> (<context>)", then as itself.
 * "Collected" on a money screen is money taken in, not a child picked up; "Plan" on the medical card
 * is the emergency plan, not a price plan.
 */
const SHOT_CONTEXT: Readonly<Record<string, string>> = {
  "home/academy-charts": "money",
  "home/cap-ledger": "money",
  "home/cap-medical": "medical",
};

/** The context of a screen's words, if it has one (`SHOT_CONTEXT`). */
export function shotContext(name: string): string | undefined {
  return Object.hasOwn(SHOT_CONTEXT, name) ? SHOT_CONTEXT[name] : undefined;
}

/** The attributes whose value is read aloud or shown as text. */
const TEXT_ATTRS = /\s(aria-label|title|alt|placeholder)="([^"]*)"/g;

/** A token that is a code, not a word: capitals, digits and number punctuation only. */
const CODE_TOKEN = /^[A-Z0-9.,:;+\-−–/%()·]+$/;

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&nbsp;": " ",
};

/** The text of an HTML text node or attribute value (the entities the generator writes). */
export function decodeText(s: string): string {
  return s.replace(/&(?:amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => ENTITIES[m] ?? m);
}

/** Text written back into markup: `&`, `<`, `>` (and `"` in an attribute) escaped. */
export function encodeText(s: string, attr = false): string {
  const out = s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return attr ? out.replace(/"/g, "&quot;") : out;
}

/** Whether a piece of screen text is words (owed a translation) rather than numbers and codes. */
export function isScreenWords(text: string): boolean {
  const words = text
    .split(/\s+/)
    .filter((t) => t && !CODE_TOKEN.test(t))
    .join(" ");
  return /\p{L}/u.test(words);
}

/** The markup outside `<style>` and `<script>` blocks, as [text, isMarkup] chunks. */
function chunks(html: string): [string, boolean][] {
  const out: [string, boolean][] = [];
  const re = /<(style|script)\b[\s\S]*?<\/\1>/gi;
  let at = 0;
  for (const m of html.matchAll(re)) {
    out.push([html.slice(at, m.index), true], [m[0], false]);
    at = m.index + m[0].length;
  }
  out.push([html.slice(at), true]);
  return out;
}

/** Every piece of words on a screen (decoded, trimmed, whitespace collapsed), in order, once each. */
export function shotTexts(html: string): string[] {
  const seen = new Set<string>();
  for (const [part, isMarkup] of chunks(html)) {
    if (!isMarkup) continue;
    for (const m of part.matchAll(/>([^<]+)</g)) {
      const t = decodeText(m[1]).replace(/\s+/g, " ").trim();
      if (t && isScreenWords(t)) seen.add(t);
    }
    for (const m of part.matchAll(TEXT_ATTRS)) {
      const t = decodeText(m[2]).replace(/\s+/g, " ").trim();
      if (t && isScreenWords(t)) seen.add(t);
    }
  }
  return [...seen];
}

export interface LocalizedShot {
  html: string;
  /** Words with no entry in `strings`, kept in English. */
  missing: string[];
}

/**
 * The screen's markup with its words from `strings` (English text → translation). Leading and
 * trailing whitespace of a text node is kept, so the layout's spacing does not change.
 */
export function localizeShotHtml(
  html: string,
  strings: Readonly<Record<string, string>>,
  context?: string,
): LocalizedShot {
  const missing = new Set<string>();
  const look = (raw: string): string | null => {
    const t = decodeText(raw).replace(/\s+/g, " ").trim();
    if (!t || !isScreenWords(t)) return null;
    const inContext = context === undefined ? undefined : `${t} (${context})`;
    const hit =
      inContext !== undefined && Object.hasOwn(strings, inContext)
        ? strings[inContext]
        : Object.hasOwn(strings, t)
          ? strings[t]
          : undefined;
    if (hit === undefined) {
      missing.add(t);
      return null;
    }
    return hit;
  };
  const out = chunks(html)
    .map(([part, isMarkup]) => {
      if (!isMarkup) return part;
      return part
        .replace(/>([^<]+)</g, (m, text: string) => {
          const hit = look(text);
          if (hit === null) return m;
          const lead = /^\s*/.exec(text)?.[0] ?? "";
          const trail = /\s*$/.exec(text)?.[0] ?? "";
          return `>${lead}${encodeText(hit)}${trail}<`;
        })
        .replace(TEXT_ATTRS, (m, name: string, value: string) => {
          const hit = look(value);
          return hit === null ? m : ` ${name}="${encodeText(hit, true)}"`;
        });
    })
    .join("");
  return { html: out, missing: [...missing] };
}

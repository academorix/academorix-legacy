/*
 * Matched words in a found row (R9): the words typed, wherever they sit in the text, case and
 * accents ignored. Pure, so it is tested (`scripts/command-center.test.mjs`).
 */

export interface MarkedPart {
  text: string;
  mark: boolean;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The distinct words of a search term, longest first (so "ann" wins over "an"). */
export function searchWords(term: string): string[] {
  return [...new Set(term.trim().split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length);
}

/**
 * Split `text` into parts, the matched ones flagged. Accent-insensitive: both sides are folded
 * one character at a time, so the parts always add up to the original text.
 */
export function splitMarks(text: string, term: string): MarkedPart[] {
  const words = searchWords(term).map((w) => fold(w));
  if (!words.length || !text) return [{ text, mark: false }];
  const folded = [...text].map(fold);
  const flat = folded.join("");
  // Offsets in `flat` back to character indexes in `text`.
  const owner: number[] = [];
  folded.forEach((f, i) => {
    for (let k = 0; k < f.length; k++) owner.push(i);
  });
  const re = new RegExp(words.map(escape).join("|"), "g");
  const chars = [...text];
  const flags = Array.from({ length: chars.length }, () => false);
  for (const m of flat.matchAll(re)) {
    if (!m[0]) continue;
    for (let k = m.index; k < m.index + m[0].length; k++) flags[owner[k]!] = true;
  }
  const parts: MarkedPart[] = [];
  chars.forEach((c, i) => {
    const last = parts[parts.length - 1];
    if (last && last.mark === flags[i]) last.text += c;
    else parts.push({ text: c, mark: flags[i]! });
  });
  return parts;
}

function fold(ch: string): string {
  const base = ch
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  return base || ch.toLowerCase();
}

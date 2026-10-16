/**
 * Figentra file contract:
 * Purpose: turn ElevenLabs character alignment into word timings ({ text, startMs, endMs }[]) for the Captions
 *          component. Pure, so it is unit-tested.
 * Scope: apps/reels scripts.
 * Owner: docs-governance
 * Secrets: forbidden
 */

/**
 * `alignment` = { characters, character_start_times_seconds, character_end_times_seconds } (with-timestamps API).
 * Whitespace splits words; punctuation stays on its word. Throws when the three arrays differ in length.
 */
export function alignmentToWords(alignment) {
  const {
    characters: c,
    character_start_times_seconds: s,
    character_end_times_seconds: e,
  } = alignment;
  if (c.length !== s.length || c.length !== e.length)
    throw new Error("alignment arrays differ in length");
  const words = [];
  let text = "";
  let start = 0;
  let end = 0;
  const push = () => {
    if (text)
      words.push({ text, startMs: Math.round(start * 1000), endMs: Math.round(end * 1000) });
    text = "";
  };
  for (let i = 0; i < c.length; i++) {
    if (/\s/.test(c[i])) {
      push();
      continue;
    }
    if (!text) start = s[i];
    text += c[i];
    end = e[i];
  }
  push();
  return words;
}

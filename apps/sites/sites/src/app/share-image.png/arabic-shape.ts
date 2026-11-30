/**
 * A copy of apps/academorix/landing/src/functions/marketing/og/arabic-shape.function.ts (the sites app cannot import the web app);
 * keep the two in step.
 *
 * Arabic text for Satori (`next/og`). Satori measures an Arabic word by its unjoined letters
 * but draws the joined ones, so boxes come out too wide and lines misalign; it also has no
 * bidi, so right-to-left runs mix badly with Latin words and numbers.
 *
 * The share cards therefore pre-shape Arabic themselves: each letter becomes its contextual
 * Presentation Forms-B code point (isolated / final / initial / medial, plus the lam-alef
 * ligatures), diacritics are dropped, and the word is reversed into visual order. Satori then
 * measures and draws the same glyphs left to right. Words are laid out by the caller as
 * separate flex items in `row-reverse`, which gives right-to-left line order and wrapping.
 * Changa and Tajawal carry the joined Presentation Forms-B glyphs; an isolated letter stays
 * its base code point (the fonts map no isolated form, and the base glyph is that form).
 */

/** Presentation Forms-B, per base letter: [isolated, final, initial?, medial?]. */
const FORMS: Record<number, readonly number[]> = {
  0x0621: [0xfe80],
  0x0622: [0xfe81, 0xfe82],
  0x0623: [0xfe83, 0xfe84],
  0x0624: [0xfe85, 0xfe86],
  0x0625: [0xfe87, 0xfe88],
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c],
  0x0627: [0xfe8d, 0xfe8e],
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92],
  0x0629: [0xfe93, 0xfe94],
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98],
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c],
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0],
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4],
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8],
  0x062f: [0xfea9, 0xfeaa],
  0x0630: [0xfeab, 0xfeac],
  0x0631: [0xfead, 0xfeae],
  0x0632: [0xfeaf, 0xfeb0],
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4],
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8],
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc],
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0],
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4],
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8],
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc],
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0],
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4],
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8],
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc],
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0],
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4],
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8],
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec],
  0x0648: [0xfeed, 0xfeee],
  0x0649: [0xfeef, 0xfef0],
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4],
};

/** Lam + alef ligatures: alef variant → [isolated, final]. */
const LAM_ALEF: Record<number, readonly [number, number]> = {
  0x0622: [0xfef5, 0xfef6],
  0x0623: [0xfef7, 0xfef8],
  0x0625: [0xfef9, 0xfefa],
  0x0627: [0xfefb, 0xfefc],
};

const LAM = 0x0644;
const TATWEEL = 0x0640;
/** Harakat, Quranic marks and superscript alef: dropped (Satori cannot stack them). */
const DIACRITIC = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const ARABIC = /[؀-ۿ]/;
/** Punctuation that trails an Arabic word and has to move to its visual left. */
const TRAILING = /^(.*?)([.,!?:;،؛؟۔…"'»)]+)$/u;

/** A letter that connects to the letter before it: tatweel, or any letter with a final form (not the lone hamza). */
const joins = (c: number | undefined) =>
  c !== undefined && (c === TATWEEL || (FORMS[c]?.length ?? 0) >= 2);
/** A letter that connects to the letter after it (dual-joining, or tatweel). */
const joinsNext = (c: number | undefined) =>
  c !== undefined && (c === TATWEEL || (FORMS[c]?.length ?? 0) === 4);

/** True when `text` contains Arabic letters. */
export function hasArabic(text: string): boolean {
  return ARABIC.test(text);
}

/** Mirrored pairs for punctuation that moves to the other end of a right-to-left word. */
const MIRROR: Record<string, string> = {
  "(": ")",
  ")": "(",
  "«": "»",
  "»": "«",
  "[": "]",
  "]": "[",
};
const mirror = (s: string) =>
  [...s]
    .reverse()
    .map((ch) => MIRROR[ch] ?? ch)
    .join("");
const LEADING = /^([(«["']+)(.*)$/u;

/**
 * One word of right-to-left text as visual (left-to-right) pieces. Joined letters become their
 * Presentation Forms-B code points and are grouped into one piece; an isolated letter keeps
 * its base code point and is its own piece — Satori reorders base Arabic letters, and a piece
 * of one letter has nothing to reorder. Trailing punctuation moves to the visual left and
 * leading brackets to the visual right (mirrored), as bidi would place them.
 */
export function shapeRtlWord(word: string): string[] {
  const trailing = TRAILING.exec(word);
  let core = trailing ? trailing[1]! : word;
  const leading = LEADING.exec(core);
  if (leading) core = leading[2]!;
  const pieces: string[] = [];
  if (trailing) pieces.push(mirror(trailing[2]!));
  if (!hasArabic(core)) {
    if (core) pieces.push(core);
  } else {
    const cps = [...core.replace(DIACRITIC, "")].map((ch) => ch.codePointAt(0)!);
    // Logical-order glyph runs; `true` marks a run of joined presentation forms.
    const runs: { joined: boolean; cps: number[] }[] = [];
    const push = (cp: number, joined: boolean) => {
      const last = runs[runs.length - 1];
      if (joined && last?.joined) last.cps.push(cp);
      else runs.push({ joined, cps: [cp] });
    };
    for (let i = 0; i < cps.length; i++) {
      const c = cps[i]!;
      const joinPrev = joins(c) && joinsNext(cps[i - 1]);
      const next = cps[i + 1];
      const lig = c === LAM && next !== undefined ? LAM_ALEF[next] : undefined;
      if (lig) {
        push(joinPrev ? lig[1] : lig[0], true);
        i++;
        continue;
      }
      const forms = FORMS[c];
      const joinNext = !!forms && forms.length === 4 && joins(next);
      const form = joinPrev && joinNext ? 3 : joinPrev ? 1 : joinNext ? 2 : 0;
      // The fonts map no isolated presentation forms; the base letter is that glyph.
      if (!forms || form === 0) push(c, false);
      else push(forms[form]!, true);
    }
    for (const run of runs.reverse()) pieces.push(String.fromCodePoint(...run.cps.reverse()));
  }
  if (leading) pieces.push(mirror(leading[1]!));
  return pieces;
}

/** Right-to-left text as words (in reading order) of visual pieces, for a `row-reverse` line. */
export function rtlWords(text: string): string[][] {
  return text.split(/\s+/).filter(Boolean).map(shapeRtlWord);
}

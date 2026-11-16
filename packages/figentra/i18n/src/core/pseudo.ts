import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";

/**
 * QA pseudo-locales. `accent` swaps letters for accented look-alikes, pads ~35% for German-
 * length growth and brackets the string — a hard-coded string, a clipped label or a
 * concatenation shows up at a glance. `bidi` wraps every word in RTL override marks so an
 * English build lays out right-to-left (mirroring bugs without reading Arabic).
 * ICU arguments, plural/select keywords and tags are never touched.
 */
export type PseudoMode = "accent" | "bidi";

const ACCENTS: Readonly<Record<string, string>> = {
  a: "á",
  b: "ƀ",
  c: "ç",
  d: "ð",
  e: "é",
  f: "ƒ",
  g: "ĝ",
  h: "ĥ",
  i: "î",
  j: "ĵ",
  k: "ķ",
  l: "ļ",
  m: "ɱ",
  n: "ñ",
  o: "ö",
  p: "þ",
  q: "ǫ",
  r: "ŕ",
  s: "š",
  t: "ţ",
  u: "û",
  v: "ṽ",
  w: "ŵ",
  x: "ẋ",
  y: "ý",
  z: "ž",
  A: "Å",
  B: "Ɓ",
  C: "Ç",
  D: "Ð",
  E: "É",
  F: "Ƒ",
  G: "Ĝ",
  H: "Ĥ",
  I: "Î",
  J: "Ĵ",
  K: "Ķ",
  L: "Ļ",
  M: "Ṁ",
  N: "Ñ",
  O: "Ö",
  P: "Þ",
  Q: "Ǫ",
  R: "Ŕ",
  S: "Š",
  T: "Ţ",
  U: "Û",
  V: "Ṽ",
  W: "Ŵ",
  X: "Ẋ",
  Y: "Ý",
  Z: "Ž",
};

const RLO = "‮";
const PDF = "‬";

function transformText(text: string, mode: PseudoMode): string {
  if (mode === "bidi") return text.replace(/[A-Za-z]+/g, (w) => `${RLO}${w}${PDF}`);
  return text.replace(/[A-Za-z]/g, (ch) => ACCENTS[ch] ?? ch);
}

function transformElements(els: MessageFormatElement[], mode: PseudoMode): MessageFormatElement[] {
  return els.map((el) => {
    switch (el.type) {
      case TYPE.literal:
        return { ...el, value: transformText(el.value, mode) };
      case TYPE.plural:
      case TYPE.select: {
        const options: typeof el.options = {};
        for (const [k, opt] of Object.entries(el.options)) {
          options[k] = { ...opt, value: transformElements(opt.value, mode) };
        }
        return { ...el, options };
      }
      case TYPE.tag:
        return { ...el, children: transformElements(el.children, mode) };
      default:
        return el;
    }
  });
}

function literalLength(els: readonly MessageFormatElement[]): number {
  let n = 0;
  for (const el of els) if (el.type === TYPE.literal) n += el.value.length;
  return n;
}

/**
 * The padding that stands for text growth: `~` in runs of five split by spaces, so a line can wrap
 * inside it as real longer words and sentences do (one long run would force a horizontal scroll that
 * no translation would cause).
 */
function padding(length: number): string {
  const n = Math.max(1, Math.round(length * 0.35));
  return "~".repeat(n).replace(/(~{5})(?=~)/g, "$1 ");
}

/** The pseudo-localised AST for `message` (hand it straight to IntlMessageFormat). */
export function pseudoLocalizeAst(message: string, mode: PseudoMode): MessageFormatElement[] {
  const ast = transformElements(parse(message, { ignoreTag: true }), mode);
  if (mode === "bidi") return ast;
  const pad = padding(literalLength(ast));
  return [
    { type: TYPE.literal, value: "[" },
    ...ast,
    { type: TYPE.literal, value: ` ${pad}]` },
  ] as MessageFormatElement[];
}

/** A plain (argument-free) string, pseudo-localised — for tests and for text outside the catalog. */
export function pseudoLocalize(text: string, mode: PseudoMode = "accent"): string {
  const out = transformText(text, mode);
  if (mode === "bidi") return out;
  return `[${out} ${padding(text.length)}]`;
}

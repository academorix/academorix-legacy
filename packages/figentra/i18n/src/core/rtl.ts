/*
 * Direction helpers. Layout should use logical properties (`ms-*`, `ps-*`, `start-*`,
 * `text-start`, RN `marginStart`); these helpers cover what logical CSS can't: a transform, an
 * icon that points "forward", a chart's left/right padding, text isolation for mixed scripts.
 */

export type Direction = "ltr" | "rtl";
export type LogicalSide = "start" | "end";
export type PhysicalSide = "left" | "right";

/** ISO 639 languages written right-to-left (primary subtag). */
const RTL_LANGUAGES = new Set([
  "ar",
  "arc",
  "ckb",
  "dv",
  "fa",
  "he",
  "iw",
  "ku",
  "ps",
  "sd",
  "ug",
  "ur",
  "yi",
]);

/** The primary language subtag: "ar-SA-u-nu-latn" → "ar". */
export function languageOf(locale: string): string {
  return (locale.split(/[-_]/)[0] ?? locale).toLowerCase();
}

export function isRtlLocale(locale: string): boolean {
  return RTL_LANGUAGES.has(languageOf(locale));
}

export function dirOf(locale: string): Direction {
  return isRtlLocale(locale) ? "rtl" : "ltr";
}

/** `start` → `left` in LTR, `right` in RTL. */
export function physicalSide(side: LogicalSide, dir: Direction): PhysicalSide {
  return (side === "start") === (dir === "ltr") ? "left" : "right";
}

/** `left` → `start` in LTR, `end` in RTL. */
export function logicalSide(side: PhysicalSide, dir: Direction): LogicalSide {
  return (side === "left") === (dir === "ltr") ? "start" : "end";
}

/** 1 in LTR, -1 in RTL — multiply an x offset or use as `scaleX` to mirror a directional icon. */
export function flipX(dir: Direction): 1 | -1 {
  return dir === "rtl" ? -1 : 1;
}

/** The physical way "forward" (next, open, drill-in) points: a chevron-right in LTR, left in RTL. */
export function forwardSide(dir: Direction): PhysicalSide {
  return dir === "rtl" ? "left" : "right";
}

/** The physical way "back" points. */
export function backSide(dir: Direction): PhysicalSide {
  return dir === "rtl" ? "right" : "left";
}

const SWAP: Readonly<Record<string, string>> = {
  left: "right",
  right: "left",
  Left: "Right",
  Right: "Left",
};

/**
 * Mirrors a physical style/props object for RTL: `left`↔`right`, `paddingLeft`↔`paddingRight`,
 * `marginLeft`↔`marginRight`, `borderTopLeftRadius`↔`borderTopRightRadius` … Values are kept;
 * only the keys swap. Returns the input unchanged in LTR.
 */
export function mirrorKeys<T extends Record<string, unknown>>(style: T, dir: Direction): T {
  if (dir === "ltr") return style;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(style)) {
    out[k.replace(/left|right|Left|Right/g, (m) => SWAP[m] ?? m)] = v;
  }
  return out as T;
}

/** Unicode first-strong isolate: keeps a name or number from reordering the sentence around it. */
export function isolate(text: string): string {
  return `⁨${text}⁩`;
}

/**
 * Directional isolate (LRI or RLI … PDI): the text runs `dir` and cannot reorder what is around
 * it, the plain-text form of `<bdi dir="…">` / `unicode-bidi: isolate`. For text in another
 * language than the page, such as an English fallback inside a Persian screen.
 */
export function isolateAs(text: string, dir: Direction): string {
  return `${dir === "rtl" ? "\u2067" : "\u2066"}${text}\u2069`;
}

/** The text inside one `isolateAs` wrapper, or the text unchanged when it is not wrapped. */
export function unwrapIsolate(text: string): string {
  return /^[\u2066\u2067][\s\S]*\u2069$/.test(text) ? text.slice(1, -1) : text;
}

/** Strips the bidi control characters `isolate` and the bidi pseudo-locale add. */
export function stripBidiControls(text: string): string {
  return text.replace(/[‎‏‪-‮⁦-⁩]/g, "");
}

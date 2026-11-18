/*
 * The Vetted Font List as a definition the app passes in (factories, not literals: this package
 * names no typeface). Each face declares the scripts it covers; a missing script is paired with
 * the declared fallback stack (requirement 10.3).
 */

export type Script = "latin" | "arabic" | "cyrillic";
export const SCRIPTS: readonly Script[] = ["latin", "arabic", "cyrillic"];

export interface FontDefinition {
  id: string;
  /** Display name of the face (a proper noun; not translated). */
  label: string;
  /** CSS family name of the text face. */
  family: string;
  /** Optional display face (titles); defaults to the text face. */
  displayFamily?: string;
  scripts: readonly Script[];
  licence: string;
}

export interface FontSet {
  /** The baseline stacks, used for every script a chosen face lacks. */
  baseline: { sans: string; display: string; arabic: string; arabicDisplay: string };
  /** The vetted faces by id. */
  byId: ReadonlyMap<string, FontDefinition>;
  list: readonly FontDefinition[];
}

export interface FontStacks {
  sans: string;
  display: string;
  arabic: string;
  arabicDisplay: string;
}

export function defineFonts(def: {
  baseline: FontSet["baseline"];
  fonts: readonly FontDefinition[];
}): FontSet {
  const byId = new Map<string, FontDefinition>();
  for (const f of def.fonts) {
    if (byId.has(f.id)) throw new Error(`duplicate font id ${f.id}`);
    if (!f.scripts.includes("latin") && !f.scripts.includes("arabic"))
      throw new Error(`font ${f.id} covers neither latin nor arabic`);
    byId.set(f.id, f);
  }
  return { baseline: def.baseline, byId, list: def.fonts };
}

const quote = (family: string) => `"${family.replace(/"/g, "")}"`;
/** The first family of a stack, as written (with its quotes). */
const lead = (stack: string) => stack.split(",")[0]!.trim();

/**
 * The stacks for a font id (null → baseline). The face leads only the scripts it covers. A face
 * without Arabic keeps the baseline's Arabic face right after it in the Latin stacks, so Arabic
 * words inside Latin text still find their face (lead verdict Z6).
 */
export function fontStacks(fonts: FontSet, fontId: string | null): FontStacks {
  const f = fontId ? fonts.byId.get(fontId) : undefined;
  if (!f) return { ...fonts.baseline };
  const display = f.displayFamily ?? f.family;
  const latin = f.scripts.includes("latin");
  const arabic = f.scripts.includes("arabic");
  const keepArabic = (stack: string) => (arabic ? "" : `${stack}, `);
  return {
    sans: latin
      ? `${quote(f.family)}, ${keepArabic(lead(fonts.baseline.arabic))}${fonts.baseline.sans}`
      : fonts.baseline.sans,
    display: latin
      ? `${quote(display)}, ${keepArabic(lead(fonts.baseline.arabicDisplay))}${fonts.baseline.display}`
      : fonts.baseline.display,
    arabic: arabic ? `${quote(f.family)}, ${fonts.baseline.arabic}` : fonts.baseline.arabic,
    arabicDisplay: arabic
      ? `${quote(display)}, ${fonts.baseline.arabicDisplay}`
      : fonts.baseline.arabicDisplay,
  };
}

/** Scripts a face lacks (shown as a label on the option, 10.3). */
export const missingScripts = (f: FontDefinition): Script[] =>
  SCRIPTS.filter((s) => !f.scripts.includes(s));

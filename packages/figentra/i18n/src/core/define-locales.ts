import type { Digits } from "./format";
import type { PseudoMode } from "./pseudo";
import { dirOf, languageOf, type Direction } from "./rtl";

/**
 * Who has read a catalogue: "machine" (machine-translated, native review pending) or "native" (a
 * native reader signed it off). Tooling lists the unreviewed ones with `machineTranslatedLocales`.
 */
export type LocaleReview = "machine" | "native";

/**
 * One UI language. The package ships the factory; the app (or a definitions file) holds the
 * actual list — so no locale code is a closed type in the core.
 */
export interface LocaleDefinition {
  /** English name ("Arabic"), for settings rows and screen readers. */
  label: string;
  /** The language's own name ("العربية"). */
  nativeLabel: string;
  /** Defaults to the script direction of the code's language. */
  dir?: Direction;
  /** The catalog this locale reads; defaults to the locale's own code. Pseudo-locales point at a real one. */
  catalog?: string;
  /** Digits used unless the person picks otherwise. Default "latn" (Western). */
  digits?: Digits;
  /** A QA pseudo-locale: the base catalog, transformed. */
  pseudo?: PseudoMode;
  /** Hidden from production pickers (pseudo-locales). */
  qa?: boolean;
  /** Labelled "beta" in pickers until a native speaker has reviewed the catalog. */
  beta?: boolean;
  /** Who has read the catalogue; absent when nothing is recorded. */
  review?: LocaleReview;
  /** What the review state means for this catalogue (what is pending, which ruling). */
  reviewNote?: string;
}

export interface ResolvedLocale<L extends string = string> extends Required<
  Omit<LocaleDefinition, "pseudo" | "review" | "reviewNote">
> {
  code: L;
  pseudo: PseudoMode | null;
  /** Null when nothing is recorded. */
  review: LocaleReview | null;
  reviewNote: string | null;
}

export interface LocaleSet<L extends string = string> {
  readonly codes: readonly L[];
  readonly defaultLocale: L;
  get(code: L): ResolvedLocale<L>;
  isLocale(value: unknown): value is L;
  /**
   * Best match for an arbitrary tag ("ar-SA", "en_GB", navigator.language, a stored value):
   * exact code, then same language, then the default.
   */
  resolve(input: string | null | undefined): L;
  /** The pickable locales (QA pseudo-locales only when `includeQa`). */
  list(opts?: { includeQa?: boolean }): readonly ResolvedLocale<L>[];
}

export function defineLocales<const D extends Readonly<Record<string, LocaleDefinition>>>(
  definitions: D,
  options: { defaultLocale: Extract<keyof D, string> },
): LocaleSet<Extract<keyof D, string>> {
  type L = Extract<keyof D, string>;
  const codes = Object.keys(definitions) as L[];
  if (!codes.includes(options.defaultLocale))
    throw new Error(`defineLocales: default "${options.defaultLocale}" is not defined`);

  const resolved = new Map<L, ResolvedLocale<L>>(
    codes.map((code) => {
      const d = definitions[code] as LocaleDefinition;
      const catalog = d.catalog ?? code;
      return [
        code,
        {
          code,
          label: d.label,
          nativeLabel: d.nativeLabel,
          dir: d.dir ?? dirOf(code),
          catalog,
          digits: d.digits ?? "latn",
          pseudo: d.pseudo ?? null,
          qa: d.qa ?? false,
          beta: d.beta ?? false,
          review: d.review ?? null,
          reviewNote: d.reviewNote ?? null,
        },
      ];
    }),
  );

  const isLocale = (v: unknown): v is L => typeof v === "string" && resolved.has(v as L);

  return {
    codes,
    defaultLocale: options.defaultLocale,
    get: (code) => {
      const r = resolved.get(code);
      if (!r) throw new Error(`Unknown locale "${code}"`);
      return r;
    },
    isLocale,
    resolve(input) {
      if (!input) return options.defaultLocale;
      const tag = input.replace("_", "-");
      if (isLocale(tag)) return tag;
      // "tl" is Tagalog, which the Filipino catalog covers; "zh-CN", "pt-PT" and the like read the catalog of their language.
      const lang = languageOf(tag) === "tl" ? "fil" : languageOf(tag);
      return (
        codes.find((c) => c === lang && !resolved.get(c)?.qa) ??
        codes.find((c) => languageOf(c) === lang && !resolved.get(c)?.qa) ??
        options.defaultLocale
      );
    },
    list: (opts) => [...resolved.values()].filter((r) => opts?.includeQa || !r.qa),
  };
}

/**
 * Whose words a catalogue shows for legal and consent text (CTO rulings of 29 Nov 2026), failing
 * closed: "own" (its own translation) only when a native review is recorded (`review: "native"`,
 * with who signed it off in `reviewNote`); "approved" (the approved language, English) when it is
 * machine-translated or nothing is recorded. Ordinary UI text is not affected.
 */
export function legalTextWords(locale: Pick<ResolvedLocale, "review">): "approved" | "own" {
  return locale.review === "native" ? "own" : "approved";
}

/**
 * The codes whose catalogue shows the approved language for legal and consent text, in list order:
 * machine-translated, or with no native review recorded (`legalTextWords` "approved"). A QA
 * pseudo-locale transforms the source catalogue, so it is never listed.
 */
export function machineTranslatedLocales<L extends string>(set: LocaleSet<L>): L[] {
  return set
    .list({ includeQa: true })
    .filter((l) => l.pseudo === null && legalTextWords(l) === "approved")
    .map((l) => l.code);
}

import IntlMessageFormat from "intl-messageformat";

import { ensurePluralRules } from "./plural-rules";
import { pseudoLocalizeAst, type PseudoMode } from "./pseudo";
import { dirOf, isolateAs, type Direction } from "./rtl";

/** A flat catalog: dotted key → ICU message. */
export type Catalog = Readonly<Record<string, string>>;
/** The keys of a catalog, as a string-literal union (`MessageKey<typeof en>`). */
export type MessageKey<C extends Catalog> = Extract<keyof C, string>;
export type MessageValue = string | number | boolean | Date | null | undefined;
export type MessageValues = Readonly<Record<string, MessageValue>>;

export interface Translate<K extends string = string> {
  (key: K, values?: MessageValues): string;
  /** Whether the key has a message in the active catalog, its fallback or the overrides. */
  has(key: string): boolean;
  /** For keys built at runtime (`nav.${id}`): the message, or `fallback` when the key is unknown. */
  dynamic(key: string, fallback: string, values?: MessageValues): string;
  /**
   * The language of the text the key shows when it is not the page's: the fallback catalogue's
   * (`fallbackLocale`) when the active catalogue lacks the key. Null when the key shows the active
   * language, an override, or nothing. Renderers mark such text `lang` + `dir` (`<T>`).
   */
  langOf(key: string): string | null;
}

export interface TranslatorOptions {
  /** Tag used for plural rules and `{n, number}` inside messages (`resolveFormatLocale`). */
  locale: string;
  messages: Catalog;
  /** Read when `messages` lacks a key (the source language). */
  fallback?: Catalog;
  /**
   * The language of `fallback` when it is not the active catalogue's ("en" under Persian). A
   * fallback message then reports it (`langOf`), and when its direction is not `dir` it comes back
   * isolated in its own direction (`isolateAs`), so English inside a right-to-left page keeps its
   * order and leaves the sentence around it alone. Unset: fallback text is not marked.
   */
  fallbackLocale?: string | null;
  /** The page's direction (default "ltr"). */
  dir?: Direction;
  /** Wins over both catalogs — tenant labels ("Campus", "Squad"). */
  overrides?: Catalog;
  pseudo?: PseudoMode | null;
  /** Called once per missing key (dev warnings, telemetry). */
  onMissing?: (key: string) => void;
  /**
   * What `t` returns for a key no catalog holds (default: the key itself). An app whose catalogs
   * load in parts returns "" while a part is still out, so a raw key never shows.
   */
  missingText?: (key: string) => string;
}

/** `{name}` substitution only — the last resort when a message can't be formatted at all. */
function naiveFormat(message: string, values?: MessageValues): string {
  return message.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (m, name: string) => {
    const v = values?.[name];
    return v === undefined || v === null ? m : String(v);
  });
}

export function createTranslator<K extends string = string>(
  options: TranslatorOptions,
): Translate<K> {
  const { locale, messages, fallback, overrides, pseudo, onMissing, missingText } = options;
  const fallbackLocale = options.fallbackLocale ?? null;
  const fallbackDir = fallbackLocale ? dirOf(fallbackLocale) : null;
  const isolateFallback = fallbackDir !== null && fallbackDir !== (options.dir ?? "ltr");
  // Hermes has no Intl.PluralRules: without it every `{n, plural, …}` would come out raw.
  ensurePluralRules();
  const compiled = new Map<string, IntlMessageFormat>();
  const missing = new Set<string>();

  const lookup = (key: string): string | undefined =>
    overrides?.[key] ?? messages[key] ?? fallback?.[key];
  /** Whether the key's message is the fallback catalogue's (the active one and overrides lack it). */
  const fromFallback = (key: string): boolean =>
    fallbackLocale !== null &&
    overrides?.[key] === undefined &&
    messages[key] === undefined &&
    fallback?.[key] !== undefined;
  /** Fallback text inside a page of the other direction comes back isolated in its own. */
  const mark = (key: string, text: string): string =>
    isolateFallback && fallbackDir && fromFallback(key) ? isolateAs(text, fallbackDir) : text;

  const format = (key: string, message: string, values?: MessageValues): string => {
    let mf = compiled.get(key);
    try {
      if (!mf) {
        mf = new IntlMessageFormat(
          pseudo ? pseudoLocalizeAst(message, pseudo) : message,
          locale,
          undefined,
          { ignoreTag: true },
        );
        compiled.set(key, mf);
      }
      return String(mf.format(values as Record<string, MessageValue>));
    } catch {
      return naiveFormat(message, values);
    }
  };

  const t = ((key: K, values?: MessageValues) => {
    const message = lookup(key);
    if (message === undefined) {
      if (!missing.has(key)) {
        missing.add(key);
        onMissing?.(key);
      }
      return missingText ? missingText(key) : key;
    }
    return mark(key, format(key, message, values));
  }) as Translate<K>;
  t.has = (key) => lookup(key) !== undefined;
  t.dynamic = (key, fb, values) => {
    const message = lookup(key);
    return message === undefined
      ? naiveFormat(fb, values)
      : mark(key, format(key, message, values));
  };
  t.langOf = (key) => (fromFallback(key) ? fallbackLocale : null);
  return t;
}

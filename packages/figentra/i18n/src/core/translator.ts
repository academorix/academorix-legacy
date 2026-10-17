import IntlMessageFormat from "intl-messageformat";

import { pseudoLocalizeAst, type PseudoMode } from "./pseudo";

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
}

export interface TranslatorOptions {
  /** Tag used for plural rules and `{n, number}` inside messages (`resolveFormatLocale`). */
  locale: string;
  messages: Catalog;
  /** Read when `messages` lacks a key (the source language). */
  fallback?: Catalog;
  /** Wins over both catalogs — tenant labels ("Campus", "Squad"). */
  overrides?: Catalog;
  pseudo?: PseudoMode | null;
  /** Called once per missing key (dev warnings, telemetry). */
  onMissing?: (key: string) => void;
}

/** CLDR plural category without `Intl.PluralRules` (Hermes lacks it): en/ru/ar rules, else one/other. */
export function pluralCategory(locale: string, n: number): string {
  try {
    return new Intl.PluralRules(locale).select(n);
  } catch {
    const lang = locale.slice(0, 2);
    const i = Math.abs(n);
    if (!Number.isInteger(i)) return "other";
    if (lang === "ar") {
      const h = i % 100;
      return i === 0
        ? "zero"
        : i === 1
          ? "one"
          : i === 2
            ? "two"
            : h >= 3 && h <= 10
              ? "few"
              : h >= 11
                ? "many"
                : "other";
    }
    if (lang === "ru") {
      const d = i % 10;
      const h = i % 100;
      if (d === 1 && h !== 11) return "one";
      if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return "few";
      return "many";
    }
    return i === 1 ? "one" : "other";
  }
}

/** The end index of the `{…}` group opening at `start` (balanced), or -1. */
function closing(message: string, start: number): number {
  let depth = 0;
  for (let i = start; i < message.length; i++) {
    if (message[i] === "{") depth++;
    else if (message[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/**
 * The fallback when IntlMessageFormat throws (an incomplete Intl, as on Hermes): `{name}`,
 * plus `{n, plural|selectordinal, =0 {…} one {…} other {…}}` (`#` = n) and `{x, select, …}`.
 */
function naiveFormat(message: string, values?: MessageValues, locale = "en"): string {
  let out = "";
  for (let i = 0; i < message.length; i++) {
    const end = message[i] === "{" ? closing(message, i) : -1;
    if (end < 0) {
      out += message[i];
      continue;
    }
    const inner = message.slice(i + 1, end);
    const m = /^\s*([A-Za-z0-9_]+)\s*(?:,\s*(plural|selectordinal|select)\s*,([\s\S]*))?$/.exec(
      inner,
    );
    const v = m ? values?.[m[1] ?? ""] : undefined;
    if (!m) out += message.slice(i, end + 1);
    else if (!m[2]) out += v === undefined || v === null ? `{${inner}}` : String(v);
    else {
      const options = new Map<string, string>();
      const body = m[3] ?? "";
      for (let j = 0; j < body.length;) {
        const key = /^\s*(=?[A-Za-z0-9_]+)\s*\{/.exec(body.slice(j));
        if (!key) break;
        const open = j + key[0].length - 1;
        const close = closing(body, open);
        if (close < 0) break;
        options.set(key[1] ?? "", body.slice(open + 1, close));
        j = close + 1;
      }
      const n = Number(v);
      const pick =
        m[2] === "select"
          ? options.get(String(v))
          : (options.get(`=${n}`) ?? options.get(pluralCategory(locale, n)));
      const chosen = pick ?? options.get("other") ?? "";
      out += naiveFormat(
        m[2] === "select" ? chosen : chosen.replace(/#/g, String(v)),
        values,
        locale,
      );
    }
    i = end;
  }
  return out;
}

export function createTranslator<K extends string = string>(
  options: TranslatorOptions,
): Translate<K> {
  const { locale, messages, fallback, overrides, pseudo, onMissing } = options;
  const compiled = new Map<string, IntlMessageFormat>();
  const missing = new Set<string>();

  const lookup = (key: string): string | undefined =>
    overrides?.[key] ?? messages[key] ?? fallback?.[key];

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
      return naiveFormat(message, values, locale);
    }
  };

  const t = ((key: K, values?: MessageValues) => {
    const message = lookup(key);
    if (message === undefined) {
      if (!missing.has(key)) {
        missing.add(key);
        onMissing?.(key);
      }
      return key;
    }
    return format(key, message, values);
  }) as Translate<K>;
  t.has = (key) => lookup(key) !== undefined;
  t.dynamic = (key, fb, values) => {
    const message = lookup(key);
    return message === undefined ? naiveFormat(fb, values) : format(key, message, values);
  };
  return t;
}

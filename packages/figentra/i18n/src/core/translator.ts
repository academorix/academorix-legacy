import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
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

/** `{name}` substitution only — the last resort when the message cannot even be parsed. */
function naiveFormat(message: string, values?: MessageValues): string {
  return message.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (m, name: string) => {
    const v = values?.[name];
    return v === undefined || v === null ? m : String(v);
  });
}

/**
 * CLDR plural category without `Intl.PluralRules` (Hermes on iOS/Android lacks it).
 * shortcut: cardinal rules for the app's languages (en/ar/ru) plus common one/other ones; add a
 * language here when a catalog for it ships.
 */
export function pluralCategory(locale: string, n: number): string {
  const lang = locale.toLowerCase().split(/[-_]/)[0];
  const i = Math.abs(Math.trunc(n));
  const int = Number.isInteger(n);
  if (lang === "ar") {
    const m100 = i % 100;
    if (n === 0) return "zero";
    if (n === 1) return "one";
    if (n === 2) return "two";
    if (int && m100 >= 3 && m100 <= 10) return "few";
    if (int && m100 >= 11) return "many";
    return "other";
  }
  if (lang === "ru" || lang === "uk") {
    if (!int) return "other";
    const m10 = i % 10;
    const m100 = i % 100;
    if (m10 === 1 && m100 !== 11) return "one";
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "few";
    return "many";
  }
  return n === 1 ? "one" : "other";
}

function renderAst(
  els: MessageFormatElement[],
  locale: string,
  values: MessageValues | undefined,
  pound?: number,
): string {
  let out = "";
  for (const el of els) {
    switch (el.type) {
      case TYPE.literal:
        out += el.value;
        break;
      case TYPE.pound:
        out += pound === undefined ? "#" : String(pound);
        break;
      case TYPE.plural: {
        const raw = values?.[el.value];
        if (raw === undefined || raw === null) {
          out += `{${el.value}}`;
          break;
        }
        const n = Number(raw) - (el.offset || 0);
        const opt = el.options[`=${Number(raw)}`] ?? el.options[pluralCategory(locale, n)] ?? el.options.other;
        out += opt ? renderAst(opt.value, locale, values, n) : "";
        break;
      }
      case TYPE.select: {
        const opt = el.options[String(values?.[el.value])] ?? el.options.other;
        out += opt ? renderAst(opt.value, locale, values, pound) : "";
        break;
      }
      case TYPE.tag:
        out += renderAst(el.children, locale, values, pound);
        break;
      default: {
        const v = values?.[(el as { value: string }).value];
        out += v === undefined || v === null ? `{${(el as { value: string }).value}}` : String(v);
      }
    }
  }
  return out;
}

/** Plural/select-aware fallback when `Intl.PluralRules` is missing; never throws. */
function fallbackFormat(message: string, locale: string, values?: MessageValues): string {
  try {
    return renderAst(parse(message, { ignoreTag: true }), locale, values);
  } catch {
    return naiveFormat(message, values);
  }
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
      return fallbackFormat(message, locale, values);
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

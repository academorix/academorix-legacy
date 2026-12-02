import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

import { createI18n, type I18n, type I18nOptions } from "../i18n";
import { dirOf, type Direction } from "../rtl";
import type { Catalog, MessageValues, Translate } from "../translator";

/** The language and direction of a text that is not in the page's language. */
export interface FallbackMark {
  lang: string;
  dir: Direction;
}

/**
 * Renders a fallback text (the English a catalogue lacks) inside a page in another language:
 * the web wraps it in `<bdi lang dir>` (`markFallbackWeb`, `@academorix/i18n/web`), the phone in a
 * nested `<Text>` with its language and direction (`markFallbackNative`, `@academorix/i18n/native`).
 * `text` is the translator's output, already isolated in plain text when the directions differ.
 */
export type FallbackRenderer = (text: string, mark: FallbackMark) => ReactNode;

export interface I18nContextValue<
  L extends string = string,
  K extends string = string,
> extends I18n<L, K> {
  /** Switch the UI language (the app persists it and, on native, handles direction). */
  setLocale: (locale: L) => void;
  /** The provider's options minus overrides — `I18nOverrides` rebuilds from them. */
  options: Omit<I18nOptions<L>, "overrides">;
  overrides: Catalog;
  /** How `<T>` marks a fallback text; null renders it as plain (isolated) text. */
  renderFallback: FallbackRenderer | null;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps<L extends string> extends I18nOptions<L> {
  onLocaleChange?: (locale: L) => void;
  /**
   * Web: mirror `lang` and `dir` onto `<html>` so logical CSS, the scrollbar side and screen
   * readers follow the language. Ignored where there is no `document` (native, SSR).
   */
  syncDocument?: boolean;
  /**
   * How `<T>` marks a text shown in the fallback language (`lang` + `dir`, isolated). Web apps
   * pass `markFallbackWeb`, React Native apps `markFallbackNative`.
   */
  renderFallback?: FallbackRenderer;
  children: ReactNode;
}

function useBuild<L extends string>(
  options: Omit<I18nOptions<L>, "overrides">,
  overrides: Catalog,
  setLocale: (l: L) => void,
  renderFallback: FallbackRenderer | null,
): I18nContextValue<L> {
  const {
    locales,
    catalogs,
    locale,
    region,
    timeZone,
    digits,
    calendar,
    gregorianOnly,
    onMissing,
    missingText,
  } = options;
  return useMemo(() => {
    const opts = {
      locales,
      catalogs,
      locale,
      region,
      timeZone,
      digits,
      calendar,
      gregorianOnly,
      onMissing,
      missingText,
    };
    return {
      ...createI18n<L>({ ...opts, overrides }),
      setLocale,
      options: opts,
      overrides,
      renderFallback,
    };
  }, [
    locales,
    catalogs,
    locale,
    region,
    timeZone,
    digits,
    calendar,
    gregorianOnly,
    onMissing,
    missingText,
    overrides,
    setLocale,
    renderFallback,
  ]);
}

const noop = () => undefined;

/**
 * The context holds the widest value (any locale, any key). Each hook reads it as its own locale
 * and key types: the provider is built from the same catalogs, so the narrowing is the caller's
 * declaration, not a conversion.
 */
const asCtx = <L extends string, K extends string>(value: unknown): I18nContextValue<L, K> =>
  value as I18nContextValue<L, K>;
const EMPTY: Catalog = {};

export function I18nProvider<L extends string>({
  onLocaleChange,
  syncDocument = false,
  renderFallback,
  children,
  overrides,
  ...options
}: I18nProviderProps<L>) {
  const value = useBuild<L>(
    options,
    overrides ?? EMPTY,
    onLocaleChange ?? noop,
    renderFallback ?? null,
  );

  useEffect(() => {
    if (!syncDocument || typeof document === "undefined") return;
    const html = document.documentElement;
    html.lang = value.definition.pseudo ? value.definition.catalog : value.locale;
    html.dir = value.dir;
  }, [syncDocument, value.locale, value.dir, value.definition]);

  return <I18nContext.Provider value={asCtx(value)}>{children}</I18nContext.Provider>;
}

/**
 * Layers extra catalog overrides under an existing provider — e.g. the tenant's scope level
 * labels, which are only known inside the tenancy provider.
 */
export function I18nOverrides({
  overrides,
  children,
}: {
  overrides: Catalog;
  children: ReactNode;
}) {
  const parent = useI18n();
  const merged = useMemo(
    () => ({ ...parent.overrides, ...overrides }),
    [parent.overrides, overrides],
  );
  const value = useBuild(parent.options, merged, parent.setLocale, parent.renderFallback);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n<L extends string = string, K extends string = string>(): I18nContextValue<
  L,
  K
> {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return asCtx<L, K>(ctx);
}

/**
 * The i18n context, or null outside an `<I18nProvider>`. For shared hooks that translate when a
 * provider is present and fall back to their English default otherwise.
 */
export function useOptionalI18n<
  L extends string = string,
  K extends string = string,
>(): I18nContextValue<L, K> | null {
  const ctx = useContext(I18nContext);
  return ctx ? asCtx<L, K>(ctx) : null;
}

export function useT<K extends string = string>(): Translate<K> {
  return useI18n<string, K>().t;
}

export function useFormat() {
  return useI18n().format;
}

export interface TProps<K extends string = string> {
  k: K;
  values?: MessageValues;
}

/**
 * `<T k="nav.overview" />` — for JSX text where a hook call is awkward. A key the active catalogue
 * lacks shows the fallback language's text, marked with its `lang` and `dir` and isolated by the
 * provider's `renderFallback` (an English consent point inside a Persian page reads as English to
 * a screen reader and keeps its own order).
 */
export function T<K extends string = string>({ k, values }: TProps<K>) {
  const { t, renderFallback } = useI18n<string, K>();
  const text = t(k, values);
  const lang = t.langOf(k);
  if (lang === null || renderFallback === null) return text;
  return renderFallback(text, { lang, dir: dirOf(lang) });
}

/**
 * Typed bindings for one catalog: `export const { useT, T } = createI18nHooks<AppKey>()` in
 * the app, so every key is checked at compile time.
 */
export function createI18nHooks<K extends string, L extends string = string>() {
  return {
    useI18n: () => useI18n<L, K>(),
    useT: () => useT<K>(),
    T: (props: TProps<K>) => T<K>(props),
  };
}

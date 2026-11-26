import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";

import { createI18n, type I18n, type I18nOptions } from "../core/i18n";
import type { Catalog, MessageValues, Translate } from "../core/translator";

export interface I18nContextValue<
  L extends string = string,
  K extends string = string,
> extends I18n<L, K> {
  /** Switch the UI language (the app persists it and, on native, handles direction). */
  setLocale: (locale: L) => void;
  /** The provider's options minus overrides — `I18nOverrides` rebuilds from them. */
  options: Omit<I18nOptions<L>, "overrides">;
  overrides: Catalog;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export interface I18nProviderProps<L extends string> extends I18nOptions<L> {
  onLocaleChange?: (locale: L) => void;
  /**
   * Web: mirror `lang` and `dir` onto `<html>` so logical CSS, the scrollbar side and screen
   * readers follow the language. Ignored where there is no `document` (native, SSR).
   */
  syncDocument?: boolean;
  children: ReactNode;
}

function useBuild<L extends string>(
  options: Omit<I18nOptions<L>, "overrides">,
  overrides: Catalog,
  setLocale: (l: L) => void,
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
    };
    return { ...createI18n<L>({ ...opts, overrides }), setLocale, options: opts, overrides };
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
    overrides,
    setLocale,
  ]);
}

const noop = () => undefined;
const EMPTY: Catalog = {};

export function I18nProvider<L extends string>({
  onLocaleChange,
  syncDocument = false,
  children,
  overrides,
  ...options
}: I18nProviderProps<L>) {
  const value = useBuild<L>(options, overrides ?? EMPTY, onLocaleChange ?? noop);

  useEffect(() => {
    if (!syncDocument || typeof document === "undefined") return;
    const html = document.documentElement;
    html.lang = value.definition.pseudo ? value.definition.catalog : value.locale;
    html.dir = value.dir;
  }, [syncDocument, value.locale, value.dir, value.definition]);

  return (
    <I18nContext.Provider value={value as unknown as I18nContextValue}>
      {children}
    </I18nContext.Provider>
  );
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
  const value = useBuild(parent.options, merged, parent.setLocale);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n<L extends string = string, K extends string = string>(): I18nContextValue<
  L,
  K
> {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx as unknown as I18nContextValue<L, K>;
}

/**
 * The i18n context, or null outside an `<I18nProvider>`. For shared hooks that translate when a
 * provider is present and fall back to their English default otherwise.
 */
export function useOptionalI18n<
  L extends string = string,
  K extends string = string,
>(): I18nContextValue<L, K> | null {
  return useContext(I18nContext) as unknown as I18nContextValue<L, K> | null;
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

/** `<T k="nav.overview" />` — for JSX text where a hook call is awkward. */
export function T<K extends string = string>({ k, values }: TProps<K>) {
  return <>{useT<K>()(k, values)}</>;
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

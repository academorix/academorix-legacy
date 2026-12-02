import { setFormatLocale } from "@academorix/console-kit/datetime";
import { deviceLanguages, formatRegion } from "@academorix/console-kit/format-region";
import { bindMoneyLocale } from "@academorix/domain";
import type { Digits } from "@academorix/i18n";
import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";
import { createI18nHooks, I18nProvider } from "@academorix/i18n/react";
import { markFallbackWeb } from "@academorix/i18n/web/fallback";
import { BootSplash } from "@academorix/web-ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { I18nProvider as AriaI18nProvider } from "react-aria-components";

import { BOOT_ACADEMY } from "@/functions/boot-academy.function";

/*
 * Venue's i18n. The language and the digits are the console's per-browser choices (the same keys, the same
 * origin), so a person who chose Arabic in the console meets Venue in Arabic; Venue never writes them (the console
 * saves them to the person's settings). index.html applies `lang` and `dir` before first paint and the provider
 * keeps `<html>` in sync. A change made in a console tab reaches an open Venue tab through the storage event.
 *
 * Every catalogue loads on demand, English included (the fallback of every key): the first load carries no
 * language and the page's own loading screen stays up until English and the active language are in. The Venue
 * views' own words are the `venue` catalogue part (`venue-strings.tsx`).
 */

const LOCALE_KEY = "academorix.console.locale";
const DIGITS_KEY = "academorix.console.digits";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** QA pseudo-locales are offered in development builds only. */
const SHOW_QA_LOCALES = import.meta.env.DEV;

export const { useI18n, useT, T } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();

type Catalogs = Record<string, Record<string, string>>;

/** Every key's fallback: loaded with whichever language is active. */
const SOURCE_CATALOG = "en";

const LOADERS: Record<string, () => Promise<Record<string, string>>> = {
  en: () => import("@academorix/i18n/locales/en.json").then((m) => m.default),
  ar: () => import("@academorix/i18n/locales/ar.json").then((m) => m.default),
  hi: () => import("@academorix/i18n/locales/hi.json").then((m) => m.default),
  ur: () => import("@academorix/i18n/locales/ur.json").then((m) => m.default),
  bn: () => import("@academorix/i18n/locales/bn.json").then((m) => m.default),
  ml: () => import("@academorix/i18n/locales/ml.json").then((m) => m.default),
  fil: () => import("@academorix/i18n/locales/fil.json").then((m) => m.default),
  fa: () => import("@academorix/i18n/locales/fa.json").then((m) => m.default),
  ru: () => import("@academorix/i18n/locales/ru.json").then((m) => m.default),
  // Noto Sans SC's faces come with the catalogue: only `:root:lang(zh)` names them.
  "zh-Hans": () =>
    Promise.all([
      import("@academorix/i18n/locales/zh-Hans.json"),
      import("@fontsource-variable/noto-sans-sc/wght.css").catch(() => undefined),
    ]).then(([m]) => m.default),
  fr: () => import("@academorix/i18n/locales/fr.json").then((m) => m.default),
  es: () => import("@academorix/i18n/locales/es.json").then((m) => m.default),
  "pt-BR": () => import("@academorix/i18n/locales/pt-BR.json").then((m) => m.default),
  de: () => import("@academorix/i18n/locales/de.json").then((m) => m.default),
  tr: () => import("@academorix/i18n/locales/tr.json").then((m) => m.default),
};

/** The catalogues fetched so far (module state): a later mount starts with them, no splash. */
const loaded: Catalogs = {};
const pending = new Map<string, Promise<Record<string, string>>>();

/**
 * Fetches one language's catalogue, once. Offline or the chunk gone: an empty catalogue, so a translation shows
 * the English fallback and English the code's own fallbacks, never a blank page.
 */
function loadCatalog(catalog: string): Promise<Record<string, string>> {
  let p = pending.get(catalog);
  if (!p) {
    const load = LOADERS[catalog];
    p = (load ? load() : Promise.resolve({})).catch(() => ({})).then((c) => (loaded[catalog] = c));
    pending.set(catalog, p);
  }
  return p;
}

/** The language the person chose in the console, else the browser's. */
function storedLocale(): AcademorixLocale {
  const stored = ACADEMORIX_LOCALES.resolve(read(LOCALE_KEY) ?? navigator.language);
  return ACADEMORIX_LOCALES.get(stored).qa && !SHOW_QA_LOCALES
    ? ACADEMORIX_LOCALES.defaultLocale
    : stored;
}

export function VenueI18n({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<AcademorixLocale>(storedLocale);
  // Western digits by default; Arabic-Indic is the person's opt-in, made in the console.
  const [digits, setDigits] = useState<Digits>(() =>
    read(DIGITS_KEY) === "arab" ? "arab" : "latn",
  );
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === LOCALE_KEY) setLocale(storedLocale());
      if (e.key === DIGITS_KEY) setDigits(read(DIGITS_KEY) === "arab" ? "arab" : "latn");
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  const [catalogs, setCatalogs] = useState<Catalogs>(() => ({ ...loaded }));
  const needed = ACADEMORIX_LOCALES.get(locale).catalog;
  // English (the fallback) and the active language.
  useEffect(() => {
    let live = true;
    for (const cat of new Set([SOURCE_CATALOG, needed]))
      if (LOADERS[cat])
        void loadCatalog(cat).then((c) => {
          if (live) setCatalogs((prev) => (prev[cat] === c ? prev : { ...prev, [cat]: c }));
        });
    return () => {
      live = false;
    };
  }, [needed]);
  // Keep showing the last ready language while the next one loads (no English flash).
  const [shown, setShown] = useState<AcademorixLocale | null>(null);
  const ready =
    Boolean(catalogs[SOURCE_CATALOG]) && (Boolean(catalogs[needed]) || !LOADERS[needed]);
  if (ready && shown !== locale) setShown(locale); // derived state, updated during render
  const activeLocale = ready ? locale : shown;
  // English dates follow the browser's region (en-GB: "14 Nov 2026", 16:40).
  const region = useMemo(
    () => formatRegion(activeLocale ?? locale, deviceLanguages()),
    [activeLocale, locale],
  );
  // First paint in a language still loading: the page's own loading screen stays (index.html set lang / dir).
  if (!activeLocale) return <BootSplash academy={BOOT_ACADEMY} />;
  return (
    <I18nProvider
      syncDocument
      catalogs={catalogs}
      digits={digits}
      locale={activeLocale}
      locales={ACADEMORIX_LOCALES}
      region={region}
      onLocaleChange={setLocale}
      renderFallback={markFallbackWeb}
    >
      <AriaLocale>{children}</AriaLocale>
    </I18nProvider>
  );
}

/**
 * React Aria (HeroUI) reads its own locale for popover placement, date and number fields and RTL mirroring: hand
 * it the same tag (language + region + digits).
 */
function AriaLocale({ children }: { children: ReactNode }) {
  const { formatLocale } = useI18n();
  // The shared date and number formatters are module state: set before children render.
  setFormatLocale(formatLocale);
  // Money follows the language and digits too (ACA-2127): the currency symbol is the language's.
  bindMoneyLocale(formatLocale);
  return <AriaI18nProvider locale={formatLocale}>{children}</AriaI18nProvider>;
}

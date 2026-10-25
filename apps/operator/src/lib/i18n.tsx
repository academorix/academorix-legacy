import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";
import { setApiErrorLocalizer } from "@academorix/api";
import { localizeServerText } from "@academorix/i18n";
import en from "@academorix/i18n/locales/en.json";
import { createI18nHooks, I18nProvider } from "@academorix/i18n/react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

/*
 * Ops console i18n: the shared catalogs (`ops.*` keys), language per browser. English ships in
 * the entry chunk; Arabic and Russian load on demand.
 */

const LOCALE_KEY = "academorix.ops.locale";
export const OPS_LOCALES = ["en", "ar", "ru"] as const satisfies readonly AcademorixLocale[];

export const { useI18n, useT } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();

const LOADERS: Record<string, () => Promise<Record<string, string>>> = {
  ar: () => import("@academorix/i18n/locales/ar.json").then((m) => m.default),
  ru: () => import("@academorix/i18n/locales/ru.json").then((m) => m.default),
};

/** The `server` catalogs (API error sentences), loaded with the language. */
const SERVER_LOADERS: Record<string, () => Promise<Record<string, string>>> = {
  ar: () => import("@academorix/i18n/locales/ar/server.json").then((m) => m.default),
  ru: () => import("@academorix/i18n/locales/ru/server.json").then((m) => m.default),
};

function saved(): AcademorixLocale {
  try {
    const l = window.localStorage.getItem(LOCALE_KEY);
    return (OPS_LOCALES as readonly string[]).includes(l ?? "") ? (l as AcademorixLocale) : "en";
  } catch {
    return "en";
  }
}

export function OpsI18n({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AcademorixLocale>(saved);
  const [catalogs, setCatalogs] = useState<Record<string, Record<string, string>>>({ en });

  useEffect(() => {
    const load = LOADERS[locale];
    if (!load || catalogs[locale]) return;
    void load().then((c) => setCatalogs((prev) => ({ ...prev, [locale]: c })));
  }, [locale, catalogs]);

  // API errors read in the chosen language too (English passes through).
  useEffect(() => {
    const load = SERVER_LOADERS[locale];
    if (!load) return setApiErrorLocalizer(null);
    let live = true;
    void Promise.all([
      import("@academorix/i18n/locales/en/server.json").then((m) => m.default),
      load(),
    ])
      .then(([source, target]) => {
        if (live) setApiErrorLocalizer((text) => localizeServerText(text, source, target));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [locale]);

  const setLocale = useCallback((l: AcademorixLocale) => {
    setLocaleState(l);
    try {
      window.localStorage.setItem(LOCALE_KEY, l);
    } catch {
      /* storage blocked — the choice lasts for this tab */
    }
  }, []);

  return (
    <I18nProvider
      syncDocument
      catalogs={catalogs}
      locale={catalogs[locale] ? locale : "en"}
      locales={ACADEMORIX_LOCALES}
      onLocaleChange={setLocale}
    >
      {children}
    </I18nProvider>
  );
}

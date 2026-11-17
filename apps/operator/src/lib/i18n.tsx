import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";
import en from "@academorix/i18n/locales/en.json";
import { createI18nHooks, I18nProvider } from "@academorix/i18n/react";
import { createWebSafeStore } from "@academorix/logic/react";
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

const store = createWebSafeStore("local");

function saved(): AcademorixLocale {
  const l = store.getString(LOCALE_KEY);
  return (OPS_LOCALES as readonly string[]).includes(l ?? "") ? (l as AcademorixLocale) : "en";
}

export function OpsI18n({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AcademorixLocale>(saved);
  const [catalogs, setCatalogs] = useState<Record<string, Record<string, string>>>({ en });

  useEffect(() => {
    const load = LOADERS[locale];
    if (!load || catalogs[locale]) return;
    void load().then((c) => setCatalogs((prev) => ({ ...prev, [locale]: c })));
  }, [locale, catalogs]);

  const setLocale = useCallback((l: AcademorixLocale) => {
    setLocaleState(l);
    // Storage blocked: the choice lasts for this tab.
    store.setString(LOCALE_KEY, l);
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

import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import en from "@academorix/i18n/locales/en.json";
import { createI18nHooks, I18nProvider } from "@academorix/i18n/react";
import { markFallbackWeb } from "@academorix/i18n/web/fallback";
import { createWebSafeStore } from "@academorix/logic/react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { type OpsMessageKey, withOpsEnglish, withOpsWords } from "./namespaces";

/*
 * Ops console i18n: the shared catalogs (`ops.*` keys), language per browser. English ships in
 * the entry chunk; the other fourteen languages load on demand. The words ops modules moved into
 * their own locale namespaces join each catalogue under their old keys (./namespaces.ts, ACA-3070).
 */

const LOCALE_KEY = "academorix.ops.locale";
export const OPS_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const satisfies readonly AcademorixLocale[];

/**
 * `useTn` / `<T>`: a key's text as a node, marked `<bdi lang="en" dir="ltr">` when it shows the
 * approved English a catalogue leaves out (legal and consent texts, `legal-fallback.keys`; ACA-3020).
 */
export const { useI18n, useT, useTn, T } = createI18nHooks<OpsMessageKey, AcademorixLocale>();

const LOADERS: Record<string, () => Promise<Record<string, string>>> = {
  ar: () => import("@academorix/i18n/locales/ar.json").then((m) => m.default),
  hi: () => import("@academorix/i18n/locales/hi.json").then((m) => m.default),
  ur: () => import("@academorix/i18n/locales/ur.json").then((m) => m.default),
  bn: () => import("@academorix/i18n/locales/bn.json").then((m) => m.default),
  ml: () => import("@academorix/i18n/locales/ml.json").then((m) => m.default),
  fil: () => import("@academorix/i18n/locales/fil.json").then((m) => m.default),
  fa: () => import("@academorix/i18n/locales/fa.json").then((m) => m.default),
  ru: () => import("@academorix/i18n/locales/ru.json").then((m) => m.default),
  "zh-Hans": () => import("@academorix/i18n/locales/zh-Hans.json").then((m) => m.default),
  fr: () => import("@academorix/i18n/locales/fr.json").then((m) => m.default),
  es: () => import("@academorix/i18n/locales/es.json").then((m) => m.default),
  "pt-BR": () => import("@academorix/i18n/locales/pt-BR.json").then((m) => m.default),
  de: () => import("@academorix/i18n/locales/de.json").then((m) => m.default),
  tr: () => import("@academorix/i18n/locales/tr.json").then((m) => m.default),
};

const store = createWebSafeStore("local");

function saved(): AcademorixLocale {
  const l = store.getString(LOCALE_KEY);
  return (OPS_LOCALES as readonly string[]).includes(l ?? "") ? (l as AcademorixLocale) : "en";
}

export function OpsI18n({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AcademorixLocale>(saved);
  const [catalogs, setCatalogs] = useState<Record<string, Record<string, string>>>(() => ({
    en: withOpsEnglish(en),
  }));

  useEffect(() => {
    const load = LOADERS[locale];
    if (!load || catalogs[locale]) return;
    void load()
      .then((c) => withOpsWords(locale, c))
      .then((c) => setCatalogs((prev) => ({ ...prev, [locale]: c })));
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
      renderFallback={markFallbackWeb}
    >
      {children}
    </I18nProvider>
  );
}

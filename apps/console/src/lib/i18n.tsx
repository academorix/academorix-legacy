import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { bindMoneyLocale } from "@academorix/domain";
import { tenantLabelOverrides, type Digits } from "@academorix/i18n";
import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";
import { createI18nHooks, I18nOverrides, I18nProvider } from "@academorix/i18n/react";
import { useScopeLevels } from "@academorix/tenancy";
import { BootSplash } from "@/components/boot-splash";
import { setFormatLocale } from "@/components/dashboard/datetime";
import { BOOT_ACADEMY } from "@/lib/boot-academy";
import { fromUserEntries, toWrites } from "@/lib/locale-sync-model";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { I18nProvider as AriaI18nProvider } from "react-aria-components";

/*
 * Console i18n. The UI language and the digits choice are per-browser preferences
 * (localStorage); index.html applies `lang`/`dir` before first paint and I18nProvider keeps
 * `<html>` in sync after a switch. Tenant level renames ("Campus", "Squad") are layered in by
 * `TenantLabels`, inside the tenancy provider.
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
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked — the choice lasts for this tab */
  }
}

/** QA pseudo-locales are offered in development builds only. */
export const SHOW_QA_LOCALES = import.meta.env.DEV;

const warnMissing = import.meta.env.DEV
  ? (key: string) => console.warn(`[i18n] missing "${key}"`)
  : undefined;

export const { useI18n, useT, T } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();

type Catalogs = Record<string, Record<string, string>>;

/** Every key's fallback: loaded with whichever language is active. */
const SOURCE_CATALOG = "en";

/*
 * Every catalogue loads on demand (≈1 MB raw each), English included (27 Nov 2026, bundle budget):
 * the first load carries no language. The console loads the active language and English (the
 * source catalogue and every key's fallback; a translation is laid out against English's keys,
 * so its chunk imports English's anyway) and paints once both are in. Until then the boot splash
 * the page already shows stays up (`ConsoleI18n`).
 */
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
  // The Noto Sans SC faces (101 unicode-range rules, ~31 KiB gzip of the first-load stylesheet) come
  // with the catalogue: only `:root:lang(zh)` names them (styles.css), and the console paints nothing
  // in Chinese before this resolves. A failed stylesheet leaves the system's own face (PingFang SC …).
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
 * Fetches one language's catalogue, once. Offline / chunk gone: an empty catalogue, so a
 * translation shows the English fallback and English the code's own fallbacks, never a blank
 * console. Exported for tests and stories that render `ConsoleI18n` without effects (SSR).
 */
export function loadCatalog(catalog: string): Promise<Record<string, string>> {
  let p = pending.get(catalog);
  if (!p) {
    const load = LOADERS[catalog];
    p = (load ? load() : Promise.resolve({})).catch(() => ({})).then((c) => (loaded[catalog] = c));
    pending.set(catalog, p);
  }
  return p;
}

/*
 * The help copy (`help.*`) and the walkthrough stories (`story.*`) are not in the entry's
 * catalogue: each is a chunk per language (`virtual:console-i18n/<ns>-<locale>`, vite.config.ts)
 * fetched the first time a screen asks for it with `useDeferredCatalog(ns)`. English always loads
 * with it: it is the fallback for every key.
 */
export type DeferredNamespace = "help" | "story";
const DEFERRED_LOADERS: Record<
  DeferredNamespace,
  Record<string, () => Promise<Record<string, string>>>
> = {
  help: {
    en: () => import("virtual:console-i18n/help-en").then((m) => m.default),
    ar: () => import("virtual:console-i18n/help-ar").then((m) => m.default),
    hi: () => import("virtual:console-i18n/help-hi").then((m) => m.default),
    ur: () => import("virtual:console-i18n/help-ur").then((m) => m.default),
    bn: () => import("virtual:console-i18n/help-bn").then((m) => m.default),
    ml: () => import("virtual:console-i18n/help-ml").then((m) => m.default),
    fil: () => import("virtual:console-i18n/help-fil").then((m) => m.default),
    fa: () => import("virtual:console-i18n/help-fa").then((m) => m.default),
    ru: () => import("virtual:console-i18n/help-ru").then((m) => m.default),
    "zh-Hans": () => import("virtual:console-i18n/help-zh-Hans").then((m) => m.default),
    fr: () => import("virtual:console-i18n/help-fr").then((m) => m.default),
    es: () => import("virtual:console-i18n/help-es").then((m) => m.default),
    "pt-BR": () => import("virtual:console-i18n/help-pt-BR").then((m) => m.default),
    de: () => import("virtual:console-i18n/help-de").then((m) => m.default),
    tr: () => import("virtual:console-i18n/help-tr").then((m) => m.default),
  },
  story: {
    en: () => import("virtual:console-i18n/story-en").then((m) => m.default),
    ar: () => import("virtual:console-i18n/story-ar").then((m) => m.default),
    hi: () => import("virtual:console-i18n/story-hi").then((m) => m.default),
    ur: () => import("virtual:console-i18n/story-ur").then((m) => m.default),
    bn: () => import("virtual:console-i18n/story-bn").then((m) => m.default),
    ml: () => import("virtual:console-i18n/story-ml").then((m) => m.default),
    fil: () => import("virtual:console-i18n/story-fil").then((m) => m.default),
    fa: () => import("virtual:console-i18n/story-fa").then((m) => m.default),
    ru: () => import("virtual:console-i18n/story-ru").then((m) => m.default),
    "zh-Hans": () => import("virtual:console-i18n/story-zh-Hans").then((m) => m.default),
    fr: () => import("virtual:console-i18n/story-fr").then((m) => m.default),
    es: () => import("virtual:console-i18n/story-es").then((m) => m.default),
    "pt-BR": () => import("virtual:console-i18n/story-pt-BR").then((m) => m.default),
    de: () => import("virtual:console-i18n/story-de").then((m) => m.default),
    tr: () => import("virtual:console-i18n/story-tr").then((m) => m.default),
  },
};

interface DeferredContextValue {
  request: (ns: DeferredNamespace) => void;
  isReady: (ns: DeferredNamespace) => boolean;
}

// Outside ConsoleI18n (tests, stories) there is nothing to wait for.
const DeferredContext = createContext<DeferredContextValue>({
  request: () => undefined,
  isReady: () => true,
});

/**
 * Loads a deferred namespace (once) and reports whether its strings are in the catalogue for the
 * active language. Until then a screen renders its quiet state (nothing, or its own fallback).
 * `enabled: false` neither loads nor waits.
 */
export function useDeferredCatalog(ns: DeferredNamespace, enabled = true): boolean {
  const { request, isReady } = useContext(DeferredContext);
  useEffect(() => {
    if (enabled) request(ns);
  }, [enabled, request, ns]);
  return enabled ? isReady(ns) : false;
}

const DigitsContext = createContext<{ digits: Digits; setDigits: (d: Digits) => void }>({
  digits: "latn",
  setDigits: () => undefined,
});

/** The person's digits preference: Western (default) or Arabic-Indic. */
export const useDigitsPreference = () => useContext(DigitsContext);

type PersistCallback = (key: "appearance.locale" | "appearance.digits", value: string) => void;

interface LocalePersistContextValue {
  /** Register a callback to persist locale/digits changes to the server. */
  setPersist: (cb: PersistCallback | null) => void;
  /** Hydrate from server values without triggering persist. */
  hydrate: (values: { locale?: AcademorixLocale; digits?: "latn" | "arab" }) => void;
}

const LocalePersistContext = createContext<LocalePersistContextValue | null>(null);

/** Access the locale sync context (throws outside ConsoleI18n). */
export const useLocaleSync = () => {
  const ctx = useContext(LocalePersistContext);
  if (!ctx) throw new Error("useLocaleSync outside ConsoleI18n");
  return ctx;
};

export function ConsoleI18n({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AcademorixLocale>(() => {
    const stored = ACADEMORIX_LOCALES.resolve(read(LOCALE_KEY) ?? navigator.language);
    return ACADEMORIX_LOCALES.get(stored).qa && !SHOW_QA_LOCALES
      ? ACADEMORIX_LOCALES.defaultLocale
      : stored;
  });
  // Western digits by default; Arabic-Indic is opt-in (pending the owner's confirmation).
  const [digits, setDigitsState] = useState<Digits>(() =>
    read(DIGITS_KEY) === "arab" ? "arab" : "latn",
  );
  const persist = useRef<PersistCallback | null>(null);
  const setLocale = useCallback((next: AcademorixLocale) => {
    write(LOCALE_KEY, next);
    setLocaleState(next);
    persist.current?.("appearance.locale", next);
  }, []);
  const setDigits = useCallback((d: Digits) => {
    write(DIGITS_KEY, d);
    setDigitsState(d);
    persist.current?.("appearance.digits", d);
  }, []);
  const hydrate = useCallback((values: { locale?: AcademorixLocale; digits?: "latn" | "arab" }) => {
    if (values.locale) {
      write(LOCALE_KEY, values.locale);
      setLocaleState(values.locale);
    }
    if (values.digits) {
      write(DIGITS_KEY, values.digits);
      setDigitsState(values.digits);
    }
  }, []);
  const setPersist = useCallback((cb: PersistCallback | null) => {
    persist.current = cb;
  }, []);
  const [catalogs, setCatalogs] = useState<Catalogs>(() => ({ ...loaded }));
  const needed = ACADEMORIX_LOCALES.get(locale).catalog;
  // English (the fallback) and the active language; a switch adds its language.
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
  // Deferred namespaces (help / story): requested by screens, fetched for the active language and
  // English, merged into the catalogues below. Keys are `<ns>:<catalog>`.
  const [wanted, setWanted] = useState<ReadonlySet<DeferredNamespace>>(() => new Set());
  const [extra, setExtra] = useState<Catalogs>({});
  const loading = useRef(new Set<string>());
  const request = useCallback(
    (ns: DeferredNamespace) => setWanted((prev) => (prev.has(ns) ? prev : new Set(prev).add(ns))),
    [],
  );
  useEffect(() => {
    for (const ns of wanted) {
      for (const cat of new Set(["en", needed])) {
        const key = `${ns}:${cat}`;
        const load = DEFERRED_LOADERS[ns][cat];
        if (!load || loading.current.has(key)) continue;
        loading.current.add(key);
        load()
          .then((c) => setExtra((prev) => ({ ...prev, [key]: c })))
          // Offline / chunk gone: the keys show their code fallback rather than blocking the screen.
          .catch(() => setExtra((prev) => ({ ...prev, [key]: {} })));
      }
    }
  }, [wanted, needed]);
  const merged = useMemo(() => {
    const out: Catalogs = { ...catalogs };
    for (const [key, dict] of Object.entries(extra)) {
      const cat = key.slice(key.indexOf(":") + 1);
      if (out[cat]) out[cat] = { ...out[cat], ...dict };
    }
    return out;
  }, [catalogs, extra]);
  const deferredValue = useMemo<DeferredContextValue>(
    () => ({
      request,
      isReady: (ns) =>
        Boolean(extra[`${ns}:en`]) &&
        (Boolean(extra[`${ns}:${needed}`]) || !DEFERRED_LOADERS[ns][needed]),
    }),
    [request, extra, needed],
  );
  // Keep showing the last ready language while the next one loads (no English flash).
  const [shown, setShown] = useState<AcademorixLocale | null>(null);
  const ready =
    Boolean(catalogs[SOURCE_CATALOG]) && (Boolean(catalogs[needed]) || !LOADERS[needed]);
  if (ready && shown !== locale) setShown(locale); // derived state, updated during render
  const activeLocale = ready ? locale : shown;
  const digitsValue = useMemo(
    () => ({
      digits,
      setDigits,
    }),
    [digits, setDigits],
  );
  const persistValue = useMemo(() => ({ setPersist, hydrate }), [setPersist, hydrate]);
  // First paint in a language still loading: the page's own loading screen stays (W1, ui.md);
  // index.html already set lang / dir.
  if (!activeLocale) return <BootSplash academy={BOOT_ACADEMY} />;
  return (
    <LocalePersistContext.Provider value={persistValue}>
      <DigitsContext.Provider value={digitsValue}>
        <DeferredContext.Provider value={deferredValue}>
          <I18nProvider
            syncDocument
            catalogs={merged}
            digits={digits}
            locale={activeLocale}
            locales={ACADEMORIX_LOCALES}
            onLocaleChange={setLocale}
            onMissing={warnMissing}
          >
            <AriaLocale>{children}</AriaLocale>
          </I18nProvider>
        </DeferredContext.Provider>
      </DigitsContext.Provider>
    </LocalePersistContext.Provider>
  );
}

/**
 * React Aria (HeroUI) reads its own locale for popover placement, date/number fields and
 * RTL mirroring — hand it the same tag (language + region + digits).
 */
function AriaLocale({ children }: { children: ReactNode }) {
  const { formatLocale } = useI18n();
  // The shared date/number formatters are module state: set before children render.
  setFormatLocale(formatLocale);
  // Money follows the language and digits too (ACA-2127): the currency symbol is the language's.
  bindMoneyLocale(formatLocale);
  return <AriaI18nProvider locale={formatLocale}>{children}</AriaI18nProvider>;
}

/** The tenant's level renames as catalog overrides (`scope.<level>.one|other`). */
export function TenantLabels({ children }: { children: ReactNode }) {
  const { levels } = useScopeLevels();
  const { locale } = useI18n();
  const overrides = useMemo(
    () => (levels ? tenantLabelOverrides(levels.all, ACADEMORIX_LOCALES.get(locale).catalog) : {}),
    [levels, locale],
  );
  return <I18nOverrides overrides={overrides}>{children}</I18nOverrides>;
}

/**
 * A nav/settings label from the catalog by id, falling back to the English label in code —
 * so a new nav item shows its English label until its key is added.
 */
export function useLabel() {
  const t = useI18n().t;
  return useCallback(
    (kind: "nav.item" | "nav.group" | "settings.item", id: string, fallback: string) =>
      t.dynamic(`${kind}.${id}`, fallback),
    [t],
  );
}

/**
 * Signed-in only: pulls the person's locale/digits once from user settings and uploads
 * any values chosen before sign-in. Mounted inside ConsoleGate.
 */
export function LocaleSync() {
  const { hydrate, setPersist } = useLocaleSync();
  const user = useEffectiveSettings("user");
  const save = useSaveSetting();
  const hydrated = useRef(false);
  const mutate = save.mutate;

  // Effect 1: Hydrate from server once, then upload missing values.
  useEffect(() => {
    if (hydrated.current || !user.data) return;
    hydrated.current = true;
    const serverValues = fromUserEntries(user.data.entries, SHOW_QA_LOCALES);
    // Upload values missing from server (pre-sign-in choices)
    const writes = toWrites(
      { locale: read(LOCALE_KEY) ?? "en", digits: read(DIGITS_KEY) ?? "latn" },
      { locale: serverValues.locale, digits: serverValues.digits },
    );
    for (const { key, value } of writes) {
      mutate({ scope: "user", key, value }, { onError: () => undefined });
    }
    if (serverValues.locale || serverValues.digits) {
      // Validate locale with ACADEMORIX_LOCALES before hydrating
      const validLocale = serverValues.locale
        ? ACADEMORIX_LOCALES.isLocale(serverValues.locale)
          ? serverValues.locale
          : undefined
        : undefined;
      hydrate({
        locale: validLocale,
        digits: serverValues.digits,
      });
    }
  }, [user.data, hydrate, mutate]);

  // Effect 2: Register persist callback to save future changes
  useEffect(() => {
    setPersist((key, value) => mutate({ scope: "user", key, value }, { onError: () => undefined }));
    return () => setPersist(null);
  }, [setPersist, mutate]);

  return null;
}

/**
 * Samples in a language of their own, whatever the console speaks (the Branding preview wall's English /
 * Arabic, ACA-2644): a nested provider with that language's catalogue (fetched once, like the console's)
 * that never touches `<html>`, the formatters or React Aria, so only the samples inside change. A sample
 * reads `useI18n().locale` for its direction. While the catalogue loads, the console's own language shows.
 */
export function SampleLocale({
  locale,
  children,
}: {
  locale: AcademorixLocale;
  children: ReactNode;
}) {
  const current = useI18n().locale;
  const { digits } = useDigitsPreference();
  const needed = ACADEMORIX_LOCALES.get(locale).catalog;
  const [catalogs, setCatalogs] = useState<Catalogs>(() => ({ ...loaded }));
  useEffect(() => {
    let live = true;
    for (const cat of new Set([SOURCE_CATALOG, needed]))
      void loadCatalog(cat).then((c) => {
        if (live) setCatalogs((prev) => (prev[cat] === c ? prev : { ...prev, [cat]: c }));
      });
    return () => {
      live = false;
    };
  }, [needed]);
  const ready = Boolean(catalogs[SOURCE_CATALOG]) && Boolean(catalogs[needed]);
  if (locale === current || !ready) return children;
  return (
    <I18nProvider
      catalogs={catalogs}
      digits={digits}
      locale={locale}
      locales={ACADEMORIX_LOCALES}
      onMissing={warnMissing}
    >
      {children}
    </I18nProvider>
  );
}

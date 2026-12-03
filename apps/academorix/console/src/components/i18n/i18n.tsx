import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { bindMoneyLocale } from "@academorix/domain";
import type { Digits } from "@academorix/i18n";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { createI18nHooks, I18nProvider } from "@academorix/i18n/react";
import { markFallbackWeb } from "@academorix/i18n/web/fallback";
import { BootSplash } from "@/components/boot-splash/boot-splash";
import { setFormatLocale } from "@/components/dashboard/datetime";
import { BOOT_ACADEMY } from "@/functions/boot/boot-academy.function";
import { deviceLanguages, formatRegion } from "@/functions/format-region";
import { fromUserEntries, toWrites } from "@/functions/locale-sync-model.function";
import { SHELL_NAMESPACE, SOURCE_CATALOG, strings } from "@/functions/strings.function";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { I18nProvider as AriaI18nProvider } from "react-aria-components";

import type { ConsoleMessageKey } from "./message-key";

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

/**
 * `useTn` / `<T>`: a key's text as a node, marked `<bdi lang="en" dir="ltr">` when it shows the
 * approved English a catalogue leaves out (legal and consent texts, `legal-fallback.keys`; ACA-3020).
 * Use them for every legal or consent text a screen draws; `t()` stays for attributes.
 * The key type adds the words console modules moved into their own namespaces (ACA-3070).
 */
export const { useI18n, useT, useTn, T } = createI18nHooks<ConsoleMessageKey, AcademorixLocale>();

type Catalogs = Record<string, Record<string, string>>;

/*
 * The strings load by namespace (2 Dec 2026, ACA-3042; src/build/catalog-namespaces.plugin.ts,
 * functions/strings.function.ts): the `shell` (frame, navigation, sign-in, errors, splash), English's
 * preloaded with the page, and route namespaces that load with their routes (the build wraps each lazy
 * module's `import()` so it resolves once its namespaces are in). The console paints once the shell of
 * English (every key's fallback) and of the active language are in; until then the boot splash the
 * page already shows stays up (`ConsoleI18n`).
 */

/** The language this browser starts in (stored choice, else the browser's; QA locales in dev only). */
function initialLocale(): AcademorixLocale {
  const stored = ACADEMORIX_LOCALES.resolve(read(LOCALE_KEY) ?? navigator.language);
  return ACADEMORIX_LOCALES.get(stored).qa && !SHOW_QA_LOCALES
    ? ACADEMORIX_LOCALES.defaultLocale
    : stored;
}

/**
 * Starts the shell of English and of this browser's language: called first thing by main.tsx, so the
 * strings are on their way (English's already preloaded by index.html) before React renders.
 */
export function startStrings(): Promise<void> {
  const catalog = ACADEMORIX_LOCALES.get(initialLocale()).catalog;
  strings.setActiveCatalog(catalog);
  return strings.ensure([SHELL_NAMESPACE], [SOURCE_CATALOG, catalog]);
}

/**
 * Every namespace of one language (and English), merged: for tests and stories that render
 * `ConsoleI18n` without effects (SSR) and need every string.
 */
export function loadCatalog(catalog: string): Promise<Record<string, string>> {
  return strings.loadEverything(catalog).then(() => ({ ...strings.catalog(catalog) }));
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
  const [locale, setLocaleState] = useState<AcademorixLocale>(initialLocale);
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
  const needed = ACADEMORIX_LOCALES.get(locale).catalog;
  // Re-render on every namespace that comes in (the store's catalogues are new objects then).
  useSyncExternalStore(strings.subscribe, strings.version, strings.version);
  // The language overlay: the core, then every namespace English has, in the active language; a lazy
  // module loads its own namespaces for the active language from here on.
  useEffect(() => {
    strings.setActiveCatalog(needed);
    void strings.ensureLanguage(needed);
  }, [needed]);
  // Keep showing the last ready language while the next one loads (no English flash).
  const [shown, setShown] = useState<AcademorixLocale | null>(null);
  // Ready: the shell of English and of the active language, and every namespace English has in the
  // active language too (a switch keeps the last language until then).
  const ready = [SHELL_NAMESPACE, ...strings.loaded(SOURCE_CATALOG)].every(
    (ns) => strings.isLoaded(SOURCE_CATALOG, ns) && strings.isLoaded(needed, ns),
  );
  if (ready && shown !== locale) setShown(locale); // derived state, updated during render
  const activeLocale = ready ? locale : shown;
  // A key no loaded namespace holds: nothing while strings are still out (and every namespace of the
  // language on screen is asked for), the key itself once everything is in (a missing key, as before).
  const painted = activeLocale ? ACADEMORIX_LOCALES.get(activeLocale).catalog : needed;
  const missingText = useCallback(
    (key: string) => {
      if (strings.complete(painted)) return key;
      void strings.loadEverything(painted);
      return "";
    },
    [painted],
  );
  // English, the language loading and the language on screen (the same one but during a switch).
  const sourceStrings = strings.catalog(SOURCE_CATALOG);
  const activeStrings = strings.catalog(needed);
  const paintedStrings = strings.catalog(painted);
  const catalogs = useMemo<Catalogs>(
    () => ({
      [SOURCE_CATALOG]: sourceStrings,
      [painted]: paintedStrings,
      [needed]: activeStrings,
    }),
    [sourceStrings, activeStrings, paintedStrings, needed, painted],
  );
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
  const digitsValue = useMemo(
    () => ({
      digits,
      setDigits,
    }),
    [digits, setDigits],
  );
  const persistValue = useMemo(() => ({ setPersist, hydrate }), [setPersist, hydrate]);
  // English dates follow the browser's region (en-GB: "14 Nov 2026", 16:40); see lib/format-region.ts.
  const region = useMemo(
    () => formatRegion(activeLocale ?? locale, deviceLanguages()),
    [activeLocale, locale],
  );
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
            region={region}
            onLocaleChange={setLocale}
            onMissing={warnMissing}
            missingText={missingText}
            renderFallback={markFallbackWeb}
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

/** The tenant's level renames as catalog overrides: `@academorix/tenancy` (ACA-2653 R2). */
export { TenantLabels } from "@academorix/tenancy";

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

import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { tenantLabelOverrides, type Digits } from "@academorix/i18n";
import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";
import en from "@academorix/i18n/locales/en.json";
import { createI18nHooks, I18nOverrides, I18nProvider } from "@academorix/i18n/react";
import { sport } from "@academorix/domain";
import { useScopeLabel, useScopeLevels } from "@academorix/tenancy";
import { setFormatLocale } from "@/components/dashboard/datetime";
import { loadServerText } from "@/lib/server-text";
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

/*
 * English ships in the entry chunk (the source catalog and every key's fallback); the other
 * catalogs (≈1 MB each) load on demand, so the first load doesn't carry every language.
 */
const LOADERS: Record<string, () => Promise<Record<string, string>>> = {
  ar: () => import("@academorix/i18n/locales/ar.json").then((m) => m.default),
  ru: () => import("@academorix/i18n/locales/ru.json").then((m) => m.default),
};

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
  hydrate: (values: {
    locale?: AcademorixLocale;
    digits?: "latn" | "arab";
    /** The academy's country: dates and numbers follow it (en-AE → dd/mm/yyyy). */
    region?: string | null;
  }) => void;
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
  const [region, setRegion] = useState<string | undefined>(undefined);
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
  const hydrate = useCallback<LocalePersistContextValue["hydrate"]>((values) => {
    if (values.locale) {
      write(LOCALE_KEY, values.locale);
      setLocaleState(values.locale);
    }
    if (values.digits) {
      write(DIGITS_KEY, values.digits);
      setDigitsState(values.digits);
    }
    if (values.region !== undefined) setRegion(values.region ?? undefined);
  }, []);
  const setPersist = useCallback((cb: PersistCallback | null) => {
    persist.current = cb;
  }, []);
  const [catalogs, setCatalogs] = useState<Catalogs>({ en });
  const needed = ACADEMORIX_LOCALES.get(locale).catalog;
  useEffect(() => {
    if (catalogs[needed] || !LOADERS[needed]) return;
    let live = true;
    LOADERS[needed]()
      .then((c) => live && setCatalogs((prev) => ({ ...prev, [needed]: c })))
      // Offline / chunk gone: stay on the English fallback rather than a blank console.
      .catch(() => live && setCatalogs((prev) => ({ ...prev, [needed]: {} })));
    return () => {
      live = false;
    };
  }, [needed, catalogs]);
  // API errors and validator sentences follow the language (their catalogs load on demand too).
  useEffect(() => {
    void loadServerText(needed).catch(() => undefined);
  }, [needed]);
  // Keep showing the last ready language while the next one loads (no English flash).
  const [shown, setShown] = useState<AcademorixLocale | null>(null);
  const ready = Boolean(catalogs[needed]) || !LOADERS[needed];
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
  // First paint in a language still loading: wait (index.html already set lang / dir).
  if (!activeLocale) return null;
  return (
    <LocalePersistContext.Provider value={persistValue}>
      <DigitsContext.Provider value={digitsValue}>
        <I18nProvider
          syncDocument
          catalogs={catalogs}
          digits={digits}
          locale={activeLocale}
          locales={ACADEMORIX_LOCALES}
          region={region}
          onLocaleChange={setLocale}
          onMissing={warnMissing}
        >
          <AriaLocale>{children}</AriaLocale>
        </I18nProvider>
      </DigitsContext.Provider>
    </LocalePersistContext.Provider>
  );
}

/*
 * Words the server and the domain registry send in English (structure terms, role names,
 * resource nouns, sport names): translated by catalog key when one exists, else shown as
 * given (a tenant's own rename stays as typed). Module state like `setFormatLocale`, set
 * before the children render, so table cells and column definitions can call it.
 */
let activeT: { dynamic(key: string, fallback: string): string } | null = null;

export function word(w: string): string {
  const slug = w
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  return activeT ? activeT.dynamic(`console.word.${slug}`, w) : w;
}

/** A sport's display name in the active language (`console.signup.sport.<key>`). */
export function sportName(key: string): string {
  const name = sport(key).name;
  return activeT ? activeT.dynamic(`console.signup.sport.${key}`, name) : name;
}

/** A server-built scope line ("All branches · …"): each part is translated when the catalog has it. */
export function scopeText(label: string): string {
  return label.split(" · ").map(word).join(" · ");
}

/** `useScopeLabel` with the level word in the active language (a tenant's rename stays as typed). */
export function useScopeWord() {
  const label = useScopeLabel();
  const { locale } = useI18n(); // the words are module state: re-derive when the language changes
  // oxlint-disable-next-line react/exhaustive-deps
  return useCallback(
    (key: string, opts?: { plural?: boolean }) => word(label(key, opts)),
    [label, locale],
  );
}

/** `StructureTerminology` (or any record of words) with each value translated. */
export function words<T extends { [K in keyof T]: string }>(terms: T): T {
  return Object.fromEntries(Object.entries<string>(terms).map(([k, v]) => [k, word(v)])) as T;
}

/**
 * React Aria (HeroUI) reads its own locale for popover placement, date/number fields and
 * RTL mirroring — hand it the same tag (language + region + digits).
 */
function AriaLocale({ children }: { children: ReactNode }) {
  const { formatLocale, t } = useI18n();
  activeT = t;
  // The shared date/number formatters are module state: set before children render.
  setFormatLocale(formatLocale);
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

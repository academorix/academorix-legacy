import { tenantLabelOverrides, type Digits } from "@academorix/i18n";
import {
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";
import en from "@academorix/i18n/locales/en.json";
import { createI18nHooks, I18nOverrides, I18nProvider } from "@academorix/i18n/react";
import { useScopeLevels } from "@academorix/tenancy";
import { setFormatLocale } from "@/components/dashboard/datetime";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  const setLocale = useCallback((next: AcademorixLocale) => {
    write(LOCALE_KEY, next);
    setLocaleState(next);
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
  // Keep showing the last ready language while the next one loads (no English flash).
  const [shown, setShown] = useState<AcademorixLocale | null>(null);
  const ready = Boolean(catalogs[needed]) || !LOADERS[needed];
  if (ready && shown !== locale) setShown(locale); // derived state, updated during render
  const activeLocale = ready ? locale : shown;
  const digitsValue = useMemo(
    () => ({
      digits,
      setDigits: (d: Digits) => {
        write(DIGITS_KEY, d);
        setDigitsState(d);
      },
    }),
    [digits],
  );
  // First paint in a language still loading: wait (index.html already set lang / dir).
  if (!activeLocale) return null;
  return (
    <DigitsContext.Provider value={digitsValue}>
      <I18nProvider
        syncDocument
        catalogs={catalogs}
        digits={digits}
        locale={activeLocale}
        locales={ACADEMORIX_LOCALES}
        onLocaleChange={setLocale}
        onMissing={warnMissing}
      >
        <AriaLocale>{children}</AriaLocale>
      </I18nProvider>
    </DigitsContext.Provider>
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

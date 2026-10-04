import { createI18n, isolate, tenantLabelOverrides, type Digits } from "@academorix/i18n";
import {
  ACADEMORIX_CATALOGS,
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
  type AcademorixMessageKey,
} from "@academorix/i18n/definitions";
import {
  applyNativeDirection,
  createI18nHooks,
  I18nOverrides,
  I18nProvider,
  promptDirectionReload,
} from "@academorix/i18n/native";
import { useScopeLevels } from "@academorix/tenancy";
import * as SecureStore from "expo-secure-store";
import * as Updates from "expo-updates";
import { LocaleProvider } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { DevSettings, I18nManager } from "react-native";

import { bindFormatLocale } from "@/lib/format";

/*
 * Mobile i18n. The language and digits choice live in SecureStore (read synchronously, like
 * the appearance), so the first frame is already in the right language. React Native fixes
 * the layout direction at launch: `applyStoredDirection()` runs before the first render, and
 * switching between LTR and RTL languages asks to restart — `Updates.reloadAsync()` (the app
 * restarts itself in release builds); development builds use the dev reload.
 */

async function reloadApp(): Promise<void> {
  // Debug builds: expo-updates has no update URL here and its reload is a no-op, so use the
  // dev reload. Release builds: expo-updates restarts the app on the embedded/latest bundle.
  if (__DEV__) {
    DevSettings.reload("Layout direction changed");
    return;
  }
  await Updates.reloadAsync();
}

const LOCALE_KEY = "academorix.locale";
const DIGITS_KEY = "academorix.digits";
/** Set when the language moves RTL → LTR; read (and cleared) by `NavigationDirection`. */
const NAV_RESET_KEY = "academorix.navDirectionReset";

function read(key: string): string | null {
  try {
    return SecureStore.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  void SecureStore.setItemAsync(key, value).catch(() => undefined);
}

function storedLocale(): AcademorixLocale {
  const l = ACADEMORIX_LOCALES.resolve(read(LOCALE_KEY));
  return ACADEMORIX_LOCALES.get(l).qa && !__DEV__ ? ACADEMORIX_LOCALES.defaultLocale : l;
}

/** Call once at start-up, before the first render: aligns I18nManager with the stored language. */
export function applyStoredDirection(): void {
  applyNativeDirection(ACADEMORIX_LOCALES.get(storedLocale()).dir);
}

export const { useI18n, useT, T } = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();

const DigitsContext = createContext<{ digits: Digits; setDigits: (d: Digits) => void }>({
  digits: "latn",
  setDigits: () => undefined,
});

/** Western digits (default) or Arabic-Indic — pending the owner's confirmation. */
export const useDigitsPreference = () => useContext(DigitsContext);

const warnMissing = __DEV__ ? (key: string) => console.warn(`[i18n] missing "${key}"`) : undefined;

export function AppI18n({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AcademorixLocale>(storedLocale);
  const [digits, setDigitsState] = useState<Digits>(() =>
    read(DIGITS_KEY) === "arab" ? "arab" : "latn",
  );

  // The date / relative helpers in lib/format read the language from this binding.
  bindFormatLocale(locale, digits);

  const setLocale = useCallback((next: AcademorixLocale) => {
    write(LOCALE_KEY, next);
    setLocaleState(next);
    const def = ACADEMORIX_LOCALES.get(next);
    if (applyNativeDirection(def.dir)) {
      if (def.dir === "ltr") write(NAV_RESET_KEY, "1");
      // Strings switch now; mirroring needs a restart. The prompt speaks the *new* language.
      const t = createI18n<AcademorixLocale, AcademorixMessageKey>({
        locales: ACADEMORIX_LOCALES,
        catalogs: ACADEMORIX_CATALOGS,
        locale: next,
      }).t;
      void promptDirectionReload(
        {
          title: t("common.restart.title"),
          message: t("common.restart.message", { language: def.nativeLabel, direction: def.dir }),
          restartNow: t("common.restart.now"),
          later: t("common.restart.later"),
          manualTitle: t("common.restart.manualTitle"),
          manualMessage: t("common.restart.manualMessage"),
          ok: t("common.ok"),
        },
        { reload: reloadApp },
      );
    }
  }, []);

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

  return (
    <DigitsContext.Provider value={digitsValue}>
      <I18nProvider
        catalogs={ACADEMORIX_CATALOGS}
        digits={digits}
        locale={locale}
        locales={ACADEMORIX_LOCALES}
        onLocaleChange={setLocale}
        onMissing={warnMissing}
      >
        {children}
      </I18nProvider>
    </DigitsContext.Provider>
  );
}

/** The tenant's level renames ("Squad", "Campus") as catalog overrides. */
export function TenantLabels({ children }: { children: ReactNode }) {
  const { levels } = useScopeLevels();
  const { locale } = useI18n();
  const overrides = useMemo(
    () => (levels ? tenantLabelOverrides(levels.all, ACADEMORIX_LOCALES.get(locale).catalog) : {}),
    [levels, locale],
  );
  return <I18nOverrides overrides={overrides}>{children}</I18nOverrides>;
}

/** Tab page titles are uppercase in the brand; Arabic has no case, so this is a no-op there. */
export function useTabTitle() {
  const { t, locale } = useI18n();
  return useCallback(
    (key: AcademorixMessageKey) => t(key).toLocaleUpperCase(ACADEMORIX_LOCALES.get(locale).catalog),
    [t, locale],
  );
}

/*
 * Direction helpers for running text. Layout mirrors on its own (logical classes, flex rows,
 * `I18nManager.swapLeftAndRightInRTL` in `@academorix/i18n/native`); a glyph inside a string
 * does not — "→" is not a bidi-mirrored character, so in Arabic it would point backwards.
 */

/** "→" in LTR, "←" in RTL: the arrow in a "from → to" phrase points the way the line reads. */
export function forwardArrow(): string {
  return I18nManager.isRTL ? "←" : "→";
}

/** `from → to` with each side isolated, so a Latin label or a date cannot reorder the phrase. */
export function transition(from: string, to: string): string {
  return `${isolate(from)} ${forwardArrow()} ${isolate(to)}`;
}

/**
 * For inputs whose content is always left-to-right — an email address, a phone number, card
 * digits. Pinning the field LTR keeps "+973 3312 3456" from reordering its groups and puts the
 * caret where the person types from; the field's label stays in the reading direction.
 */
export const LTR_INPUT = { direction: "ltr", writingDirection: "ltr" } as const;

/**
 * For `<NativeTabs unstable_nativeProps={NATIVE_TABS_DIRECTION}>`. The native tab bar follows the
 * *device* language, not `I18nManager`, so with the phone in English and the app in Arabic
 * "Today" would stay on the left. Read at module load: the direction only changes on a reload.
 */
export const NATIVE_TABS_DIRECTION = {
  direction: I18nManager.isRTL ? "rtl" : "ltr",
} as const;

/*
 * Native header direction after an Arabic → English switch. react-native-screens only ever
 * *applies* a header direction when the prop changes from its native default, which is "ltr" —
 * so "ltr" is never applied, while an "rtl" pass sets process-wide `UIAppearance` proxies on
 * every view inside a `UINavigationBar`. Switching language reloads JS inside the same process
 * (`DevSettings.reload` / `Updates.reloadAsync`), so after Arabic → English those proxies stay
 * RTL: large tab titles sit on the right and back chevrons point the wrong way until the app is
 * killed. On the first launch after that switch, the root navigator is mounted with "rtl" for
 * one frame and then "ltr" — a real prop change, so the native header applies LTR and resets
 * the proxies before any tab stack mounts. Every other launch passes the direction straight on.
 */
export function NavigationDirection({ children }: { children: ReactNode }) {
  const target = I18nManager.isRTL ? "rtl" : "ltr";
  const [reset] = useState(() => target === "ltr" && read(NAV_RESET_KEY) === "1");
  const [direction, setDirection] = useState<"rtl" | "ltr">(reset ? "rtl" : target);
  useEffect(() => {
    if (!reset) return;
    // A frame later, so the "rtl" props reach the native view before the "ltr" ones.
    const frame = requestAnimationFrame(() => setDirection("ltr"));
    void SecureStore.deleteItemAsync(NAV_RESET_KEY).catch(() => undefined);
    return () => cancelAnimationFrame(frame);
  }, [reset]);
  return <LocaleProvider direction={direction}>{children}</LocaleProvider>;
}

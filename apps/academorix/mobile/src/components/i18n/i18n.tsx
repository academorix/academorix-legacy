import { createI18n, isolate, tenantLabelOverrides, type Digits } from "@academorix/i18n";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions/locales";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  applyNativeDirection,
  createI18nHooks,
  I18nOverrides,
  I18nProvider,
  markFallbackNative,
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
import {
  ActivityIndicator,
  Alert,
  DevSettings,
  I18nManager,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { MOBILE_CATALOGS } from "../../functions/catalogs.function";
import { applyScriptTypography, type Script } from "../../functions/typography.function";

import { bindFormatLocale } from "@/src/functions/format.function";

/*
 * Mobile i18n. The language and digits choice live in SecureStore (read synchronously, like
 * the appearance), so the first frame is already in the right language. Signed in, they are the
 * member's settings `appearance.locale` / `.digits` on the server: `PreferencesSync`
 * (src/components/preferences-sync/preferences-sync.tsx) keeps the two in step, so a new device inherits them.
 *
 * React Native fixes the layout direction when the JS bundle starts (`I18nManager.isRTL`).
 * - Start-up: `applyStoredDirection()` runs before the first render. If the native direction
 *   does not match the stored language (an interrupted switch, a reinstall, the phone's own
 *   language), it fixes the flags and reloads the bundle at once, behind the splash screen —
 *   the person never sees a half-mirrored app.
 * - Switching between an LTR and an RTL language: the choice is persisted, an "Applying
 *   language…" cover shows for a moment, and the bundle reloads itself
 *   (`Updates.reloadAsync()` in release builds, the dev reload in development). No restart
 *   prompt; if the build cannot reload itself, the person is told to reopen the app.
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
/** When the last start-up direction reload happened (ms) — stops a reload loop. */
const DIR_RELOAD_KEY = "academorix.directionReloadAt";
/** A second start-up mismatch within this window is not reloaded again. */
const DIR_RELOAD_GUARD_MS = 15_000;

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
/** Synchronous write — for values that must be on disk before a reload. */
function writeNow(key: string, value: string) {
  try {
    SecureStore.setItem(key, value);
  } catch {
    write(key, value);
  }
}

function storedLocale(): AcademorixLocale {
  const l = ACADEMORIX_LOCALES.resolve(read(LOCALE_KEY));
  return ACADEMORIX_LOCALES.get(l).qa && !__DEV__ ? ACADEMORIX_LOCALES.defaultLocale : l;
}

/** Catalogs whose text is not Latin script; every other catalog (and pseudo-locale) is Latin. */
const CATALOG_SCRIPT: Readonly<Record<string, Script>> = {
  ar: "arabic",
  ur: "arabic",
  fa: "arabic",
  ru: "cyrillic",
  hi: "devanagari",
  bn: "bengali",
  ml: "malayalam",
  "zh-Hans": "han",
};

/** The writing system of a locale's text (pseudo-locales use the English catalog → Latin). */
export function scriptOf(locale: AcademorixLocale): Script {
  return CATALOG_SCRIPT[ACADEMORIX_LOCALES.get(locale).catalog] ?? "latin";
}

/** The writing system of the current language — for type that classes don't reach. */
export function useScript(): Script {
  return scriptOf(useI18n().locale);
}

/**
 * Call once at start-up, before the first render: applies the stored language's type and
 * aligns I18nManager with its direction. On a mismatch the bundle reloads straight away (the
 * splash screen is still up), so the first frame is laid out in the right direction.
 */
export function applyStoredDirection(): void {
  const locale = storedLocale();
  applyScriptTypography(scriptOf(locale));
  if (Platform.OS === "web") return;
  if (!applyNativeDirection(ACADEMORIX_LOCALES.get(locale).dir)) return;
  const last = Number(read(DIR_RELOAD_KEY) ?? 0);
  const now = Date.now();
  // The flags did not take on the last reload either (a build that ignores them): carry on
  // rather than loop. The next cold start picks them up.
  if (now - last < DIR_RELOAD_GUARD_MS) return;
  writeNow(DIR_RELOAD_KEY, String(now));
  void reloadApp().catch(() => undefined);
}

const i18nHooks = createI18nHooks<AcademorixMessageKey, AcademorixLocale>();
/**
 * `useTn` / `<T>`: a key's text as a node, drawn as a nested `<Text>` with `accessibilityLanguage`
 * "en" and `writingDirection` "ltr" when it shows the approved English a catalogue leaves out (legal
 * and consent texts, `legal-fallback.keys`; ACA-3020). Use them inside a `<Text>` for every legal or
 * consent text a screen draws; `t()` stays for accessibility labels, alerts and toasts.
 */
export const { useT, useTn, T } = i18nHooks;

/**
 * The member's number and date choice as a key (F2). Every `useI18n` caller reads it, so a changed
 * choice re-renders the screens that print numbers and dates; `lib/format` holds the choice itself
 * (`bindFormatPreferences`, bound by `src/components/settings/format-preferences.tsx`).
 */
export const FormatPrefsContext = createContext<string>("");

export const useI18n: typeof i18nHooks.useI18n = () => {
  useContext(FormatPrefsContext);
  return i18nHooks.useI18n();
};

const DigitsContext = createContext<{ digits: Digits; setDigits: (d: Digits) => void }>({
  digits: "latn",
  setDigits: () => undefined,
});

/** Western digits (default) or Arabic-Indic — pending the owner's confirmation. */
export const useDigitsPreference = () => useContext(DigitsContext);

const warnMissing = __DEV__ ? (key: string) => console.warn(`[i18n] missing "${key}"`) : undefined;

/** How long the "Applying language…" cover shows before the reload. */
const APPLY_COVER_MS = 350;

function translatorFor(locale: AcademorixLocale) {
  return createI18n<AcademorixLocale, AcademorixMessageKey>({
    locales: ACADEMORIX_LOCALES,
    catalogs: MOBILE_CATALOGS,
    locale,
  }).t;
}

/** Full-screen cover between choosing an LTR ⇄ RTL language and the reload, in that language. */
function ApplyingLanguage({ locale }: { locale: AcademorixLocale }) {
  const label = translatorFor(locale)("common.applyingLanguage");
  return (
    <View
      accessibilityLiveRegion="polite"
      accessibilityViewIsModal
      className="items-center justify-center gap-4 bg-background"
      style={StyleSheet.absoluteFill}
    >
      <ActivityIndicator accessibilityLabel={label} />
      <Text className="font-body-semibold text-base text-foreground">{label}</Text>
    </View>
  );
}

export function AppI18n({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<AcademorixLocale>(storedLocale);
  const [digits, setDigitsState] = useState<Digits>(() =>
    read(DIGITS_KEY) === "arab" ? "arab" : "latn",
  );

  // The date / relative helpers in lib/format read the language from this binding.
  bindFormatLocale(locale, digits);

  // The new language while its direction is being applied (the cover is up until the reload).
  const [applying, setApplying] = useState<AcademorixLocale | null>(null);

  const setLocale = useCallback((next: AcademorixLocale) => {
    const def = ACADEMORIX_LOCALES.get(next);
    const reload = Platform.OS !== "web" && applyNativeDirection(def.dir);
    if (!reload) {
      write(LOCALE_KEY, next);
      setLocaleState(next);
      applyScriptTypography(scriptOf(next));
      return;
    }
    // Direction changes: persist first (the reload reads it back synchronously), cover the
    // half-mirrored frame, then reload — no restart prompt, no manual restart.
    writeNow(LOCALE_KEY, next);
    if (def.dir === "ltr") writeNow(NAV_RESET_KEY, "1");
    writeNow(DIR_RELOAD_KEY, String(Date.now()));
    applyScriptTypography(scriptOf(next));
    setLocaleState(next);
    setApplying(next);
    // A beat so the cover paints before the bundle tears down.
    setTimeout(() => {
      reloadApp().catch(() => {
        // The build cannot reload itself: the strings have switched, mirroring waits for the
        // next launch (the flags are already saved).
        setApplying(null);
        const t = translatorFor(next);
        Alert.alert(t("common.restart.manualTitle"), t("common.restart.manualMessage"), [
          { text: t("common.ok") },
        ]);
      });
    }, APPLY_COVER_MS);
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
        catalogs={MOBILE_CATALOGS}
        digits={digits}
        locale={locale}
        locales={ACADEMORIX_LOCALES}
        onLocaleChange={setLocale}
        onMissing={warnMissing}
        renderFallback={markFallbackNative}
      >
        {children}
        {applying ? <ApplyingLanguage locale={applying} /> : null}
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

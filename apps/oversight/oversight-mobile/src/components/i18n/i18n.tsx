import { defineLocales, isolate, type MessageValues } from "@academorix/i18n";
import ar from "@academorix/i18n/locales/ar/oversight.json";
import en from "@academorix/i18n/locales/en/oversight.json";
import ru from "@academorix/i18n/locales/ru/oversight.json";
import {
  applyNativeDirection,
  findReload,
  I18nProvider,
  useI18n as useBaseI18n,
} from "@academorix/i18n/native";
import type { Band, LocalizedText } from "@academorix/oversight-api";
import { useSession } from "@academorix/oversight-api/react";
import * as Localization from "expo-localization";
import * as SecureStore from "expo-secure-store";
import * as Updates from "expo-updates";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, Alert, I18nManager, StyleSheet, Text, View } from "react-native";

import {
  APP_LOCALES,
  LOCALE_INFO,
  directionOf,
  offeredLocales,
  pickText,
  scriptOf,
  startLocale,
  type AppLocale,
} from "../../functions/locales.function";
import { bandKey, inSentence, termValues } from "../../functions/terms.function";
import { applyScriptTypography } from "../../functions/typography.function";

/*
 * The app's words: the Oversight catalogue of the shared package (`locales/<lang>/oversight.json`,
 * the web app's own), Arabic and Russian laid over English, with the authority's words filled in
 * (`src/functions/terms.function.ts`). The app's own messages are under `oversight.mobile.*`.
 *
 * Right to left (OM-M4). React Native fixes the layout direction when the bundle starts
 * (`I18nManager.isRTL`), so:
 * - at start-up `applyStoredDirection()` runs before the first render: if the native direction is
 *   not the saved language's (a switch that was interrupted, the phone's own language), it sets the
 *   flags and reloads at once, behind the splash screen, so nobody sees a half-mirrored frame;
 * - choosing a language of the other direction saves it, covers the screen with "Applying the
 *   language" in that language, and reloads the bundle. No restart prompt; a build that cannot
 *   reload itself says so and mirrors on the next launch.
 * The phone app's rules (`apps/academorix/mobile/src/components/i18n/i18n.tsx`), kept the same so both apps behave alike.
 */

export type AppKey = keyof typeof en;

const CATALOGS = {
  en,
  ar: { ...en, ...ar },
  ru: { ...en, ...(ru as Record<string, string>) },
};

const LOCALES = defineLocales(
  Object.fromEntries(
    APP_LOCALES.map((code) => [
      code,
      {
        label: LOCALE_INFO[code].label,
        nativeLabel: LOCALE_INFO[code].nativeLabel,
        dir: LOCALE_INFO[code].dir,
      },
    ]),
  ) as Record<AppLocale, { label: string; nativeLabel: string; dir: "ltr" | "rtl" }>,
  { defaultLocale: "en" },
);

const LOCALE_KEY = "academorix.oversight.locale";
/** When the last start-up direction reload happened (ms): stops a reload loop. */
const DIR_RELOAD_KEY = "academorix.oversight.directionReloadAt";
const DIR_RELOAD_GUARD_MS = 15_000;
/** How long the cover shows before the reload, so it paints first. */
const APPLY_COVER_MS = 350;

function read(key: string): string | null {
  try {
    return SecureStore.getItem(key);
  } catch {
    return null;
  }
}

/** Synchronous: the value must be on disk before a reload. */
function writeNow(key: string, value: string): void {
  try {
    SecureStore.setItem(key, value);
  } catch {
    void SecureStore.setItemAsync(key, value).catch(() => undefined);
  }
}

function deviceTags(): string[] {
  try {
    return Localization.getLocales().map((l) => l.languageTag);
  } catch {
    return [];
  }
}

function storedLocale(): AppLocale {
  return startLocale(read(LOCALE_KEY), deviceTags());
}

async function reloadApp(): Promise<void> {
  // Debug builds have no update URL, so expo-updates' reload does nothing there: the dev reload.
  if (__DEV__) {
    const reload = findReload();
    if (!reload) throw new Error("no reload");
    await reload();
    return;
  }
  await Updates.reloadAsync();
}

/**
 * Before the first render: the saved language's type, and the native direction made to match it.
 * On a mismatch the bundle reloads straight away, behind the splash screen.
 */
export function applyStoredDirection(): void {
  const locale = storedLocale();
  applyScriptTypography(scriptOf(locale));
  if (!applyNativeDirection(directionOf(locale))) return;
  const last = Number(read(DIR_RELOAD_KEY) ?? 0);
  const now = Date.now();
  // The flags did not take on the last reload either: carry on rather than loop.
  if (now - last < DIR_RELOAD_GUARD_MS) return;
  writeNow(DIR_RELOAD_KEY, String(now));
  void reloadApp().catch(() => undefined);
}

function translatorOf(locale: AppLocale) {
  const catalog: Record<string, string> = CATALOGS[locale];
  return (key: AppKey) => catalog[key] ?? en[key];
}

/** The cover between choosing a language of the other direction and the reload, in that language. */
function ApplyingLanguage({ locale }: { locale: AppLocale }) {
  const label = translatorOf(locale)("oversight.mobile.language.applying");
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
  const [locale, setLocaleState] = useState<AppLocale>(storedLocale);
  const [applying, setApplying] = useState<AppLocale | null>(null);
  const profile = useSession().data?.profile ?? null;

  const setLocale = useCallback((next: AppLocale) => {
    const reload = applyNativeDirection(directionOf(next));
    writeNow(LOCALE_KEY, next);
    applyScriptTypography(scriptOf(next));
    setLocaleState(next);
    if (!reload) return;
    writeNow(DIR_RELOAD_KEY, String(Date.now()));
    setApplying(next);
    setTimeout(() => {
      reloadApp().catch(() => {
        // The build cannot reload itself: the words have switched; the layout mirrors on the
        // next launch (the flags are saved).
        setApplying(null);
        const t = translatorOf(next);
        Alert.alert(
          t("oversight.mobile.language.reopenTitle"),
          t("oversight.mobile.language.reopenBody"),
          [{ text: t("oversight.mobile.language.reopenDone") }],
        );
      });
    }, APPLY_COVER_MS);
  }, []);

  return (
    <I18nProvider
      gregorianOnly
      catalogs={CATALOGS}
      // Latin digits in every language, as on the web; the profile's region and clock when known.
      locale={locale}
      locales={LOCALES}
      region={profile?.country ?? null}
      timeZone={profile?.timeZone ?? null}
      onLocaleChange={setLocale}
    >
      {children}
      {applying ? <ApplyingLanguage locale={applying} /> : null}
    </I18nProvider>
  );
}

export interface AppI18nValue {
  locale: AppLocale;
  dir: "ltr" | "rtl";
  /** Whether the running layout is mirrored (it changes only on a reload). */
  isRTL: boolean;
  setLocale: (locale: AppLocale) => void;
  /** The languages offered to this person (the authority's, English and Arabic always). */
  offered: AppLocale[];
  /** A message of the catalogue, with the authority's words filled in. */
  t: (key: AppKey, values?: MessageValues) => string;
  /** A key built at runtime (`oversight.visit.status.${status}`): the message, or the fallback. */
  td: (key: string, fallback: string, values?: MessageValues) => string;
  /** A name the authority keeps in its languages, in this one. */
  text: (value: LocalizedText) => string;
  /** The band word of the authority's set. */
  band: (band: Band) => string;
  inSentence: (word: string) => string;
  format: ReturnType<typeof useBaseI18n>["format"];
}

export function useI18n(): AppI18nValue {
  const base = useBaseI18n<AppLocale, AppKey>();
  const profile = useSession().data?.profile ?? null;
  return useMemo(() => {
    const locale = base.locale;
    const terms = termValues(profile, locale, (key, fallback) => base.t.dynamic(key, fallback));
    return {
      locale,
      dir: base.dir,
      isRTL: I18nManager.isRTL,
      setLocale: base.setLocale,
      offered: offeredLocales(profile?.languages ?? null),
      t: (key, values) => base.t(key, { ...terms, ...values }),
      td: (key, fallback, values) => base.t.dynamic(key, fallback, { ...terms, ...values }),
      text: (value) => pickText(value, locale),
      band: (band) => base.t.dynamic(bandKey(profile, band), band),
      inSentence: (word) => inSentence(word, locale),
      format: base.format,
    };
  }, [base, profile]);
}

export function useT(): AppI18nValue["t"] {
  return useI18n().t;
}

/**
 * Direction for running text: layout mirrors on its own (logical classes, flex rows), a glyph
 * inside a string does not. A Latin name inside an Arabic sentence is isolated so it cannot
 * reorder the words around it.
 */
export { isolate };

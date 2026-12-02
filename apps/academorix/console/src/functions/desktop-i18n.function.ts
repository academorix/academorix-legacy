import { createI18n } from "@academorix/i18n";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { markFallback } from "@academorix/i18n/react";
import { markFallbackWeb } from "@academorix/i18n/web/fallback";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import en from "@/constants/desktop-strings/en.json";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The desktop app's own words (the native menus' labels, the first-run welcome, "This computer"
 * in Preferences, the shortcuts sheet's desktop group) live in `src/desktop-strings/*.json`,
 * not in the console's catalogue: only code that runs inside the app imports this module, so a
 * browser's first load never carries them. English ships with the desktop chunk; Arabic and
 * Russian load on demand, like the console's own. `scripts/__tests__/desktop-strings.test.mjs` keeps the
 * three files in step (same keys, same placeholders), except the legal and consent keys
 * `packages/figentra/i18n/legal-fallback.keys` lists as `desktop:<key>` (ACA-2987): a catalogue
 * that is not approved (Russian) leaves them out, so the translator falls back to the approved
 * English, never a raw key, and `dt.langOf` reports it for the "translation pending review" line.
 */
export type DesktopKey = keyof typeof en;
type Catalog = Readonly<Record<string, string>>;

const LOADERS: Readonly<Record<string, () => Promise<Catalog>>> = {
  ar: () => import("@/constants/desktop-strings/ar.json").then((m) => m.default),
  ru: () => import("@/constants/desktop-strings/ru.json").then((m) => m.default),
};

export type DesktopT = ((key: DesktopKey, values?: Record<string, string | number>) => string) & {
  /**
   * The fallback language a key shows in (`"en"`) when the active catalogue leaves it out, else
   * null; null too while that catalogue is still loading, so no pending line flashes in Arabic.
   */
  langOf: (key: DesktopKey) => string | null;
  /**
   * The text as a node: marked `<bdi lang="en" dir="ltr">` when it shows the approved English the
   * active catalogue leaves out (`legal-fallback.keys` `desktop:` keys, ACA-3020), plain otherwise.
   * For text the page draws; attributes keep `dt()`.
   */
  node: (key: DesktopKey, values?: Record<string, string | number>) => ReactNode;
};

/** `dt(key, values)` in the console's active language (English until the others have loaded). */
export function useDesktopT(): DesktopT {
  const { locale } = useI18n();
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({ en });
  const needed = ACADEMORIX_LOCALES.get(locale).catalog;
  useEffect(() => {
    const load = LOADERS[needed];
    if (catalogs[needed] || !load) return;
    let live = true;
    load()
      .then((c) => live && setCatalogs((prev) => ({ ...prev, [needed]: c })))
      // Offline / chunk gone: the English words stay.
      .catch(() => live && setCatalogs((prev) => ({ ...prev, [needed]: {} })));
    return () => {
      live = false;
    };
  }, [needed, catalogs]);
  return useMemo(() => {
    const i18n = createI18n<AcademorixLocale, DesktopKey>({
      locales: ACADEMORIX_LOCALES,
      catalogs,
      locale,
    });
    // A language with no desktop catalogue (French …) reads English throughout: nothing to wait for.
    const loaded = Object.hasOwn(catalogs, needed) || !LOADERS[needed];
    const langOf = (key: DesktopKey) => (loaded ? i18n.t.langOf(key) : null);
    return Object.assign(
      (key: DesktopKey, values?: Record<string, string | number>) => i18n.t(key, values),
      {
        langOf,
        node: (key: DesktopKey, values?: Record<string, string | number>) =>
          markFallback({ langOf }, markFallbackWeb, key, i18n.t(key, values)),
      },
    );
  }, [catalogs, locale, needed]);
}

/**
 * One desktop text outside React (a notice after the app signed out): in `locale`, English while
 * that language can't be loaded.
 */
export async function desktopText(
  key: DesktopKey,
  locale: AcademorixLocale,
  values?: Record<string, string | number>,
): Promise<string> {
  const needed = ACADEMORIX_LOCALES.get(locale).catalog;
  const load = LOADERS[needed];
  const extra: Catalog = load ? await load().catch(() => ({})) : {};
  const i18n = createI18n<AcademorixLocale, DesktopKey>({
    locales: ACADEMORIX_LOCALES,
    catalogs: { en, [needed]: extra },
    locale,
  });
  return i18n.t(key, values);
}

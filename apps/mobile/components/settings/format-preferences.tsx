import { useEffectiveSettings } from "@academorix/api/react";
import type { ReactNode } from "react";

import { bindFormatPreferences } from "@/lib/format";
import { normalisePrefs, prefsKey } from "@/lib/format-preferences";
import { FormatPrefsContext } from "@/lib/i18n";
import { useSession } from "@/lib/session";

/**
 * Applies the member's own number and date choices (`locale.numberFormat`, `locale.dateFormat`, user
 * scope) to every number and date the app prints (F2: a choice that changed nothing). It reads the
 * effective user settings, binds them for `lib/format` before the screens below render, and publishes
 * the choice as a key so the screens that call `useI18n` re-render when it changes. Signed out, or
 * before the server answers, the app language's own habit applies.
 */
export function FormatPreferences({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const settings = useEffectiveSettings(me ? "user" : null);
  const entry = (key: string) => settings.data?.entries.find((e) => e.key === key)?.value;
  const prefs = normalisePrefs({
    dateFormat: entry("locale.dateFormat"),
    numberFormat: entry("locale.numberFormat"),
  });
  bindFormatPreferences(prefs);
  return (
    <FormatPrefsContext.Provider value={prefsKey(prefs)}>{children}</FormatPrefsContext.Provider>
  );
}

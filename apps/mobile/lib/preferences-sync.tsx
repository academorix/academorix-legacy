import type { EffectiveSettingEntry, SettingKey } from "@academorix/api";
import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { useConsent } from "@academorix/analytics/native";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions";
import { useEffect, useMemo, useRef } from "react";

import { analytics } from "./analytics";
import { useDigitsPreference, useI18n } from "./i18n";
import { reconcile, type Pref, type Seen } from "./preferences-reconcile";

/*
 * Signed in only: the member's language, digits (`appearance.locale` / `.digits`) and analytics
 * consent (`privacy.analytics`) live on the server as user-scope settings (spec 049), so they
 * follow the person to every device. The device keeps its own copy for the first frame and for
 * the time before sign-in; `reconcile` decides which side moves (see its header).
 */

const SERVER_LOCALES = new Set(["en", "ar", "ru"]);

/** A user-scope value the person actually stored (an inherited default is "no value"). */
const stored = (e: EffectiveSettingEntry | undefined): Pref =>
  e?.overridden && typeof e.value === "string" && e.value !== "unset" ? e.value : null;

function useSynced(
  entries: Map<string, EffectiveSettingEntry> | null,
  key: SettingKey,
  device: Pref,
  apply: (v: string) => void,
) {
  const save = useSaveSetting().mutate;
  const seen = useRef<Seen | null>(null);
  const server = entries ? stored(entries.get(key)) : null;
  useEffect(() => {
    if (!entries) return;
    const step = reconcile(seen.current, server, device);
    seen.current = { server, device };
    if (step.apply !== undefined) apply(step.apply);
    // A failed save keeps the device's choice; the next change or launch retries.
    if (step.push !== undefined)
      save({ scope: "user", key, value: step.push }, { onError: () => undefined });
    // `apply` is a fresh closure each render; the values are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, server, device, key, save]);
}

export function PreferencesSync() {
  const user = useEffectiveSettings("user");
  const { locale, setLocale } = useI18n();
  const { digits, setDigits } = useDigitsPreference();
  const { state } = useConsent();
  const map = useMemo(
    () => (user.data ? new Map(user.data.entries.map((e) => [e.key as string, e])) : null),
    [user.data],
  );

  useSynced(map, "appearance.locale", SERVER_LOCALES.has(locale) ? locale : null, (v) => {
    const next = ACADEMORIX_LOCALES.resolve(v) as AcademorixLocale;
    if (next !== locale) setLocale(next);
  });
  useSynced(map, "appearance.digits", digits, (v) => setDigits(v === "arab" ? "arab" : "latn"));
  useSynced(
    map,
    "privacy.analytics",
    state.status === "set" ? (state.choices.analytics ? "granted" : "denied") : null,
    (v) =>
      analytics.consent.dispatch(
        v === "granted" ? { type: "save", analytics: true, replay: false } : { type: "reject_all" },
      ),
  );
  return null;
}

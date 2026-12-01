import type { EffectiveSettingEntry, SettingKey } from "@academorix/api";
import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
import { useConsent } from "@academorix/analytics/native";
import { ACADEMORIX_LOCALES, type AcademorixLocale } from "@academorix/i18n/definitions/locales";
import * as SecureStore from "expo-secure-store";
import { useEffect, useMemo, useRef } from "react";

import { analytics } from "../analytics/analytics";
import { setHapticsEnabled } from "#functions/haptics.function";
import { useDigitsPreference, useI18n } from "../i18n/i18n";
import { setMotionPreference } from "../motion/motion";
import { reconcile, type Pref, type Seen } from "#functions/preferences-reconcile.function";

/*
 * Signed in only: the member's language, digits (`appearance.locale` / `.digits`) and analytics
 * consent (`privacy.analytics`) live on the server as user-scope settings (spec 049), so they
 * follow the person to every device. The device keeps its own copy for the first frame and for
 * the time before sign-in; `reconcile` decides which side moves (see its header).
 */

// The fifteen values of the server's `appearance.locale` enum (services/platform/identity/accounts/src/modules/identity/functions/settings.function.ts,
// LANG-L01d). Until the server offers them, a refused save is dropped (`onError` below) and the phone
// keeps its own choice.
const SERVER_LOCALES = new Set([
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
]);

/** A user-scope value the person actually stored (an inherited default is "no value"). */
const stored = (e: EffectiveSettingEntry | undefined): Pref =>
  e?.overridden && typeof e.value === "string" && e.value !== "unset" ? e.value : null;

/** Where a device value whose save is not yet confirmed survives a bundle reload. */
const pendingKey = (key: SettingKey) => `academorix.pendingPref.${key}`;
function readPending(key: SettingKey): Pref {
  try {
    return SecureStore.getItem(pendingKey(key));
  } catch {
    return null;
  }
}
/** Synchronous set: a language switch reloads the bundle a moment after the push starts. */
function writePending(key: SettingKey, value: string | null) {
  try {
    if (value === null) void SecureStore.deleteItemAsync(pendingKey(key)).catch(() => undefined);
    else SecureStore.setItem(pendingKey(key), value);
  } catch {
    // Best effort: without it a reload mid-save falls back to the server value.
  }
}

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
    const pending = seen.current === null ? readPending(key) : null;
    const step = reconcile(seen.current, server, device, pending);
    seen.current = { server, device };
    // The server has caught up, or its value replaces the device's: nothing is pending.
    if (server !== null && server === device) writePending(key, null);
    if (step.apply !== undefined) {
      writePending(key, null);
      apply(step.apply);
    }
    // A failed save keeps the device's choice; the next change or launch retries.
    if (step.push !== undefined) {
      writePending(key, step.push);
      save({ scope: "user", key, value: step.push }, { onError: () => undefined });
    }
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
  // spec 057 V.24: server-only (no device copy); signed out, the defaults apply again.
  const haptics = map?.get("appearance.haptics")?.value;
  const motion = map?.get("appearance.reduceMotion")?.value;
  useEffect(() => {
    setHapticsEnabled(haptics !== false);
    return () => setHapticsEnabled(true);
  }, [haptics]);
  useEffect(() => {
    setMotionPreference(motion === "reduce" || motion === "full" ? motion : "system");
    return () => setMotionPreference("system");
  }, [motion]);
  return null;
}

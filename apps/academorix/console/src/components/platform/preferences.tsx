import type { EffectiveSettingEntry } from "@academorix/api";
import { useEffectiveSettings, useSaveSetting } from "@academorix/api/react";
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

import { configureFormats } from "@/components/dashboard/format";

import { setSingleKeyShortcuts } from "./command-center/shortcuts";

import {
  PREFERENCE_KEYS,
  PREFS_STORAGE_KEY,
  DEFAULT_PREFERENCES,
  fromEntries,
  sanitizePreferences,
  type Preferences,
} from "./preferences-model";

export * from "./preferences-model";

/*
 * A person's console preferences (spec 051, design.md D4, D13, D14). Stored as settings
 * user-scope keys (services/id/identity/src/modules/identity/functions/settings.function.ts) so they follow the person across devices,
 * and cached in localStorage so the first paint never waits on the network. A field the registry
 * has no key for yet (`LOCAL_PREFERENCES`, empty today) would live in localStorage only.
 *
 * `PreferencesProvider` (app-wide) holds the values and applies the side effects: density on
 * `<html data-density>`, date/time/zone on the shared formatters. `PreferencesSync` (inside
 * the signed-in shell) loads the server's values once and writes each change back.
 * Language and digits stay in `@/components/i18n/i18n` (they predate this; same user keys).
 */

function readStored(): Preferences {
  try {
    const s = window.localStorage.getItem(PREFS_STORAGE_KEY);
    return sanitizePreferences(s ? JSON.parse(s) : null);
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

function store(p: Preferences) {
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* storage blocked: the choice lasts for this tab */
  }
}

type Persist = (field: keyof Preferences, value: string) => void;

interface PreferencesState {
  prefs: Preferences;
  setPreference<K extends keyof Preferences>(field: K, value: Preferences[K]): void;
  /** Replace from the server without writing back. */
  hydrate(p: Preferences): void;
  /** The signed-in shell registers the server write. */
  setPersist(p: Persist | null): void;
}

const Ctx = createContext<PreferencesState | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Preferences>(readStored);
  const persist = useRef<Persist | null>(null);

  // The shared formatters are module state: set them before children render (a no-op when
  // nothing changed). Density is document state, applied after commit.
  configureFormats(prefs);
  // The keydown listeners read the single-key switch as module state too (WCAG 2.1.4).
  setSingleKeyShortcuts(prefs.singleKeyShortcuts === "on");
  useEffect(() => {
    document.documentElement.dataset.density = prefs.density;
  }, [prefs.density]);

  const setPreference = useCallback(
    <K extends keyof Preferences>(field: K, value: Preferences[K]) => {
      setPrefs((p) => {
        const next = sanitizePreferences({ ...p, [field]: value });
        store(next);
        return next;
      });
      persist.current?.(field, value);
    },
    [],
  );
  const hydrate = useCallback((p: Preferences) => {
    store(p);
    setPrefs(p);
  }, []);
  const setPersist = useCallback((p: Persist | null) => {
    persist.current = p;
  }, []);

  const value = useMemo(
    () => ({ prefs, setPreference, hydrate, setPersist }),
    [prefs, setPreference, hydrate, setPersist],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePreferences() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePreferences outside PreferencesProvider");
  return { prefs: ctx.prefs, setPreference: ctx.setPreference };
}

/** Whether single-key shortcuts are on (WCAG 2.1.4); the default outside the provider. */
export function useSingleKeyShortcuts(): boolean {
  const ctx = useContext(Ctx);
  return (ctx?.prefs.singleKeyShortcuts ?? DEFAULT_PREFERENCES.singleKeyShortcuts) === "on";
}

/** The person's time format (Preferences); the default ("locale") outside the provider. */
export function useTimeFormat(): Preferences["timeFormat"] {
  const ctx = useContext(Ctx);
  return ctx?.prefs.timeFormat ?? DEFAULT_PREFERENCES.timeFormat;
}

/**
 * Signed-in only: pulls the person's saved preferences once and pushes each change. A failed
 * write keeps the local choice (it is a preference, not a record); the next load reconciles.
 */
export function PreferencesSync() {
  const ctx = useContext(Ctx);
  const user = useEffectiveSettings("user");
  const save = useSaveSetting();
  const hydrated = useRef(false);
  const mutate = save.mutate;

  useEffect(() => {
    if (!ctx || hydrated.current || !user.data) return;
    hydrated.current = true;
    const overridden = user.data.entries.filter((e) => e.overridden);
    if (overridden.length)
      ctx.hydrate({ ...ctx.prefs, ...partial(fromEntries(overridden), overridden) });
  }, [ctx, user.data]);

  useEffect(() => {
    if (!ctx) return;
    ctx.setPersist((field, value) => {
      const key = PREFERENCE_KEYS[field];
      // A field with no server key yet (LOCAL_PREFERENCES) stays in this browser's storage.
      if (key) mutate({ scope: "user", key, value }, { onError: () => undefined });
    });
    return () => ctx.setPersist(null);
  }, [ctx, mutate]);

  return null;
}

/** Only the fields the server actually stores (not defaults filled in by sanitize). */
function partial(p: Preferences, entries: readonly Pick<EffectiveSettingEntry, "key">[]) {
  const out: Partial<Preferences> = {};
  for (const [field, key] of Object.entries(PREFERENCE_KEYS) as [keyof Preferences, string][])
    if (entries.some((e) => e.key === key)) (out as Record<string, string>)[field] = p[field];
  return out;
}

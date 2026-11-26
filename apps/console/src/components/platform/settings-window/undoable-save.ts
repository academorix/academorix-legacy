import { useCallback, useEffect, useRef } from "react";

import { useT } from "@/lib/i18n";

import { notify } from "../notify";
import { usePreferences, type Preferences } from "../preferences";

/*
 * "Your settings save as you go, with Undo" (R1-06). The You pages call this instead of saving
 * silently: the change is saved at once, then a toast says so with one Undo that puts the previous
 * value back (and saves that too, quietly). One helper for every You page; `saveWithUndo` is the
 * general form for a value that lives somewhere other than the preferences.
 */

/** Saves `next` through `apply`, then offers Undo, which applies `previous` without another toast. */
export function saveWithUndo<V>(
  apply: (value: V) => void,
  previous: V,
  next: V,
  copy: { saved: string; undo: string },
): void {
  apply(next);
  notify.success(copy.saved, {
    action: { label: copy.undo, onPress: () => apply(previous) },
  });
}

/** The "Saved" / "Undo" words, for a page that saves a value of its own with `saveWithUndo`. */
export function useUndoCopy() {
  const t = useT();
  return { saved: t("console.prefs.savedToast"), undo: t("console.prefs.undo") };
}

/** `setPreference` with the Undo toast; same signature, so a page swaps one line. */
export function useUndoablePreference() {
  const t = useT();
  const { prefs, setPreference } = usePreferences();
  // The latest values, so an Undo restores what the person had when they changed it.
  const current = useRef(prefs);
  useEffect(() => {
    current.current = prefs;
  }, [prefs]);
  return useCallback(
    <K extends keyof Preferences>(field: K, value: Preferences[K]) => {
      const previous = current.current[field];
      if (previous === value) return;
      saveWithUndo((v) => setPreference(field, v), previous, value, {
        saved: t("console.prefs.savedToast"),
        undo: t("console.prefs.undo"),
      });
    },
    [setPreference, t],
  );
}

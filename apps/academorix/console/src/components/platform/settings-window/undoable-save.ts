import { useCallback, useEffect, useRef } from "react";

import { useT } from "@/components/i18n/i18n";

import { notify } from "../notify";
import { usePreferences, type Preferences } from "../preferences";

/*
 * "Your settings save as you go, with Undo" (R1-06). The You pages call this instead of saving
 * silently: the change is saved at once, then a toast says so with one Undo that puts the previous
 * value back (and saves that too, quietly). One helper for every You page; `saveWithUndo` is the
 * general form for a value that lives somewhere other than the preferences.
 *
 * Every Undo says what it undoes (ui.md "Feedback", ACA-2470): the helper has no name of its own, so
 * each caller hands over the setting it changed ("Undo change to Density"), down to the leaf.
 */

/** The toast's words: "Saved", and the Undo's accessible name (what it undoes). */
export interface UndoCopy {
  saved: string;
  /** The Undo's accessible name, already translated ("Undo change to Density"). */
  undoName: string;
}

/** Saves `next` through `apply`, then offers Undo, which applies `previous` without another toast. */
export function saveWithUndo<V>(
  apply: (value: V) => void,
  previous: V,
  next: V,
  copy: UndoCopy,
): void {
  apply(next);
  notify.success(copy.saved, {
    undo: { label: copy.undoName, onUndo: () => apply(previous) },
  });
}

/**
 * The words for `saveWithUndo` on a You page: give it the changed setting's own label (the row's
 * label, already translated) and it names the Undo after it ("Undo change to Language").
 */
export function useUndoCopy(): (setting: string) => UndoCopy {
  const t = useT();
  return useCallback(
    (setting: string) => ({
      saved: t("console.prefs.savedToast"),
      undoName: t("console.prefs.undoSetting", { setting }),
    }),
    [t],
  );
}

/**
 * `setPreference` with the Undo toast; the third argument is the setting's own label (the row's),
 * which names the Undo ("Undo change to Density").
 */
export function useUndoablePreference() {
  const { prefs, setPreference } = usePreferences();
  const copyFor = useUndoCopy();
  // The latest values, so an Undo restores what the person had when they changed it.
  const current = useRef(prefs);
  useEffect(() => {
    current.current = prefs;
  }, [prefs]);
  return useCallback(
    <K extends keyof Preferences>(field: K, value: Preferences[K], setting: string) => {
      const previous = current.current[field];
      if (previous === value) return;
      saveWithUndo((v) => setPreference(field, v), previous, value, copyFor(setting));
    },
    [setPreference, copyFor],
  );
}

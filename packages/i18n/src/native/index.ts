import { Alert, DevSettings, I18nManager } from "react-native";

import type { Direction } from "../core/rtl";

export * from "../react";

/**
 * React Native reads the layout direction once, at start-up. Switching between an LTR and an
 * RTL language updates the strings immediately, but mirroring needs `I18nManager.forceRTL` and
 * an app reload.
 */

/** The direction the running app was laid out with. */
export function nativeDirection(): Direction {
  return I18nManager.isRTL ? "rtl" : "ltr";
}

/** Whether moving to `dir` needs a reload to mirror the layout. */
export function needsDirectionReload(dir: Direction): boolean {
  return nativeDirection() !== dir;
}

/**
 * Tells React Native which direction to use from the next launch. Call it with the stored
 * language at start-up and whenever the language changes. Returns whether a reload is needed.
 */
export function applyNativeDirection(dir: Direction): boolean {
  I18nManager.allowRTL(true);
  I18nManager.swapLeftAndRightInRTL(true);
  const change = needsDirectionReload(dir);
  if (change) I18nManager.forceRTL(dir === "rtl");
  return change;
}

type ReloadFn = () => Promise<unknown> | unknown;

interface ExpoGlobal {
  expo?: { modules?: { ExpoUpdates?: { reload?: ReloadFn } } };
}

/**
 * How the app can reload itself: an injected function first (e.g. `Updates.reloadAsync`),
 * then the expo-updates native module when the build includes it, then the dev-menu reload in
 * development. `null` means the person has to restart the app.
 */
export function findReload(reload?: ReloadFn): ReloadFn | null {
  if (reload) return reload;
  const updates = (globalThis as ExpoGlobal).expo?.modules?.ExpoUpdates;
  if (typeof updates?.reload === "function") return () => updates.reload?.();
  if (typeof __DEV__ !== "undefined" && __DEV__ && typeof DevSettings?.reload === "function")
    return () => DevSettings.reload("Layout direction changed");
  return null;
}

export interface ReloadPromptCopy {
  title: string;
  message: string;
  restartNow: string;
  later: string;
  /** Shown when the app cannot reload itself. */
  manualTitle: string;
  manualMessage: string;
  ok: string;
}

/**
 * Asks to restart so the new direction takes effect. Resolves with what happened:
 * `reloaded` (the reload was started), `later` (the person chose later — the next launch
 * picks it up), `manual` (no reload available; the person was told to close and reopen).
 */
export function promptDirectionReload(
  copy: ReloadPromptCopy,
  opts?: { reload?: ReloadFn },
): Promise<"reloaded" | "later" | "manual"> {
  const reload = findReload(opts?.reload);
  return new Promise((resolve) => {
    if (!reload) {
      Alert.alert(
        copy.manualTitle,
        copy.manualMessage,
        [{ text: copy.ok, onPress: () => resolve("manual") }],
        {
          cancelable: true,
          onDismiss: () => resolve("manual"),
        },
      );
      return;
    }
    Alert.alert(
      copy.title,
      copy.message,
      [
        { text: copy.later, style: "cancel", onPress: () => resolve("later") },
        {
          text: copy.restartNow,
          onPress: () => {
            resolve("reloaded");
            void Promise.resolve(reload()).catch(() => undefined);
          },
        },
      ],
      { cancelable: true, onDismiss: () => resolve("later") },
    );
  });
}

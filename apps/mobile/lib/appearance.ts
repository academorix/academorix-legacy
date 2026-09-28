import * as SecureStore from "expo-secure-store";
import { Uniwind } from "uniwind";

/** The person's theme choice. Night (dark) is the brand default; light and system are opt-in. */
export type Appearance = "system" | "light" | "dark";

const KEY = "academorix.appearance";
export const DEFAULT_APPEARANCE: Appearance = "dark";

function isAppearance(v: unknown): v is Appearance {
  return v === "system" || v === "light" || v === "dark";
}

/** The stored choice (synchronous, so the first frame already has the right theme). */
export function storedAppearance(): Appearance {
  try {
    const v = SecureStore.getItem(KEY);
    return isAppearance(v) ? v : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

/** Apply the stored choice — call once at startup, before the first render. */
export function applyStoredAppearance(): void {
  Uniwind.setTheme(storedAppearance());
}

/** Apply and persist a new choice (Settings → Appearance). */
export function setAppearance(v: Appearance): void {
  Uniwind.setTheme(v);
  void SecureStore.setItemAsync(KEY, v).catch(() => undefined);
}

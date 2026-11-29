import * as SplashScreen from "expo-splash-screen";

/*
 * The launch screen (the 120 pt symbol, `app.json` → expo-splash-screen). `app/_layout.tsx` hides it
 * once the fonts and the session are ready. It goes with no fade, so the first-open opening
 * (ACA-2835, `components/onboarding/opening.tsx`) takes over the same symbol in the same place
 * without a cross-fade, and the opening starts its clock only once the launch screen is gone
 * (`onLaunchScreenHidden`).
 */

let hidden = false;
let hiding = false;
const waiters = new Set<() => void>();

export async function hideLaunchScreen(): Promise<void> {
  if (hidden || hiding) return;
  hiding = true;
  try {
    SplashScreen.setOptions({ fade: false, duration: 0 });
    await SplashScreen.hideAsync();
  } catch {
    // Already hidden (a fast refresh) or never shown: either way it is not on screen.
  } finally {
    hidden = true;
    hiding = false;
    for (const w of waiters) w();
    waiters.clear();
  }
}

export const launchScreenHidden = (): boolean => hidden;

/** Calls `listener` once the launch screen is gone (at once if it already is); returns its cancel. */
export function onLaunchScreenHidden(listener: () => void): () => void {
  if (hidden) {
    listener();
    return () => {};
  }
  waiters.add(listener);
  return () => {
    waiters.delete(listener);
  };
}

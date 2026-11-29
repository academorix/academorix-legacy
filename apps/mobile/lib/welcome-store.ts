import AsyncStorage from "@react-native-async-storage/async-storage";

/*
 * The welcome carousel is shown once per device, before anyone signs in — so the flag is not
 * per user and sign-out must not clear it.
 */
export const WELCOME_SEEN_KEY = "academorix.welcome.seen";

export async function hasSeenWelcome(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(WELCOME_SEEN_KEY)) === "1";
  } catch {
    return true; // storage unreadable: never trap someone in the carousel
  }
}

export async function markWelcomeSeen(): Promise<void> {
  await AsyncStorage.setItem(WELCOME_SEEN_KEY, "1").catch(() => undefined);
}

/*
 * The first-open opening (ACA-2835) plays once per install, before the welcome slides. Marked when
 * it starts (a closed app never replays it) and when a link skips it; like the welcome flag, not
 * per user, never cleared by sign-out, gone with the app.
 */
export const OPENING_SEEN_KEY = "academorix.opening.seen";

export async function hasSeenOpening(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(OPENING_SEEN_KEY)) === "1";
  } catch {
    return true; // storage unreadable: go straight to the welcome
  }
}

export async function markOpeningSeen(): Promise<void> {
  await AsyncStorage.setItem(OPENING_SEEN_KEY, "1").catch(() => undefined);
}

/*
 * The academy hint for the welcome (spec 057 V.32): the public workspace slug a link opened the
 * welcome with (`…/welcome?workspace=<slug>` or `?academy=<slug>`), kept on the device so the
 * carousel stays branded if the app is closed before sign-in. Only a public slug, never a
 * member's data; the server re-resolves it every time (a hint, never a tenant choice).
 */
export const WELCOME_ACADEMY_KEY = "academorix.welcome.academy";

export async function readAcademyHint(): Promise<string | null> {
  try {
    return (await AsyncStorage.getItem(WELCOME_ACADEMY_KEY)) || null;
  } catch {
    return null;
  }
}

export async function rememberAcademyHint(slug: string): Promise<void> {
  await AsyncStorage.setItem(WELCOME_ACADEMY_KEY, slug).catch(() => undefined);
}

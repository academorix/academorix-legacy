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

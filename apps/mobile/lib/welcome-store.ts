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

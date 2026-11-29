import { clearJourneyCaches, type JourneyCache } from "@academorix/api/react";
import AsyncStorage from "@react-native-async-storage/async-storage";

/*
 * The app's Local Cache for onboarding (spec 045 criterion 2.5): device storage that survives an
 * app kill and is kept out of cloud backups.
 *
 * - AsyncStorage is used here, not SecureStore, because a run with its answers can exceed
 *   SecureStore's ~2 KB value limit.
 * - On iOS, AsyncStorage marks its directory excluded from iCloud backup
 *   (`RCTAsyncStorageExcludeFromBackup` defaults to true).
 * - On Android the app has no backup rules yet (PENDING: exclude `RKStorage` once a backup policy
 *   is added).
 * - Nothing secret is stored: a step's answers are plain preferences.
 *
 * The cache is cleared on sign-out (2.6).
 */

export const deviceJourneyCache: JourneyCache = {
  get: (key) => AsyncStorage.getItem(key).catch(() => null),
  set: (key, value) => AsyncStorage.setItem(key, value).catch(() => undefined),
  remove: (key) => AsyncStorage.removeItem(key).catch(() => undefined),
};

export const journeyScope = (
  tenantId: string | null | undefined,
  userId: string | null | undefined,
) => (tenantId && userId ? `${tenantId}.${userId}` : null);

export function clearDeviceJourneys(
  tenantId: string | null | undefined,
  userId: string | null | undefined,
): Promise<void> {
  const scope = journeyScope(tenantId, userId);
  return scope ? clearJourneyCaches(deviceJourneyCache, scope) : Promise.resolve();
}

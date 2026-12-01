/**
 * Pure helpers for the push token the app registers (F-1). The server sends through Expo's push
 * service (`services/platform/notifications/src/modules/notifications/services/channels.service.ts`) and accepts only Expo push tokens for
 * ios / android (`validPushToken` in `services/platform/notifications/src/modules/notifications/actions/api.action.ts`), so the app asks
 * for `getExpoPushTokenAsync` with the EAS project id, never the raw APNs / FCM device token.
 */

/** The shape the server accepts for ios / android; kept in step with `EXPO_TOKEN` in api.ts. */
export const EXPO_PUSH_TOKEN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]{10,}\]$/;

export function isExpoPushToken(token: unknown): token is string {
  return typeof token === "string" && EXPO_PUSH_TOKEN.test(token);
}

interface ConfigLike {
  expoConfig?: { extra?: { eas?: { projectId?: unknown } } } | null;
  easConfig?: { projectId?: unknown } | null;
}

/** The EAS project id from `expo-constants` (app.json `extra.eas.projectId`), or null. */
export function easProjectId(c: ConfigLike): string | null {
  const id = c.expoConfig?.extra?.eas?.projectId ?? c.easConfig?.projectId;
  return typeof id === "string" && id.trim() ? id.trim() : null;
}

/*
 * Notification center hooks. Every key sits under "notifications" (the user's inbox and
 * preferences) or "admin" (console reads), so a write refreshes exactly what it touches.
 *
 * Generated (F15): the inbox, preferences and three admin reads come from
 * `generated/hooks/notifications.ts` (`pnpm gen:hooks`); the rest, the nine generated writes
 * (wrapped, see there) and the optimistic and job hooks, is in `custom/notifications.tsx`. This file
 * keeps the names screens import.
 */

export {
  useAdminAudienceOptions,
  useAdminDeliveryLog,
  useAdminNotificationSettings,
  useNotificationPreferences,
  useNotifications,
} from "../generated/hooks/notifications";
export * from "./custom/notifications";

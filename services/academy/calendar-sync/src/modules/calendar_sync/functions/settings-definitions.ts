import { defineSettings } from "@academorix/settings";

/*
 * Calendar-sync settings (spec 049 task 9, row 2.8) as Settings Service keys: data only (the
 * Settings Service's registry and `pnpm academorix gen settings` import it). `calendar.overlay.enabled`
 * replaces the former `calendar_prefs` row (a member's free/busy overlay switch, per academy);
 * calendar-sync reads and writes it through `./settings-read.ts`.
 */

export default defineSettings("calendar", {
  "calendar.overlay.enabled": {
    type: "boolean",
    default: true,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: {
      label: "setting.calendar.overlay.enabled",
      description: "setting.calendar.overlay.enabled.description",
    },
    keywords: ["calendar", "busy", "overlay", "agenda", "coach"],
    page: "general",
    group: "calendar",
    order: 1,
    surfaces: ["console"],
  },
});

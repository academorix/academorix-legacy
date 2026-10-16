import { defineSettings } from "@academorix/settings";

/*
 * Calendar sync's one setting as a `calendar.*` key — spec 049's Definitions File (data and
 * pure validators only). `calendar.overlayEnabled` is a member's own console preference
 * (show connected coaches' busy blocks on the agenda), kept per academy and per person
 * (`perTenantUser`): the same person may switch it off in one academy and on in another. It is
 * written at the `user` scope through the generic `PUT /settings/values` (own value only) —
 * `./settings.ts` is how calendar-sync reads and writes it.
 */
export default defineSettings("calendar", {
  "calendar.overlayEnabled": {
    type: "boolean",
    default: true,
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    sensitivity: "public",
    i18n: { label: "setting.calendar.overlayEnabled" },
    page: "calendar",
    group: "agenda",
    order: 1,
    surfaces: ["console"],
  },
});

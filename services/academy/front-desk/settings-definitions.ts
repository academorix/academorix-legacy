import { defineSettings } from "@academorix/settings";

/*
 * Front desk's academy setting as a `frontDesk.*` key — spec 049's Definitions File (data and
 * pure validators only). The values live in the Settings Service; `./settings.ts` reads and
 * writes them.
 *
 * `frontDesk.walkInPayerUserId` is not a preference anyone edits: it is the id of commerce's
 * synthetic "Walk-in customer" payer for this academy, remembered so the desk and commerce keep
 * agreeing on one payer. It is `operatorOnly` (no academy member may set it through the generic
 * write) and only the day-pass sale writes it, through the settings service's system move.
 */
export default defineSettings("frontDesk", {
  "frontDesk.walkInPayerUserId": {
    type: "string",
    default: "", // "" = commerce has not been asked yet
    scopes: ["tenant"],
    operatorOnly: true,
    permission: { tenant: "settings.tenant.edit" },
    // An internal id, read by desk staff only.
    sensitivity: "pii",
    viewPermission: "visitors.manage",
    i18n: { label: "setting.frontDesk.walkInPayerUserId" },
    page: "frontDesk",
    group: "pos",
    surfaces: ["console"],
    validate: (v) => (v === "" || /^usr_[0-9a-z]+$/.test(String(v)) ? null : "must be a user id"),
  },
});

import { STAFF_PHOTO_NOTICE_VERSION, staffPhotoNoticeValueError } from "@academorix/domain";
import { defineSettings } from "@academorix/settings";

/*
 * The staff notice line before an official photo is shown (ACA-683, SP-4; CTO decision
 * 2026-11-26; rules in `@academorix/domain` staff-photos.ts). Owned by tenancy, which keeps the
 * staff official photos; declared here beside the Settings Service's registry list.
 *
 * - `staff.photo.requireAcknowledgement` (academy, on by default): a staff member's approved
 *   photo is shown to others only once they acknowledged the notice line.
 * - `staff.photo.noticeAcknowledged` (the member's own value in this academy): the notice
 *   version they acknowledged, `""` until then. Its settings history is the record (who + when).
 */
export default defineSettings("tenancy", {
  "staff.photo.requireAcknowledgement": {
    type: "boolean",
    default: true,
    scopes: ["tenant"],
    permission: { tenant: "settings.tenant.edit" },
    sensitivity: "public",
    i18n: {
      label: "setting.staff.photo.requireAcknowledgement",
      description: "setting.staff.photo.requireAcknowledgement.description",
    },
    keywords: ["staff", "photo", "official photo", "notice", "acknowledge", "families"],
    page: "general",
    group: "staffPhotos",
    order: 2,
    ui: { customPage: "users-access" },
    surfaces: ["console"],
  },
  "staff.photo.noticeAcknowledged": {
    type: "string",
    default: "",
    scopes: ["user"],
    permission: {},
    perTenantUser: true,
    validate: (v) => staffPhotoNoticeValueError(v),
    sensitivity: "public",
    i18n: {
      label: "setting.staff.photo.noticeAcknowledged",
      description: "setting.staff.photo.noticeAcknowledged.description",
    },
    keywords: ["staff", "photo", "notice", "acknowledge", STAFF_PHOTO_NOTICE_VERSION],
    page: "general",
    group: "staffPhotos",
    order: 3,
    ui: { customPage: "users-access" },
    surfaces: ["console"],
  },
});

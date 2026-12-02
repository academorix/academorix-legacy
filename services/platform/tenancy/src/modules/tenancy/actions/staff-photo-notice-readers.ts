import { warn } from "encore.dev/log";
import { config, settings } from "~encore/clients";

import {
  NOTICE_ACK_KEY,
  REQUIRE_ACK_KEY,
  type StaffPhotoNoticeReaders,
} from "./staff-photo-notice-gate";

/** The platform flag that makes iam the only judge of "the viewer is staff" (ACA-2956; off). */
export const VIEWER_STAFF_BY_GRANT_DATES_FLAG = "staffPhoto.viewerStaffByGrantDates";

/** Whether the flag is on; a store that can't be read counts as off (the earlier rule). */
export async function viewerStaffByGrantDatesOn(): Promise<boolean> {
  try {
    const answer = await config.platformCapabilityFlag({ key: VIEWER_STAFF_BY_GRANT_DATES_FLAG });
    return answer.source === "store" && answer.on;
  } catch (e) {
    warn("staff photo notice: grant-dates flag unreadable; the earlier staff rule stands", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/*
 * The readers of the staff photo notice gate (ACA-683; the rule is in staff-photo-notice-gate.ts)
 * for one academy, through the Settings Service: the academy's `staff.photo.requireAcknowledgement`
 * (`tenantValues`, public key) and the staff members' own `staff.photo.noticeAcknowledged`
 * (`memberAnswers`, its closed key list). The tenant id comes from the caller's session or, for the
 * website, from marketing's host resolution: never from a client. A failed read throws, and the
 * gate then fails safe (initials).
 */
export function staffPhotoNoticeReaders(
  tenantId: string,
  viewerIsStaff?: () => Promise<boolean>,
): StaffPhotoNoticeReaders {
  return {
    requireAcknowledgement: async () => {
      const { tenants } = await settings.tenantValues({
        tenantIds: [tenantId],
        keys: [REQUIRE_ACK_KEY],
      });
      const mine = tenants.find((t) => t.tenantId === tenantId);
      if (!mine) throw new Error("staff photo notice: the academy setting was not answered");
      return mine.values[REQUIRE_ACK_KEY];
    },
    acknowledgements: async (userIds) =>
      (await settings.memberAnswers({ tenantId, key: NOTICE_ACK_KEY, userIds })).answers,
    ...(viewerIsStaff ? { viewerIsStaff, viewerStaffByGrantDates: viewerStaffByGrantDatesOn } : {}),
  };
}

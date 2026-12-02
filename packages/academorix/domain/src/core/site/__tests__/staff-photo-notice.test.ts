import { describe, expect, it } from "vitest";

import {
  STAFF_PHOTO_NOTICE_VERSION,
  staffPhotoNoticeAcknowledged,
  staffPhotoNoticeValueError,
  staffPhotoRequiresAcknowledgement,
  staffPhotoVisible,
} from "../../people/staff-photos";

describe("staff photo notice line (ACA-683)", () => {
  it("asks for the acknowledgement unless the academy turned it off explicitly", () => {
    expect(staffPhotoRequiresAcknowledgement(undefined)).toBe(true);
    expect(staffPhotoRequiresAcknowledgement(null)).toBe(true);
    expect(staffPhotoRequiresAcknowledgement("false")).toBe(true);
    expect(staffPhotoRequiresAcknowledgement(true)).toBe(true);
    expect(staffPhotoRequiresAcknowledgement(false)).toBe(false);
  });

  it("counts only the current notice version as acknowledged", () => {
    expect(staffPhotoNoticeAcknowledged(STAFF_PHOTO_NOTICE_VERSION)).toBe(true);
    expect(staffPhotoNoticeAcknowledged("")).toBe(false);
    expect(staffPhotoNoticeAcknowledged("2020-01-01")).toBe(false);
    expect(staffPhotoNoticeAcknowledged(true)).toBe(false);
  });

  it("stores empty or the current version only", () => {
    expect(staffPhotoNoticeValueError("")).toBeNull();
    expect(staffPhotoNoticeValueError(STAFF_PHOTO_NOTICE_VERSION)).toBeNull();
    expect(staffPhotoNoticeValueError("2020-01-01")).not.toBeNull();
    expect(staffPhotoNoticeValueError(true)).not.toBeNull();
  });

  it("shows an approved photo to others only after the acknowledgement while it is asked for", () => {
    const base = { hasApproved: true, requireAcknowledgement: true, acknowledged: false };
    expect(staffPhotoVisible(base)).toBe(false);
    expect(staffPhotoVisible({ ...base, acknowledged: true })).toBe(true);
    expect(staffPhotoVisible({ ...base, requireAcknowledgement: false })).toBe(true);
    expect(staffPhotoVisible({ ...base, self: true })).toBe(true);
    expect(staffPhotoVisible({ ...base, hasApproved: false, acknowledged: true, self: true })).toBe(
      false,
    );
  });
});

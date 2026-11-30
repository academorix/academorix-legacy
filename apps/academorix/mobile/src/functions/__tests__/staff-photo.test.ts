import { ApiError, type MyStaffPhoto, type StaffPhotoLink } from "@academorix/api";
import { describe, expect, it } from "vitest";

import {
  isStaffPersona,
  myStaffPhotoView,
  staffAvatarSource,
  staffPhotoFailure,
  staffPhotoPill,
  staffPhotoWanted,
} from "../staff-photo.function";

const link = (userId: string): StaffPhotoLink => ({
  userId,
  staffId: "stf_1",
  url: `https://files.example/t/${userId}/v/256?sig=abc`,
  expiresAt: "2026-11-14T10:05:00Z",
});

const mine = (over: Partial<MyStaffPhoto> = {}): MyStaffPhoto => ({
  eligible: true,
  staffId: "stf_1",
  status: "missing",
  approved: null,
  pending: null,
  rejection: null,
  mode: "warn",
  ...over,
});

const approved = {
  url: "https://files.example/t/f1/v/1024?sig=a",
  expiresAt: "2026-11-14T10:05:00Z",
  approvedAt: "2026-11-01T09:00:00Z",
};

describe("StaffAvatar: photo or character", () => {
  it("never asks for a photo for a guardian or an athlete", () => {
    expect(staffPhotoWanted("guardian", "usr_1")).toBe(false);
    expect(staffPhotoWanted("athlete", "usr_1")).toBe(false);
    // Even when a link is somehow at hand, they keep their character.
    expect(staffAvatarSource({ role: "guardian", userId: "usr_1", link: link("usr_1") })).toEqual({
      photoUrl: null,
      verified: false,
    });
    expect(staffAvatarSource({ role: "athlete", userId: "usr_1", link: link("usr_1") })).toEqual({
      photoUrl: null,
      verified: false,
    });
  });

  it("asks for staff roles with a login only", () => {
    for (const role of ["coach", "admin", "owner", "medical"])
      expect(staffPhotoWanted(role, "usr_1")).toBe(true);
    expect(staffPhotoWanted("coach", null)).toBe(false);
    expect(staffPhotoWanted("coach", "")).toBe(false);
  });

  it("draws the character while there is no approved photo (no link, loading, none)", () => {
    expect(staffAvatarSource({ role: "coach", userId: "usr_1", link: null })).toEqual({
      photoUrl: null,
      verified: false,
    });
    expect(staffAvatarSource({ role: "coach", userId: "usr_1", link: undefined })).toEqual({
      photoUrl: null,
      verified: false,
    });
  });

  it("shows the approved photo with the verified mark", () => {
    expect(staffAvatarSource({ role: "coach", userId: "usr_1", link: link("usr_1") })).toEqual({
      photoUrl: "https://files.example/t/usr_1/v/256?sig=abc",
      verified: true,
    });
  });

  it("never shows someone else's photo", () => {
    expect(staffAvatarSource({ role: "coach", userId: "usr_1", link: link("usr_2") })).toEqual({
      photoUrl: null,
      verified: false,
    });
  });

  it("own photo only in a staff persona", () => {
    expect(isStaffPersona("coach")).toBe(true);
    expect(isStaffPersona("staff")).toBe(true);
    expect(isStaffPersona("family")).toBe(false);
    expect(isStaffPersona("athlete")).toBe(false);
    expect(isStaffPersona(null)).toBe(false);
  });
});

describe("My official photo: states", () => {
  it("missing: photo needed, nothing to withdraw", () => {
    const v = myStaffPhotoView(mine());
    expect(v.pill).toEqual({ tone: "warning", labelKey: "staffPhoto.needed" });
    expect(v.approvedUrl).toBeNull();
    expect(v.waiting).toBeNull();
    expect(v.canWithdraw).toBe(false);
    expect(v.blockNotice).toBe(false);
  });

  it("checking: the sent photo is being scanned, no link yet, the sheet re-reads", () => {
    const v = myStaffPhotoView(
      mine({
        status: "pending",
        pending: { url: null, state: "checking", submittedAt: "2026-11-14T10:00:00Z" },
      }),
    );
    expect(v.waiting).toEqual({ state: "checking", url: null });
    expect(v.pollWhileChecking).toBe(true);
    expect(v.canWithdraw).toBe(true);
    expect(v.pill).toEqual({ tone: "warning", labelKey: "staffPhoto.status.pending" });
  });

  it("waiting: checked and waiting for approval, shown to its owner", () => {
    const v = myStaffPhotoView(
      mine({
        status: "pending",
        pending: {
          url: "https://files.example/t/f2/v/1024?sig=b",
          state: "ready",
          submittedAt: "2026-11-14T10:00:00Z",
        },
      }),
    );
    expect(v.waiting).toEqual({ state: "waiting", url: "https://files.example/t/f2/v/1024?sig=b" });
    expect(v.pollWhileChecking).toBe(false);
  });

  it("failed: the check failed; the link is never shown", () => {
    const v = myStaffPhotoView(
      mine({
        status: "pending",
        pending: { url: "https://x/y", state: "failed", submittedAt: "2026-11-14T10:00:00Z" },
      }),
    );
    expect(v.waiting).toEqual({ state: "failed", url: null });
    expect(v.canWithdraw).toBe(true);
    expect(v.pollWhileChecking).toBe(false);
  });

  it("rejected: the reviewer's reason is shown", () => {
    const v = myStaffPhotoView(
      mine({
        status: "rejected",
        rejection: { reason: "Face the camera", rejectedAt: "2026-11-14T10:00:00Z" },
      }),
    );
    expect(v.rejectedReason).toBe("Face the camera");
    expect(v.pill).toEqual({ tone: "danger", labelKey: "staffPhoto.status.rejected" });
    expect(v.canWithdraw).toBe(false);
  });

  it("approved: the photo with the mark; it cannot be withdrawn by its owner", () => {
    const v = myStaffPhotoView(mine({ status: "approved", approved }));
    expect(v.approvedUrl).toBe(approved.url);
    expect(v.pill).toEqual({ tone: "success", labelKey: "staffPhoto.status.approved" });
    expect(v.canWithdraw).toBe(false);
  });

  it("a new photo waits while the approved one keeps showing (not 'needed')", () => {
    const v = myStaffPhotoView(
      mine({
        status: "pending",
        approved,
        pending: { url: null, state: "checking", submittedAt: "2026-11-14T10:00:00Z" },
      }),
    );
    expect(v.approvedUrl).toBe(approved.url);
    expect(v.waiting?.state).toBe("checking");
    expect(v.pill.tone).toBe("neutral");
  });

  it("block mode shows the notice only while nothing is approved", () => {
    expect(myStaffPhotoView(mine({ mode: "block" })).blockNotice).toBe(true);
    expect(
      myStaffPhotoView(mine({ mode: "block", status: "approved", approved })).blockNotice,
    ).toBe(false);
  });

  it("not staff here: no controls", () => {
    const v = myStaffPhotoView(mine({ eligible: false, staffId: null }));
    expect(v.eligible).toBe(false);
    expect(v.canWithdraw).toBe(false);
  });

  it("the status chip carries a word for every status", () => {
    expect(staffPhotoPill({ status: "missing", approved: null }).labelKey).toBe(
      "staffPhoto.needed",
    );
    expect(staffPhotoPill({ status: "pending", approved: null }).labelKey).toBe(
      "staffPhoto.status.pending",
    );
  });
});

describe("My official photo: failures", () => {
  it("aborted and a changed photo reload the sheet", () => {
    expect(staffPhotoFailure(new ApiError("aborted", "changed")).reload).toBe(true);
    const changed = Object.assign(new ApiError("failed_precondition", "A newer photo"), {
      errorCode: "tenancy_staff_photo_changed",
    });
    expect(staffPhotoFailure(changed).reload).toBe(true);
  });

  it("any other refusal just shows its message", () => {
    expect(staffPhotoFailure(new ApiError("permission_denied", "No staff role")).reload).toBe(
      false,
    );
    expect(staffPhotoFailure(new Error("offline")).reload).toBe(false);
  });
});

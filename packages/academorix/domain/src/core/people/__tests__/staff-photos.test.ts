import { describe, expect, it } from "vitest";

import { parseAvatarConfig } from "../../avatars/avatar-config";
import { defaultAvatar } from "../../avatars/default-avatars";
import {
  STAFF_PHOTO_MODES,
  STAFF_PHOTO_PURGE_DAYS,
  checkRejectReason,
  isStaffRole,
  photoBlockedMessage,
  staffPhotoMode,
  staffPhotoShownFor,
  staffPhotoStatus,
} from "../staff-photos";

describe("staffPhotoStatus", () => {
  const row = (o: Partial<Parameters<typeof staffPhotoStatus>[0] & object> = {}) => ({
    approvedFileId: null,
    pendingFileId: null,
    rejectedAt: null,
    ...o,
  });

  it("is missing with nothing stored (or no row at all)", () => {
    expect(staffPhotoStatus(null)).toEqual({ status: "missing", hasApproved: false });
    expect(staffPhotoStatus(row())).toEqual({ status: "missing", hasApproved: false });
  });

  it("a waiting photo wins, and says whether an approved one still shows", () => {
    expect(staffPhotoStatus(row({ pendingFileId: "fil_p" }))).toEqual({
      status: "pending",
      hasApproved: false,
    });
    expect(staffPhotoStatus(row({ pendingFileId: "fil_p", approvedFileId: "fil_a" }))).toEqual({
      status: "pending",
      hasApproved: true,
    });
    expect(
      staffPhotoStatus(row({ pendingFileId: "fil_p", rejectedAt: "2026-11-14T10:00:00Z" })).status,
    ).toBe("pending");
  });

  it("approved, then rejected", () => {
    expect(staffPhotoStatus(row({ approvedFileId: "fil_a" }))).toEqual({
      status: "approved",
      hasApproved: true,
    });
    // A rejected replacement leaves the earlier approved photo showing.
    expect(
      staffPhotoStatus(row({ approvedFileId: "fil_a", rejectedAt: "2026-11-14T10:00:00Z" })),
    ).toEqual({ status: "approved", hasApproved: true });
    expect(staffPhotoStatus(row({ rejectedAt: new Date() }))).toEqual({
      status: "rejected",
      hasApproved: false,
    });
  });
});

describe("staffPhotoMode", () => {
  it("defaults to warn; only an exact block blocks", () => {
    expect(STAFF_PHOTO_MODES).toEqual(["warn", "block"]);
    expect(staffPhotoMode("block")).toBe("block");
    expect(staffPhotoMode("warn")).toBe("warn");
    for (const v of [undefined, null, "", "BLOCK", "on", true, 1, {}])
      expect(staffPhotoMode(v)).toBe("warn");
  });
});

describe("roles", () => {
  it("staff roles are every role but the family ones", () => {
    for (const r of [
      "owner",
      "admin",
      "branch_manager",
      "coach",
      "head_coach",
      "front_desk",
      "finance",
      "medical",
      "dsl",
      "viewer",
      "custom:rol_x",
    ])
      expect(isStaffRole(r)).toBe(true);
    for (const r of ["guardian", "parent_guardian", "athlete", null, undefined, ""])
      expect(isStaffRole(r)).toBe(false);
  });

  it("guardians and athletes are never shown a staff photo", () => {
    expect(staffPhotoShownFor("guardian")).toBe(false);
    expect(staffPhotoShownFor("athlete")).toBe(false);
    for (const r of ["owner", "admin", "medical", "coach"])
      expect(staffPhotoShownFor(r)).toBe(true);
  });
});

describe("checkRejectReason", () => {
  it("needs 3 to 200 characters on one line, trimmed", () => {
    expect(checkRejectReason("  Face not visible  ")).toEqual({
      ok: true,
      reason: "Face not visible",
    });
    expect(checkRejectReason("ok!")).toEqual({ ok: true, reason: "ok!" });
    expect(checkRejectReason("x".repeat(200)).ok).toBe(true);
    expect(checkRejectReason("x".repeat(201)).ok).toBe(false);
    expect(checkRejectReason("no").ok).toBe(false);
    expect(checkRejectReason("   ").ok).toBe(false);
    expect(checkRejectReason(null).ok).toBe(false);
    expect(checkRejectReason("first line\nsecond line").ok).toBe(false);
  });
});

describe("the vetting gate's wording and retention", () => {
  it("names the person and the reason, never a file", () => {
    expect(photoBlockedMessage("Omar Head")).toBe(
      "Omar Head can't be assigned: official photo not approved",
    );
    expect(STAFF_PHOTO_PURGE_DAYS).toBe(30);
  });
});

/*
 * Families' and athletes' avatars do not change with this slice: there is no photo part in the
 * avatar allow-list for any audience, and the drawn default for an athlete and a guardian is the
 * same character as before (one seed each, pinned).
 */
describe("family and athlete avatars are unchanged", () => {
  it("no audience can put a photo (or a file id) in its avatar", () => {
    for (const audience of ["athlete", "member"] as const) {
      for (const key of ["photo", "photoFileId", "officialPhoto", "photoUrl"]) {
        const r = parseAvatarConfig({ [key]: "fil_x" }, audience);
        expect(r).toEqual({ ok: false, reason: "The avatar has a part that does not exist" });
      }
    }
  });

  it("an athlete's and a guardian's default character are the same as before", () => {
    const athlete = defaultAvatar({ role: "athlete", seed: "ath_01HZYX", sportKey: "football" });
    const guardian = defaultAvatar({ role: "guardian", seed: "usr_01HZYX" });
    expect(athlete).toMatchInlineSnapshot(`
      {
        "badgeOff": false,
        "character": {
          "background": "sky",
          "beard": null,
          "belt": null,
          "colourway": "home",
          "expression": "smile",
          "glasses": null,
          "hair": "long-straight",
          "head": "oval",
          "outfit": "football",
          "role": "athlete",
          "skin": "s1",
          "style": "soft3d",
          "tone": "auburn",
        },
        "initials": null,
        "pattern": "pitch",
        "pictogram": "sport-football",
        "role": "athlete",
        "seasonOff": false,
        "tint": {
          "ground": {
            "hex": "#B5FF56",
            "token": "--volt",
          },
          "ink": {
            "hex": "#090B08",
            "token": "--night",
          },
          "key": "volt",
          "pattern": {
            "hex": "#D5FFA7",
            "token": "--volt-300",
          },
          "slash": {
            "hex": "#090B08",
            "token": "--night",
          },
        },
      }
    `);
    expect(guardian).toMatchInlineSnapshot(`
      {
        "badgeOff": false,
        "character": {
          "background": "lilac",
          "beard": null,
          "belt": null,
          "colourway": null,
          "expression": "smile",
          "glasses": null,
          "hair": "curly",
          "head": "round",
          "outfit": "guardian",
          "role": "guardian",
          "skin": "s1",
          "style": "soft3d",
          "tone": "grey",
        },
        "initials": null,
        "pattern": "grid",
        "pictogram": "guardian",
        "role": "guardian",
        "seasonOff": false,
        "tint": {
          "ground": {
            "hex": "#EBFFD5",
            "token": "--volt-100",
          },
          "ink": {
            "hex": "#1B3F0B",
            "token": "--volt-900",
          },
          "key": "mint",
          "pattern": {
            "hex": "#D5FFA7",
            "token": "--volt-300",
          },
          "slash": {
            "hex": "#3A7411",
            "token": "--volt-700",
          },
        },
      }
    `);
    expect(JSON.stringify([athlete, guardian])).not.toMatch(/photo|fil_|"url"|https?:/i);
  });
});

import { STAFF_PHOTO_NOTICE_VERSION } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  ACK_READ_BATCH,
  familyNoticePending,
  initialsOnlyOwners,
  type StaffPhotoNoticeReaders,
} from "../actions/staff-photo-notice-gate";

/*
 * The server gate of the staff photo notice line (ACA-683, freeze promotion #8), pure: before the
 * staff member acknowledges, families, athletes and the public website get initials (the photo is
 * left out); after it they get the photo; with the academy setting off they get the photo; staff
 * views are unchanged; an unknown state is initials.
 */

const COACH = "usr_COACHAAAAAAA";
const DESK = "usr_DESKAAAAAAAA";
const GUARDIAN = "usr_GUARDIANAAAA";
const ATHLETE = "usr_ATHLETEAAAAA";

const family = { userId: GUARDIAN, grants: [{ role: "guardian" }] };
const athlete = { userId: ATHLETE, grants: [{ role: "athlete" }] };
const coachViewer = { userId: DESK, grants: [{ role: "front_desk" }] };
const publicSite = { userId: null };

function readers(o: {
  require?: unknown;
  acked?: readonly string[];
  staff?: boolean;
  failRequire?: boolean;
  failAcks?: boolean;
  failStaff?: boolean;
  /** The ACA-2956 flag: absent leaves the reader out; a boolean answers; "throw" fails. */
  byDates?: boolean | "throw";
}): StaffPhotoNoticeReaders & {
  acknowledgements: ReturnType<typeof vi.fn>;
} {
  const acknowledgements = vi.fn(async (userIds: string[]) => {
    if (o.failAcks) throw new Error("settings unavailable");
    return userIds.map((userId) => ({
      userId,
      value: (o.acked ?? []).includes(userId) ? STAFF_PHOTO_NOTICE_VERSION : null,
    }));
  });
  return {
    requireAcknowledgement: async () => {
      if (o.failRequire) throw new Error("settings unavailable");
      return "require" in o ? o.require : true;
    },
    acknowledgements,
    viewerIsStaff: async () => {
      if (o.failStaff) throw new Error("iam unavailable");
      return o.staff ?? false;
    },
    ...(o.byDates === undefined
      ? {}
      : {
          viewerStaffByGrantDates: async () => {
            if (o.byDates === "throw") throw new Error("config unavailable");
            return o.byDates === true;
          },
        }),
  };
}

describe("staff photo notice gate (ACA-683)", () => {
  it("before the acknowledgement a family and an athlete get initials", async () => {
    for (const viewer of [family, athlete, publicSite]) {
      const hidden = await initialsOnlyOwners([COACH], viewer, readers({}));
      expect([...hidden]).toEqual([COACH]);
    }
  });

  it("after the acknowledgement they get the photo", async () => {
    for (const viewer of [family, athlete, publicSite]) {
      const hidden = await initialsOnlyOwners([COACH], viewer, readers({ acked: [COACH] }));
      expect(hidden.size).toBe(0);
    }
  });

  it("only the current notice version counts as acknowledged", async () => {
    const r = readers({});
    r.acknowledgements.mockResolvedValue([{ userId: COACH, value: "2020-01-01" }]);
    expect([...(await initialsOnlyOwners([COACH], family, r))]).toEqual([COACH]);
  });

  it("with the setting off they get the photo", async () => {
    const r = readers({ require: false });
    for (const viewer of [family, athlete, publicSite])
      expect((await initialsOnlyOwners([COACH], viewer, r)).size).toBe(0);
    // Nothing else is read once the academy has turned the notice off.
    expect(r.acknowledgements).not.toHaveBeenCalled();
  });

  it("anything but an explicit false keeps the setting on", async () => {
    for (const require of [undefined, null, "false", 0, true])
      expect([...(await initialsOnlyOwners([COACH], family, readers({ require })))]).toEqual([
        COACH,
      ]);
  });

  it("staff views are unchanged: a staff viewer gets the photo before the acknowledgement", async () => {
    // A built-in staff role in the session: no iam call needed.
    expect((await initialsOnlyOwners([COACH], coachViewer, readers({}))).size).toBe(0);
    // A custom staff role reaches the session as permissions: iam answers.
    const custom = { userId: DESK, grants: [] };
    expect((await initialsOnlyOwners([COACH], custom, readers({ staff: true }))).size).toBe(0);
    expect([...(await initialsOnlyOwners([COACH], custom, readers({ staff: false })))]).toEqual([
      COACH,
    ]);
  });

  describe("grant dates (ACA-2956, flag staffPhoto.viewerStaffByGrantDates)", () => {
    // The session still carries a built-in staff role, but iam says the grant is not in date.
    const lapsed = { userId: DESK, grants: [{ role: "front_desk" }] };

    it("flag off or unreadable: the session's built-in role still counts (earlier rule)", async () => {
      for (const byDates of [undefined, false, "throw" as const])
        expect(
          (await initialsOnlyOwners([COACH], lapsed, readers({ staff: false, byDates }))).size,
        ).toBe(0);
    });

    it("flag on: a built-in role iam does not confirm (expired or future grant) sees initials", async () => {
      const r = readers({ staff: false, byDates: true });
      expect([...(await initialsOnlyOwners([COACH], lapsed, r))]).toEqual([COACH]);
    });

    it("flag on: iam confirming the grant in date keeps the photo", async () => {
      const r = readers({ staff: true, byDates: true });
      expect((await initialsOnlyOwners([COACH], lapsed, r)).size).toBe(0);
    });

    it("flag on: an iam failure is initials, never the photo", async () => {
      const r = readers({ failStaff: true, byDates: true });
      expect([...(await initialsOnlyOwners([COACH], lapsed, r))]).toEqual([COACH]);
    });

    it("flag on: a viewer with no iam reader (a family or the public site) is unchanged", async () => {
      const r = readers({ byDates: true });
      delete r.viewerIsStaff;
      expect([...(await initialsOnlyOwners([COACH], lapsed, r))]).toEqual([COACH]);
      expect([...(await initialsOnlyOwners([COACH], family, readers({ byDates: true })))]).toEqual([
        COACH,
      ]);
    });

    it("the flag is only read when the session role would have been trusted", async () => {
      const byDates = vi.fn(async () => true);
      const r = { ...readers({ staff: true }), viewerStaffByGrantDates: byDates };
      await initialsOnlyOwners([COACH], family, r);
      expect(byDates).not.toHaveBeenCalled();
      await initialsOnlyOwners([COACH], lapsed, r);
      expect(byDates).toHaveBeenCalledTimes(1);
    });
  });

  it("a staff member always sees their own photo", async () => {
    const self = { userId: COACH, grants: [{ role: "coach" }] };
    expect((await initialsOnlyOwners([COACH], self, readers({}))).size).toBe(0);
    const selfAsGuardianToo = { userId: COACH, grants: [{ role: "guardian" }] };
    expect((await initialsOnlyOwners([COACH], selfAsGuardianToo, readers({}))).size).toBe(0);
  });

  it("decides per staff member", async () => {
    const hidden = await initialsOnlyOwners([COACH, DESK], family, readers({ acked: [DESK] }));
    expect([...hidden]).toEqual([COACH]);
  });

  describe("fail safe: an unknown state means initials", () => {
    it("an unreadable academy setting counts as asked for", async () => {
      expect([
        ...(await initialsOnlyOwners([COACH], family, readers({ failRequire: true, acked: [] }))),
      ]).toEqual([COACH]);
      // ...and the acknowledgement still opens the photo.
      expect(
        (await initialsOnlyOwners([COACH], family, readers({ failRequire: true, acked: [COACH] })))
          .size,
      ).toBe(0);
    });

    it("an unreadable acknowledgement counts as not acknowledged", async () => {
      expect([
        ...(await initialsOnlyOwners([COACH], family, readers({ failAcks: true, acked: [COACH] }))),
      ]).toEqual([COACH]);
    });

    it("an answer for someone not asked about is ignored", async () => {
      const r = readers({});
      r.acknowledgements.mockResolvedValue([{ userId: DESK, value: STAFF_PHOTO_NOTICE_VERSION }]);
      expect([...(await initialsOnlyOwners([COACH], family, r))]).toEqual([COACH]);
    });

    it("a viewer whose staff role can't be confirmed counts as a family", async () => {
      const custom = { userId: DESK, grants: [] };
      expect([
        ...(await initialsOnlyOwners([COACH], custom, readers({ failStaff: true }))),
      ]).toEqual([COACH]);
      // The public website is never staff, whatever iam would say.
      expect([
        ...(await initialsOnlyOwners([COACH], publicSite, readers({ staff: true }))),
      ]).toEqual([COACH]);
    });
  });

  it("reads acknowledgements in batches of the settings limit, each owner once", async () => {
    const owners = Array.from({ length: ACK_READ_BATCH * 2 + 3 }, (_, i) => `usr_OWNER${i}`);
    const r = readers({ acked: owners.slice(0, 10) });
    const hidden = await initialsOnlyOwners([...owners, ...owners], family, r);
    expect(r.acknowledgements).toHaveBeenCalledTimes(3);
    for (const [batch] of r.acknowledgements.mock.calls)
      expect((batch as string[]).length).toBeLessThanOrEqual(ACK_READ_BATCH);
    expect(hidden.size).toBe(owners.length - 10);
  });

  it("asks nothing for an empty list or only the viewer's own photo", async () => {
    const r = readers({});
    expect((await initialsOnlyOwners([], family, r)).size).toBe(0);
    expect((await initialsOnlyOwners([GUARDIAN], family, r)).size).toBe(0);
    expect(r.acknowledgements).not.toHaveBeenCalled();
  });
});

/* ACA-683 promotion #8b: Showcase's picker, renders and posts reach families with no viewer. */
describe("staff photos waiting for the notice, for a use that reaches families", () => {
  const COACH_PHOTO = { fileId: "fil_COACHPHOTOAA", userId: COACH };
  const DESK_PHOTO = { fileId: "fil_DESKPHOTOAAA", userId: DESK };

  it("before the acknowledgement the photo waits; after it, it doesn't", async () => {
    expect(
      await familyNoticePending([COACH_PHOTO, DESK_PHOTO], readers({ acked: [DESK] })),
    ).toEqual([COACH_PHOTO.fileId]);
    expect(
      await familyNoticePending([COACH_PHOTO, DESK_PHOTO], readers({ acked: [COACH, DESK] })),
    ).toEqual([]);
  });

  it("with the academy setting off nothing waits, and no acknowledgement is read", async () => {
    const r = readers({ require: false });
    expect(await familyNoticePending([COACH_PHOTO], r)).toEqual([]);
    expect(r.acknowledgements).not.toHaveBeenCalled();
  });

  it("nobody is self or staff here: iam's staff answer changes nothing", async () => {
    expect(await familyNoticePending([COACH_PHOTO], readers({ staff: true }))).toEqual([
      COACH_PHOTO.fileId,
    ]);
  });

  it("unknown is waiting: an unreadable setting, acknowledgement or owner", async () => {
    expect(
      await familyNoticePending([COACH_PHOTO], readers({ failRequire: true, acked: [COACH] })),
    ).toEqual([]);
    expect(await familyNoticePending([COACH_PHOTO], readers({ failRequire: true }))).toEqual([
      COACH_PHOTO.fileId,
    ]);
    expect(
      await familyNoticePending([COACH_PHOTO], readers({ failAcks: true, acked: [COACH] })),
    ).toEqual([COACH_PHOTO.fileId]);
    expect(
      await familyNoticePending([{ fileId: "fil_NOOWNERAAAAA", userId: "" }], readers({})),
    ).toEqual(["fil_NOOWNERAAAAA"]);
  });

  it("asks nothing for no photos", async () => {
    const r = readers({});
    expect(await familyNoticePending([], r)).toEqual([]);
    expect(r.acknowledgements).not.toHaveBeenCalled();
  });
});

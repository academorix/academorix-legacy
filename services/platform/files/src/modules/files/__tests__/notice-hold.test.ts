import { describe, expect, it } from "vitest";

import {
  chainOf,
  copyRefusedForNotice,
  copySourceOf,
  familyVisibleTarget,
  holdWanted,
  noticeHoldChange,
  sourceAlong,
  sourceHoldReason,
  sourcesToRecord,
  staffPhotoCopies,
  type ChainLink,
  type SourcePhotoState,
} from "../actions/notice-hold";

/*
 * Staff photo notice holds (ACA-683 promotion #8c, ACA-2965), the pure rules: the library refuses
 * a waiting staff photo for every family-visible destination, and copies already made are held
 * until the acknowledgement, then restored by themselves; the flag off changes nothing and
 * releases every hold; no answer changes nothing.
 */

type Link = ChainLink & { hidden: boolean };
const link = (id: string, purpose: string, source: string | null, extra: Partial<Link> = {}) =>
  ({
    id,
    purpose,
    ownerId: `own_${id}`,
    mediaSourceId: source,
    held: false,
    hidden: false,
    ...extra,
  }) satisfies Link;

const STAFF = link("fil_staff", "staff_official_photo", null);
const POST = link("fil_post", "community_media", null);
const COPY = link("fil_copy", "community_media", STAFF.id);
const COPY2 = link("fil_copy2", "community_media", COPY.id);
const ACTIVITY = link("fil_act", "activity_attachment", STAFF.id);
const files = (...ls: Link[]) => new Map(ls.map((l) => [l.id, l]));

describe("family-visible destinations", () => {
  it("a community post is family-visible; an Activity comment is staff only", () => {
    expect(familyVisibleTarget("community_media")).toBe(true);
    expect(familyVisibleTarget("activity_attachment")).toBe(false);
  });

  it("a destination nobody classified yet counts as family-visible (fail safe)", () => {
    expect(familyVisibleTarget("newsletter_image")).toBe(true);
    expect(familyVisibleTarget("site_image")).toBe(true);
  });
});

describe("copy chains", () => {
  it("walks a copy of a copy back to the staff photo it carries", () => {
    expect(chainOf(COPY2.id, files(STAFF, COPY, COPY2), 5)?.map((l) => l.id)).toEqual([
      COPY2.id,
      COPY.id,
      STAFF.id,
    ]);
  });

  it("a missing link, a loop or a chain past the depth is unknown", () => {
    expect(chainOf(COPY2.id, files(COPY2, STAFF), 5)).toBeNull();
    const a = link("fil_a", "community_media", "fil_b");
    const b = link("fil_b", "community_media", "fil_a");
    expect(chainOf(a.id, files(a, b), 5)).toBeNull();
    expect(chainOf(COPY2.id, files(STAFF, COPY, COPY2), 1)).toBeNull();
  });
});

describe("copyLibraryMedia refuses a waiting staff photo for families (ACA-2965)", () => {
  const ask = (over: Partial<Parameters<typeof copyRefusedForNotice>[0]>) =>
    copyRefusedForNotice({
      flagOn: true,
      target: "community_media",
      chain: [STAFF],
      rootPending: true,
      ...over,
    });

  it("refused into a community post before the acknowledgement; allowed after it", () => {
    expect(ask({})).toBe(true);
    expect(ask({ rootPending: false })).toBe(false);
  });

  it("a copy of the photo (already in a post) is refused the same way", () => {
    expect(ask({ chain: [COPY, STAFF] })).toBe(true);
    expect(ask({ chain: [COPY, STAFF], rootPending: false })).toBe(false);
  });

  it("a staff-only destination is never refused (Activity comments)", () => {
    expect(ask({ target: "activity_attachment" })).toBe(false);
  });

  it("with the flag off nothing is refused; an unreadable flag counts as on", () => {
    expect(ask({ flagOn: false })).toBe(false);
    expect(ask({ flagOn: null })).toBe(true);
  });

  it("fail safe: unknown provenance, an unknown notice state or a held link refuses", () => {
    expect(ask({ chain: null })).toBe(true);
    expect(ask({ rootPending: null })).toBe(true);
    expect(ask({ chain: [{ ...POST, held: true }], rootPending: false })).toBe(true);
  });

  it("a photo that isn't a staff photo is not this rule's business", () => {
    expect(ask({ chain: [POST], rootPending: null })).toBe(false);
  });
});

describe("copies already made are held, then restored by themselves (ACA-2965)", () => {
  const step = (held: boolean, flagOn: boolean | null, pending: boolean | null) =>
    noticeHoldChange(held, holdWanted(flagOn, pending));

  it("held while the notice waits; restored on the first sweep after the acknowledgement", () => {
    expect(step(false, true, true)).toBe("hold");
    expect(step(true, true, true)).toBeNull();
    expect(step(true, true, false)).toBe("restore");
    expect(step(false, true, false)).toBeNull();
  });

  it("the flag off never holds and releases every hold", () => {
    expect(step(false, false, true)).toBeNull();
    expect(step(true, false, true)).toBe("restore");
  });

  it("no answer changes nothing, either way", () => {
    for (const held of [true, false]) {
      expect(step(held, null, true)).toBeNull();
      expect(step(held, true, null)).toBeNull();
    }
  });

  it("the sweep decides only family-visible, live copies rooted at a staff photo", () => {
    const showcaseOut = link("fil_out", "showcase_output", null);
    const showcaseCopy = link("fil_sc", "community_media", showcaseOut.id);
    const gone = link("fil_gone", "community_media", STAFF.id, { hidden: true });
    const orphan = link("fil_orphan", "community_media", "fil_missing");
    const picked = staffPhotoCopies(
      files(STAFF, POST, COPY, COPY2, ACTIVITY, showcaseOut, showcaseCopy, gone, orphan),
      5,
    );
    expect(picked.map((p) => [p.copy.id, p.sourceId]).sort()).toEqual(
      [
        [COPY.id, STAFF.id],
        [COPY2.id, STAFF.id],
      ].sort(),
    );
  });
});

/*
 * ACA-683 #8d d2: hold by SOURCE photo state, tracked per source photo id through the copy chain
 * (not per staff member). A copy is held while its source staff photo is not cleared for
 * families (notice pending, replaced, staff member left, withdrawn / gone) and restored only when
 * that reason clears.
 */
describe("hold by source photo state (#8d d2)", () => {
  const state = (over: Partial<SourcePhotoState> = {}): SourcePhotoState => ({
    gone: false,
    shown: true,
    noticePending: false,
    ...over,
  });
  /** One sweep step for a copy: its hold change given its source photo's state. */
  const step = (held: boolean, flagOn: boolean | null, s: SourcePhotoState | undefined) => {
    const reason = sourceHoldReason(s);
    const notCleared = flagOn === false ? false : reason === undefined ? null : reason !== false;
    return noticeHoldChange(held, holdWanted(flagOn, notCleared));
  };

  it("names why: notice pending, no longer current (replaced, left), gone (withdrawn)", () => {
    expect(sourceHoldReason(state())).toBe(false);
    expect(sourceHoldReason(state({ noticePending: true }))).toBe("notice_pending");
    expect(sourceHoldReason(state({ shown: false }))).toBe("not_current");
    expect(sourceHoldReason(state({ gone: true, shown: false }))).toBe("source_gone");
    // Gone wins over everything: a deleted photo never comes back.
    expect(sourceHoldReason(state({ gone: true }))).toBe("source_gone");
    expect(sourceHoldReason(undefined)).toBeUndefined();
  });

  it("a replaced photo's copies are held; a new approved photo does not restore them", () => {
    // Replaced: tenancy no longer shows the old file (another file is approved now).
    expect(step(false, true, state({ shown: false }))).toBe("hold");
    expect(step(true, true, state({ shown: false }))).toBeNull();
    // Its file is then deleted (doomed): gone, held for good.
    expect(step(true, true, state({ gone: true, shown: false }))).toBeNull();
  });

  it("a leaver's copies are held, and restored when they rejoin within the window", () => {
    expect(step(false, true, state({ shown: false }))).toBe("hold");
    expect(step(true, true, state())).toBe("restore");
  });

  it("withdrawn (file gone) is held and never restored", () => {
    expect(step(false, true, state({ gone: true, shown: false }))).toBe("hold");
    for (let i = 0; i < 3; i++)
      expect(step(true, true, state({ gone: true, shown: false }))).toBeNull();
  });

  it("an acknowledgement withdrawn holds again; given again restores", () => {
    expect(step(false, true, state({ noticePending: true }))).toBe("hold");
    expect(step(true, true, state())).toBe("restore");
    expect(step(false, true, state({ noticePending: true }))).toBe("hold");
  });

  it("no answer about the source changes nothing; flag off releases (kill switch)", () => {
    expect(step(true, true, undefined)).toBeNull();
    expect(step(false, true, undefined)).toBeNull();
    expect(step(true, false, state({ gone: true }))).toBe("restore");
    expect(step(false, false, state({ shown: false }))).toBeNull();
    expect(step(true, null, state())).toBeNull();
  });

  it("tracks the source per photo id through the chain, even after a link is deleted", () => {
    // COPY recorded its source; the staff photo row is gone and COPY2's chain breaks at COPY's
    // missing parent. Each still resolves to the source photo id.
    const copy = { ...COPY, staffPhotoSourceId: STAFF.id };
    const copy2 = { ...COPY2 };
    const picked = staffPhotoCopies(files(copy, copy2), 5);
    expect(picked.map((p) => [p.copy.id, p.sourceId, p.record]).sort()).toEqual(
      [
        [COPY.id, STAFF.id, false],
        [COPY2.id, STAFF.id, true],
      ].sort(),
    );
  });

  it("two copies of two different photos of the same staff member are decided apart", () => {
    const old = link("fil_old", "staff_official_photo", null, { ownerId: "stf_1" });
    const cur = link("fil_cur", "staff_official_photo", null, { ownerId: "stf_1" });
    const a = link("fil_a", "community_media", old.id);
    const b = link("fil_b", "community_media", cur.id);
    const picked = new Map(
      staffPhotoCopies(files(old, cur, a, b), 5).map((p) => [p.copy.id, p.sourceId]),
    );
    expect(picked.get(a.id)).toBe(old.id);
    expect(picked.get(b.id)).toBe(cur.id);
  });

  it("a broken chain with no recorded source falls back to the bytes (hash store)", () => {
    const orphan = link("fil_orphan", "community_media", "fil_missing");
    expect(staffPhotoCopies(files(orphan), 5)).toEqual([]);
    const picked = staffPhotoCopies(files(orphan), 5, new Map([[orphan.id, "fil_staff_gone"]]));
    expect(picked.map((p) => [p.copy.id, p.sourceId, p.record])).toEqual([
      [orphan.id, "fil_staff_gone", true],
    ]);
    // A known chain to a non-staff original never asks the bytes.
    expect(
      staffPhotoCopies(
        files(POST, link("fil_c", "community_media", POST.id)),
        5,
        new Map([["fil_c", "fil_x"]]),
      ),
    ).toEqual([]);
  });

  it("sourceAlong: recorded wins, the staff original, else known-none or unknown", () => {
    const fs = files(STAFF, COPY, COPY2);
    expect(sourceAlong(COPY2, fs, 5)).toEqual({ sourceId: STAFF.id, known: true });
    expect(sourceAlong(link("fil_p", "community_media", POST.id), files(POST), 5)).toEqual({
      known: true,
    });
    expect(sourceAlong(COPY2, files(COPY2), 5)).toEqual({ known: false });
    const rec = { ...COPY2, staffPhotoSourceId: "fil_rec" };
    expect(sourceAlong(rec, files(rec), 5)).toEqual({ sourceId: "fil_rec", known: true });
  });

  it("a new copy records the staff photo it carries", () => {
    expect(copySourceOf([STAFF])).toBe(STAFF.id);
    expect(copySourceOf([COPY, STAFF])).toBe(STAFF.id);
    expect(copySourceOf([{ ...COPY, staffPhotoSourceId: "fil_rec" }])).toBe("fil_rec");
    expect(copySourceOf([POST])).toBeNull();
    expect(copySourceOf(null)).toBeNull();
  });

  it("the library refuses a copy whose recorded source is not cleared, chain or not", () => {
    const recorded = { ...POST, mediaSourceId: "fil_x", staffPhotoSourceId: STAFF.id };
    const ask = (rootPending: boolean | null) =>
      copyRefusedForNotice({
        flagOn: true,
        target: "community_media",
        chain: [recorded, { ...POST, id: "fil_x" }],
        rootPending,
      });
    expect(ask(true)).toBe(true);
    expect(ask(null)).toBe(true);
    expect(ask(false)).toBe(false);
  });
});

describe("flag off = no source photo id written (#8d d4, option (b))", () => {
  it("the sweep records a copy's source photo id only with the flag on", () => {
    const found = [
      { copy: COPY, sourceId: STAFF.id, record: true },
      { copy: COPY2, sourceId: STAFF.id, record: false },
    ];
    expect(sourcesToRecord(true, found)).toEqual([found[0]]);
    // Off or unreadable: no `staff_photo_source_id` value is written (the sweep still releases).
    expect(sourcesToRecord(false, found)).toEqual([]);
    expect(sourcesToRecord(null, found)).toEqual([]);
  });

  it("with the flag off the library refuses nothing and every hold is released (d2 / #8c)", () => {
    expect(
      copyRefusedForNotice({
        flagOn: false,
        target: "community_media",
        chain: [{ ...COPY, held: true, staffPhotoSourceId: STAFF.id }, STAFF],
        rootPending: true,
      }),
    ).toBe(false);
    for (const notCleared of [true, false, null]) expect(holdWanted(false, notCleared)).toBe(false);
    expect(noticeHoldChange(true, holdWanted(false, true))).toBe("restore");
  });
});

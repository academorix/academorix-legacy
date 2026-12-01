import { describe, expect, it } from "vitest";

import {
  chainOf,
  copyRefusedForNotice,
  familyVisibleTarget,
  holdWanted,
  noticeHoldChange,
  staffPhotoCopies,
  type ChainLink,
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
    expect(picked.map((p) => [p.copy.id, p.root.id]).sort()).toEqual(
      [
        [COPY.id, STAFF.id],
        [COPY2.id, STAFF.id],
      ].sort(),
    );
  });
});

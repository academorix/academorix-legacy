import type { ShowcaseAthleteFacts } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  audienceFits,
  inChunks,
  jobTakenDown,
  noticeBlocks,
  noticeHideChange,
  noticeHideWanted,
  outputShowable,
  reviewHoldChange,
  SHOWCASE_ASK_MAX,
  takedownReason,
  takenDownExpired,
  withoutNoticePending,
  type OutputFacts,
} from "../functions/rules";

/*
 * Showcase's service rules: an output is shown only while every picture is listed and everyone in
 * it still consents; the sweep's reasons, never from an answer cut at another service's cap; the
 * review hold; the audience never wider than a picture's own.
 */

const yes: ShowcaseAthleteFacts = {
  status: "active",
  photoConsent: true,
  ccPhoto: true,
  ccVideo: null,
  ccMarketing: null,
};
const roster = (facts: Record<string, ShowcaseAthleteFacts>) => ({
  ok: true,
  facts: new Map(Object.entries(facts)),
});
const out: OutputFacts = {
  state: "ready",
  format: "collage",
  destination: null,
  fileId: "fil_out",
  communityPostId: null,
};
const carried = [
  { kind: "file", refId: "fil_a" },
  { kind: "athlete", refId: "ath_1" },
];
const listed = new Set(["fil_a"]);

describe("outputShowable", () => {
  it("shows an output whose pictures are listed and whose athletes consent", () => {
    expect(outputShowable(out, carried, listed, roster({ ath_1: yes }))).toBe(true);
  });

  it("hides it when a picture is no longer listed, or the library didn't answer", () => {
    expect(outputShowable(out, carried, new Set(), roster({ ath_1: yes }))).toBe(false);
    expect(outputShowable(out, carried, null, roster({ ath_1: yes }))).toBe(false);
  });

  it("hides it when an athlete's photo consent is gone or unknown", () => {
    expect(
      outputShowable(out, carried, listed, roster({ ath_1: { ...yes, ccPhoto: false } })),
    ).toBe(false);
    expect(outputShowable(out, carried, listed, roster({}))).toBe(false);
  });

  it("asks a video output for an explicit Video yes", () => {
    const video = { ...out, format: "vertical_video" };
    expect(outputShowable(video, carried, listed, roster({ ath_1: yes }))).toBe(false);
    expect(
      outputShowable(video, carried, listed, roster({ ath_1: { ...yes, ccVideo: true } })),
    ).toBe(true);
  });

  it("never shows a taken-down output", () => {
    expect(
      outputShowable({ ...out, state: "taken_down" }, carried, listed, roster({ ath_1: yes })),
    ).toBe(false);
  });
});

describe("takedownReason", () => {
  it("names the picture first, then the athlete, then the post", () => {
    expect(takedownReason(out, carried, new Set(), roster({ ath_1: yes }), null)).toBe(
      "source_taken_down",
    );
    expect(
      takedownReason(
        out,
        carried,
        listed,
        roster({ ath_1: { ...yes, photoConsent: false } }),
        null,
      ),
    ).toBe("consent_withdrawn");
    expect(
      takedownReason(out, carried, listed, roster({ ath_1: { ...yes, status: "archived" } }), null),
    ).toBe("athlete_archived");
    expect(takedownReason(out, carried, listed, roster({}), null)).toBe("athlete_archived");
    const published = { ...out, state: "published", communityPostId: "cpo_1" };
    expect(takedownReason(published, carried, listed, roster({ ath_1: yes }), new Set())).toBe(
      "post_removed",
    );
    expect(
      takedownReason(published, carried, listed, roster({ ath_1: yes }), new Set(["cpo_1"])),
    ).toBe(null);
  });

  it("acts on no athlete when the roster couldn't be read (a take-down is final)", () => {
    expect(takedownReason(out, carried, listed, { ok: false, facts: new Map() }, null)).toBe(null);
  });

  it("leaves a published output alone when the post check didn't answer", () => {
    const published = { ...out, state: "published", communityPostId: "cpo_1" };
    expect(takedownReason(published, carried, listed, roster({ ath_1: yes }), null)).toBe(null);
  });
});

describe("audienceFits", () => {
  const audiences = new Map<string, string | null>([
    ["fil_a", "acad.branch1.u12"],
    ["fil_b", null],
  ]);

  it("accepts the picture's own audience or one below it", () => {
    expect(audienceFits("acad.branch1.u12", audiences)).toBe(true);
    expect(audienceFits("acad.branch1.u12.squad", audiences)).toBe(true);
  });

  it("refuses a wider audience", () => {
    expect(audienceFits("acad.branch1", audiences)).toBe(false);
    expect(audienceFits("acad", audiences)).toBe(false);
  });
});

/** A stand-in for files' `libraryMediaShown`: lists every id it is asked for, but reads at most 500. */
const cappedLibrary = (calls: number[]) => async (chunk: string[]) => {
  calls.push(chunk.length);
  return chunk.slice(0, 500).map((fileId) => ({ fileId }));
};

describe("inChunks (more than 500 files)", () => {
  const ids = Array.from({ length: 1234 }, (_, i) => `fil_${i}`);

  it("asks under the cap and reads every id back, so none past 500 counts as unlisted", async () => {
    const calls: number[] = [];
    const items = await inChunks(ids, cappedLibrary(calls));
    expect(calls).toEqual([500, 500, 234]);
    expect(calls.every((n) => n <= SHOWCASE_ASK_MAX)).toBe(true);
    const listedAll = new Set(items.map((i) => i.fileId));
    expect(listedAll.size).toBe(1234);
    const late = [
      { kind: "file", refId: "fil_1200" },
      { kind: "athlete", refId: "ath_1" },
    ];
    expect(takedownReason(out, late, listedAll, roster({ ath_1: yes }), null)).toBe(null);
    expect(
      jobTakenDown(
        { format: "collage", fileIds: ["fil_0", "fil_777", "fil_1233"], athleteIds: ["ath_1"] },
        listedAll,
        roster({ ath_1: yes }),
      ),
    ).toBe(false);
  });

  it("asks each id once", async () => {
    const calls: number[] = [];
    await inChunks([...ids, ...ids], cappedLibrary(calls));
    expect(calls.reduce((a, b) => a + b, 0)).toBe(1234);
  });

  it("fails the whole ask when one chunk fails (the sweep then acts on nothing)", async () => {
    let n = 0;
    await expect(
      inChunks(ids, async (chunk) => {
        n += 1;
        if (n === 2) throw new Error("unavailable");
        return chunk;
      }),
    ).rejects.toThrow("unavailable");
  });

  it("asks nothing for no ids", async () => {
    const calls: number[] = [];
    expect(await inChunks([], cappedLibrary(calls))).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("a roster cut at people's cap", () => {
  const capped = { ...roster({}), capped: true };

  it("takes nothing down for an athlete the capped list leaves out", () => {
    expect(takedownReason(out, carried, listed, capped, null)).toBe(null);
    expect(
      jobTakenDown(
        { format: "collage", fileIds: ["fil_a"], athleteIds: ["ath_1"] },
        listed,
        capped,
      ),
    ).toBe(false);
  });

  it("still acts on an athlete it does list", () => {
    const some = { ...roster({ ath_1: { ...yes, status: "archived" } }), capped: true };
    expect(takedownReason(out, carried, listed, some, null)).toBe("athlete_archived");
  });

  it("still takes a job down for a picture no longer listed", () => {
    expect(
      jobTakenDown({ format: "collage", fileIds: ["fil_x"], athleteIds: [] }, listed, capped),
    ).toBe(true);
  });

  it("an uncapped roster missing the athlete still means archived or erased", () => {
    expect(takedownReason(out, carried, listed, roster({}), null)).toBe("athlete_archived");
    expect(
      jobTakenDown(
        { format: "collage", fileIds: ["fil_a"], athleteIds: ["ath_1"] },
        listed,
        roster({}),
      ),
    ).toBe(true);
  });
});

describe("review hold (requirement 6.6)", () => {
  it("holds when a review opens and releases when it closes", () => {
    expect(reviewHoldChange(false, true)).toBe("hold");
    expect(reviewHoldChange(true, false)).toBe("release");
    expect(reviewHoldChange(true, true)).toBe(null);
    expect(reviewHoldChange(false, false)).toBe(null);
  });

  const day = 86_400_000;
  const takenDownAt = new Date("2026-10-01T00:00:00Z");

  it("never deletes a held output's row", () => {
    const now = new Date(takenDownAt.getTime() + 400 * day);
    expect(
      takenDownExpired({ takenDownAt, reviewHeldAt: takenDownAt, reviewClosedAt: null }, now),
    ).toBe(false);
  });

  it("runs the 30 days from the close once released", () => {
    const reviewClosedAt = new Date(takenDownAt.getTime() + 60 * day);
    const o = { takenDownAt, reviewHeldAt: null, reviewClosedAt };
    expect(takenDownExpired(o, new Date(reviewClosedAt.getTime() + 29 * day))).toBe(false);
    expect(takenDownExpired(o, new Date(reviewClosedAt.getTime() + 30 * day))).toBe(true);
  });

  it("runs the 30 days from the take-down when never held", () => {
    const o = { takenDownAt, reviewHeldAt: null, reviewClosedAt: null };
    expect(takenDownExpired(o, new Date(takenDownAt.getTime() + 29 * day))).toBe(false);
    expect(takenDownExpired(o, new Date(takenDownAt.getTime() + 30 * day))).toBe(true);
  });
});

/*
 * ACA-683 promotion #8b: a staff photo whose staff member has not acknowledged the photo notice
 * line is never added, rendered or posted (files names it in `noticePending`; Showcase's moments
 * read the family listing). The take-down sweep reads the staff listing and never acts on the wait.
 */
describe("the staff photo notice line in Showcase", () => {
  const STAFF = "fil_staff";
  const item = (fileId: string) => ({ fileId, purpose: "staff_official_photo", ownerId: "stf_1" });
  const answer = (pending: string[]) => ({
    listed: new Map([
      ["fil_a", item("fil_a")],
      [STAFF, item(STAFF)],
    ]),
    noticePending: new Set(pending),
  });
  const staffCarried = [{ kind: "file", refId: STAFF }];

  it("before the acknowledgement: not listed for a family moment, and the moment refuses", () => {
    const family = withoutNoticePending(answer([STAFF]));
    expect([...(family.listed?.keys() ?? [])]).toEqual(["fil_a"]);
    // Render (queueing, the worker's start): the piece's pictures.
    expect(noticeBlocks(["fil_a", STAFF], family.noticePending)).toBe(true);
    // Post: an output rendered before the acknowledgement is refused too.
    const familyListed = new Set(family.listed?.keys());
    expect(outputShowable(out, staffCarried, familyListed, roster({}), "community")).toBe(false);
    expect(noticeBlocks([STAFF], family.noticePending)).toBe(true);
  });

  it("after the acknowledgement (or with the setting off: files names none) it is listed again", () => {
    const family = withoutNoticePending(answer([]));
    expect([...(family.listed?.keys() ?? [])]).toEqual(["fil_a", STAFF]);
    expect(noticeBlocks(["fil_a", STAFF], family.noticePending)).toBe(false);
    const familyListed = new Set(family.listed?.keys());
    expect(outputShowable(out, staffCarried, familyListed, roster({}), "community")).toBe(true);
  });

  it("an unreadable library stays unreadable, so every check refuses", () => {
    const family = withoutNoticePending({ listed: null, noticePending: new Set<string>() });
    expect(family.listed).toBeNull();
    expect(outputShowable(out, staffCarried, null, roster({}))).toBe(false);
  });

  it("only the waiting picture blocks; another piece's waiting photo does not", () => {
    expect(noticeBlocks(["fil_a"], new Set([STAFF]))).toBe(false);
    expect(noticeBlocks([], new Set([STAFF]))).toBe(false);
  });

  it("the take-down sweep reads the staff listing: a wait is never a take-down", () => {
    const staffListed = new Set(answer([STAFF]).listed.keys());
    expect(takedownReason(out, staffCarried, staffListed, roster({}), null)).toBeNull();
  });
});

describe("published outputs and the staff photo notice (ACA-683 #8c, ACA-2964)", () => {
  const STAFF = "fil_staff";
  const OTHER = "fil_other";
  const published = { state: "published" };
  /** One sweep's decision for an output: hidden now? → the change. */
  const step = (hidden: boolean, pending: ReadonlySet<string> | null, flagOn: boolean | null) =>
    noticeHideChange(hidden, noticeHideWanted(published, [STAFF, OTHER], pending, flagOn));

  it("hidden while the staff photo it carries waits for the acknowledgement", () => {
    expect(noticeHideWanted(published, [STAFF, OTHER], new Set([STAFF]), true)).toBe(true);
    expect(step(false, new Set([STAFF]), true)).toBe("hide");
    // Still waiting: nothing more to do (no second audit).
    expect(step(true, new Set([STAFF]), true)).toBeNull();
  });

  it("restored by itself once the staff member acknowledges (no manual step)", () => {
    expect(noticeHideWanted(published, [STAFF, OTHER], new Set(), true)).toBe(false);
    expect(step(true, new Set(), true)).toBe("restore");
    expect(step(false, new Set(), true)).toBeNull();
  });

  it("the flag off never hides, and restores what an earlier run hid", () => {
    expect(noticeHideWanted(published, [STAFF], new Set([STAFF]), false)).toBe(false);
    expect(step(false, new Set([STAFF]), false)).toBeNull();
    expect(step(true, new Set([STAFF]), false)).toBe("restore");
  });

  it("no answer changes nothing: an unreadable flag or library neither hides nor restores", () => {
    for (const hidden of [true, false]) {
      expect(step(hidden, new Set([STAFF]), null)).toBeNull();
      expect(step(hidden, null, true)).toBeNull();
    }
  });

  it("only what the output carries counts; another output's waiting photo does not", () => {
    expect(noticeHideWanted(published, [OTHER], new Set([STAFF]), true)).toBe(false);
    expect(noticeHideWanted(published, [], new Set([STAFF]), true)).toBe(false);
  });

  it("an output families can't see is left alone (unpublished, or taken down for good)", () => {
    for (const state of ["ready", "taken_down"])
      expect(noticeHideWanted({ state }, [STAFF], new Set([STAFF]), true)).toBeNull();
  });

  it("staff and console views are unchanged: the staff listing still shows the waiting output", () => {
    // The console reads outputs through the staff listing (`listedItems`), which keeps a waiting
    // staff photo listed; hiding works on the community copies only.
    const staffListed = new Set([STAFF, OTHER]);
    const shown: OutputFacts = {
      state: "published",
      format: "collage",
      destination: "community",
      fileId: "fil_out",
      communityPostId: "pst_1",
    };
    expect(outputShowable(shown, [{ kind: "file", refId: STAFF }], staffListed, roster({}))).toBe(
      true,
    );
  });
});

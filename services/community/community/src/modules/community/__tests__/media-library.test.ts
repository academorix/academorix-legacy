import { describe, expect, it } from "vitest";

import { shownCommunityMedia } from "../actions/media-library.action";

/*
 * ACA-893: the media library shows a community photo only while its post is published and every
 * tagged child still has photo consent (a missing fact counts as no).
 */

const post = (over: Partial<Parameters<typeof shownCommunityMedia>[1][number]> = {}) => ({
  id: "pst_1",
  state: "published",
  mediaPurgedAt: null,
  removedAt: null,
  expiresAt: null,
  taggedAthleteIds: ["ath_1"],
  media: [{ kind: "image", fileId: "fil_1" }],
  ...over,
});
const item = { fileId: "fil_1", ownerId: "pst_1" };
const yes = new Map([["ath_1", true]]);

describe("shownCommunityMedia", () => {
  it("shows a published post's photo while every tagged child consents", () => {
    expect(shownCommunityMedia([item], [post()], yes)).toEqual(["fil_1"]);
    expect(shownCommunityMedia([item], [post({ taggedAthleteIds: [] })], new Map())).toEqual([
      "fil_1",
    ]);
  });

  it("hides it once consent is gone or unknown", () => {
    expect(shownCommunityMedia([item], [post()], new Map([["ath_1", false]]))).toEqual([]);
    expect(shownCommunityMedia([item], [post()], new Map())).toEqual([]);
  });

  it("hides a held, removed, purged or expired post's photo", () => {
    const past = new Date(Date.now() - 1000);
    for (const over of [
      { state: "held" },
      { state: "pending" },
      { removedAt: past },
      { mediaPurgedAt: past },
      { expiresAt: past },
    ])
      expect(shownCommunityMedia([item], [post(over)], yes)).toEqual([]);
  });

  it("answers only for a file that is on the post it names", () => {
    expect(shownCommunityMedia([{ fileId: "fil_2", ownerId: "pst_1" }], [post()], yes)).toEqual([]);
    expect(shownCommunityMedia([{ fileId: "fil_1", ownerId: "pst_2" }], [post()], yes)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";

import {
  awaitsNoticeRecheck,
  NOTICE_HELD_CODE,
  overridesHoldReason,
  recheckOutcome,
} from "../modules/feed/services/image-hold-lift";
import { imageScanPending } from "../modules/data_lifecycle/functions/holds.function";

/*
 * ACA-683 #8d d2, the post hold that never lifted: a post whose image check waited on a staff
 * photo notice hold is held at the deadline (as before), but that hold now clears when its reason
 * does: the post is re-checked, and once the photo hold has lifted and the check passes it is
 * published again. Pure rules (no Encore runtime).
 */

interface PostFields {
  state: string;
  holdReason: string | null;
  imageScan: string | null;
  imageScanCode: string | null;
  mediaPurgedAt: Date | null;
}

const post = (over: Partial<PostFields> = {}): PostFields => ({
  state: "held",
  holdReason: "image_scan",
  imageScan: "failed",
  imageScanCode: NOTICE_HELD_CODE,
  mediaPurgedAt: null,
  ...over,
});

describe("which posts wait for a re-check", () => {
  it("a check that failed on a notice hold waits, whatever the post's state", () => {
    expect(awaitsNoticeRecheck(post())).toBe(true);
    expect(awaitsNoticeRecheck(post({ state: "published" }))).toBe(true);
  });

  it("a removed post, purged media or any other failure code never does", () => {
    expect(awaitsNoticeRecheck(post({ state: "removed" }))).toBe(false);
    expect(awaitsNoticeRecheck(post({ mediaPurgedAt: new Date() }))).toBe(false);
    expect(awaitsNoticeRecheck(post({ imageScanCode: "not_ready" }))).toBe(false);
    expect(awaitsNoticeRecheck(post({ imageScanCode: "no_provider" }))).toBe(false);
    expect(awaitsNoticeRecheck(post({ imageScan: "held", imageScanCode: "adult" }))).toBe(false);
  });

  it("its photos stay unsigned until the re-check passes, even once approved", () => {
    const approved = post({ state: "published", holdReason: null });
    expect(imageScanPending(approved)).toBe(true);
    expect(imageScanPending({ ...approved, imageScan: "clear", imageScanCode: "clear" })).toBe(
      false,
    );
    expect(imageScanPending({ ...approved, imageScanCode: "not_ready" })).toBe(false);
  });
});

describe("what a re-check does", () => {
  it("the photo hold lifted and the check passed: the image check's own hold lifts", () => {
    expect(recheckOutcome(post(), { state: "clear", code: "clear" })).toBe("lift");
  });

  it("still held, not ready, or the provider failed: waits (never lifts)", () => {
    expect(recheckOutcome(post(), { state: "pending", code: NOTICE_HELD_CODE })).toBeNull();
    expect(recheckOutcome(post(), { state: "pending", code: "not_ready" })).toBeNull();
    expect(recheckOutcome(post(), { state: "failed", code: "no_provider" })).toBeNull();
  });

  it("a flagged photo is a real verdict: held for a moderator", () => {
    expect(recheckOutcome(post(), { state: "held", code: "adult" })).toBe("flag");
  });

  it("a hold for any other reason is never lifted, only its check recorded", () => {
    for (const holdReason of ["pre_moderation", "minor_author", "reported", "consent_withdrawn"])
      expect(recheckOutcome(post({ holdReason }), { state: "clear", code: "clear" })).toBe("clear");
    expect(
      recheckOutcome(post({ state: "published", holdReason: null }), {
        state: "clear",
        code: "clear",
      }),
    ).toBe("clear");
  });

  it("a notice hold's missing verdict never takes over a pre-moderation hold", () => {
    expect(overridesHoldReason(NOTICE_HELD_CODE)).toBe(false);
    expect(overridesHoldReason("no_provider")).toBe(true);
    expect(overridesHoldReason("adult")).toBe(true);
  });
});

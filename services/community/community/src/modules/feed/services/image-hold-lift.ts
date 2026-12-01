import type { Post } from "../../../database/entities/entities";

/*
 * A post whose image check waited on a staff photo notice hold (ACA-683 #8d d2), the pure part.
 *
 * files holds a family-visible copy of a staff photo (`notice_held_at`) while that photo is not
 * cleared for families, and answers its id in `ownedFileUrls`'s `held`. Before #8d the image check
 * read a held photo as "not ready", so at the deadline (`IMAGE_SCAN_DEADLINE_MS`) the post was put
 * on hold (`image_scan`, `failed`) and stayed held for good: nothing ever checked it again.
 *
 * Now a held photo answers the code `notice_held`. At the deadline the post is still held (fail
 * safe: no unchecked photo ever shows), but that hold carries its reason, and holds clear when
 * their reason clears: the image re-check sweep (`sweepNoticeHeldPosts`) checks it again, and once
 * the photo hold has lifted and the check passes, the post's hold lifts by itself. A flagged photo
 * then holds it for a moderator as any flagged photo does. Until the re-check passes, its photos
 * are signed for nobody (`awaitsNoticeRecheck`), even after a moderator approved the post (they
 * could not see the held photo either).
 *
 * A hold for any other reason (pre-moderation, an under-18 author, a report, child safety,
 * consent, a leaver) is never touched: the code keeps the post's own reason, and only a hold whose
 * reason is the image check itself is lifted. No I/O here, so it runs under a plain unit test.
 */

/** The image check's code while a photo of the post is held for a staff photo notice. */
export const NOTICE_HELD_CODE = "notice_held";

type CheckFields = Pick<Post, "state" | "imageScan" | "imageScanCode" | "mediaPurgedAt">;

/**
 * A post whose missing verdict was a staff photo notice hold: it waits for a re-check (whatever
 * its state; a removed post or purged media never does).
 */
export const awaitsNoticeRecheck = (p: CheckFields): boolean =>
  p.state !== "removed" &&
  !p.mediaPurgedAt &&
  p.imageScan === "failed" &&
  p.imageScanCode === NOTICE_HELD_CODE;

/**
 * Whether a failed check with this code may take over a pre-moderation or under-18 hold's reason
 * (`applyImageCheck`): never for a notice hold, so lifting it can never skip pre-moderation.
 */
export const overridesHoldReason = (code: string): boolean => code !== NOTICE_HELD_CODE;

/**
 * What a re-check verdict does to such a post: `lift` (it passed, and the post is held for the
 * image check only: published again), `clear` (it passed; the post's state is someone else's),
 * `flag` (a real verdict now: held for a moderator as any flagged photo), or null (still waiting:
 * the photo is held, not ready, or the provider failed).
 */
export function recheckOutcome(
  p: Pick<Post, "state" | "holdReason">,
  check: { state: "clear" | "held" | "failed" | "pending"; code: string },
): "lift" | "clear" | "flag" | null {
  if (check.state === "pending" || check.state === "failed") return null;
  if (check.state === "held") return "flag";
  return p.state === "held" && p.holdReason === "image_scan" ? "lift" : "clear";
}

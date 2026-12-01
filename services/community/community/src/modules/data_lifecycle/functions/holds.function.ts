import { COMMUNITY_LIMITS } from "@academorix/domain";

import type { Post } from "../../../database/entities/entities";

/**
 * A published post whose photos haven't passed the automated image check yet (ACA-987): its
 * photos are signed for nobody until they do, so no member sees an unchecked photo.
 */
export const imageScanPending = (p: Pick<Post, "state" | "imageScan">): boolean =>
  p.state === "published" && p.imageScan === "pending";

/**
 * Hold a published post because consent is gone. Its own media gets a window (CD-13, finding 8):
 * if the author does nothing, the purge removes the post and deletes the media after 30 days.
 */
export function holdForConsent(p: Post, now = new Date()): void {
  p.state = "held";
  p.holdReason = "consent_withdrawn";
  if (p.media.length && !p.mediaPurgedAt)
    p.mediaPurgeAt = new Date(now.getTime() + COMMUNITY_LIMITS.removedMediaDays * 86_400_000);
}

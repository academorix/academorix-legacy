import { COMMUNITY_LIMITS } from "@academorix/domain";

import type { Post } from "../../../database/entities/entities";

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

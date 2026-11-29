import { StructKeyspace, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../lib/cache-cluster";

/*
 * Single-use reel approvals (video.highlights): the coach's review issues a token bound to the
 * coach (tenant + user), the reel and its version; approving takes it with `getAndDelete`, so of
 * two presses only one approves, a retried press finds nothing, and any change to the reel since
 * the review (a new version) makes the token useless. 15 minutes.
 */
export interface HighlightApprovalKey {
  tenant: string;
  user: string;
  token: string;
}
export interface HighlightApprovalRecord {
  reelId: string;
  version: number;
  expiresAt: number;
}

export const highlightApprovals = new StructKeyspace<HighlightApprovalKey, HighlightApprovalRecord>(
  cluster,
  {
    keyPattern: "video-analysis/highlight-approval/:tenant/:user/:token",
    defaultExpiry: expireInMinutes(15),
  },
);

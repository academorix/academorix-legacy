/**
 * ACA-3163: when the community video screen asks a guardian about a child (the pure rule behind
 * `CommunityVideoConsentAsk`). Only the server's answers are read (rule 5: never recompute
 * permissions): the kind must be one the academy asks about (`visibleKinds`, D3), the caller must be
 * allowed to decide (`canDecide`, R6), and the child's `community_video` answer must be missing, or a
 * yes given to older words (`askAgain`: the existing re-ask, after a wording version bump). An answer
 * either way, current, means the family was asked: no card again.
 */
export interface CommunityVideoAskInput {
  visibleKinds: readonly string[];
  canDecide?: boolean;
  current: {
    community_video?: { at: string | null; askAgain?: boolean } | null;
  };
}

export function communityVideoAskNeeded(d: CommunityVideoAskInput): boolean {
  if (!d.visibleKinds.includes("community_video")) return false;
  if (d.canDecide === false) return false;
  const s = d.current.community_video;
  if (!s) return false;
  return s.at === null || s.askAgain === true;
}

// Academorix file contract:
// Purpose: Builds the post, comment, reaction and live notices with only what the hub needs to decide who may hear them.
// Boundary: what signals.function declares and nothing the rest of the realtime module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { CommunityEvent, CommunityNoticeKind } from "../../../../hub";
import type { Live, Post } from "../../feed/models/entities.model";
import type { Target } from "../../feed/services/targets.service";

/*
 * Builders for the realtime notices (see `hub.ts`). Each carries only what the hub needs to
 * decide who may hear it, plus the ids the frame holds.
 */

export function postEvent(
  p: Pick<Post, "id" | "scopePath" | "authorUserId" | "taggedAthleteIds">,
  by: string | undefined,
  onlyUserIds?: string[],
): CommunityEvent {
  return {
    kind: "post",
    targetType: "post",
    targetId: p.id,
    audiencePath: p.scopePath,
    authorUserId: p.authorUserId as string,
    taggedAthleteIds: [...p.taggedAthleteIds],
    byUserId: by,
    onlyUserIds,
    at: new Date().toISOString(),
  };
}

export function liveEvent(
  l: Pick<Live, "id" | "scopePath" | "startedBy">,
  by: string | undefined,
): CommunityEvent {
  return {
    kind: "live",
    targetType: "live",
    targetId: l.id,
    audiencePath: l.scopePath,
    authorUserId: l.startedBy as string,
    taggedAthleteIds: [],
    byUserId: by,
    at: new Date().toISOString(),
  };
}

/**
 * A comment or reaction on `t`. A comment (or a reaction on one) names the post or live session
 * it sits on, whose audience decides who hears it.
 */
export function onItemEvent(
  kind: Extract<CommunityNoticeKind, "comment" | "reaction">,
  t: Target,
  by: string | undefined,
): CommunityEvent {
  const base = {
    kind,
    audiencePath: t.scopePath,
    taggedAthleteIds: [...t.taggedAthleteIds],
    byUserId: by,
    at: new Date().toISOString(),
  };
  if (t.post)
    return {
      ...base,
      targetType: "post",
      targetId: t.post.id,
      authorUserId: t.post.authorUserId as string,
    };
  if (t.live)
    return {
      ...base,
      targetType: "live",
      targetId: t.live.id,
      authorUserId: t.live.startedBy as string,
    };
  throw new Error("target has no post or live session");
}

// Academorix file contract:
// Purpose: Resolves the post, comment or live session a comment, reaction or report points at, as the caller may see it, and answers not_found for anything they cannot.
// Boundary: what targets.service declares and nothing the rest of the feed module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import {
  communityVisible,
  type CommunityState,
  type CommunityTargetType,
} from "@academorix/domain";
import { fromPublicId } from "@academorix/db";
import { APIError } from "encore.dev/api";

import type { Ctx, Em } from "../../access/services/context.service";
import {
  CommentRow,
  LiveRow,
  PostRow,
  type Comment,
  type Live,
  type Post,
} from "../models/entities.model";
import { visiblePost } from "../../../../views";

/*
 * The thing a comment, reaction or report points at: a post, a comment or a live session, as
 * the caller may see it. Anything they can't see answers `not_found` (no existence leak).
 */

export interface Target {
  type: CommunityTargetType;
  /** Public id (`cpo_…`, `ccm_…`, `clv_…`). */
  id: string;
  uuid: string;
  scopePath: string;
  authorUserId: string;
  state: CommunityState;
  involvesMinor: boolean;
  taggedAthleteIds: readonly string[];
  post: Post | null;
  comment: Comment | null;
  live: Live | null;
}

/** A live session as a member sees it: scheduled, live or ended (with its replay) — not removed. */
export function visibleLive(c: Ctx, l: Live): boolean {
  return communityVisible(
    {
      state: l.state === "removed" ? "removed" : "published",
      authorUserId: l.startedBy as string,
      audiencePath: l.scopePath,
      taggedAthleteIds: [],
      reportedByViewer: c.reported.has(`live:${fromPublicId("communityLive", l.id)}`),
    },
    c.viewer,
    new Date(),
  );
}

export async function memberLive(em: Em, c: Ctx, liveId: string): Promise<Live> {
  fromPublicId("communityLive", liveId);
  const l = await em.findOne(LiveRow, { id: liveId as never });
  if (!l || !visibleLive(c, l)) throw APIError.notFound("live session not found");
  return l;
}

const notFound = () => APIError.notFound("not found");

export async function memberTarget(em: Em, c: Ctx, type: string, id: string): Promise<Target> {
  if (type === "post") {
    fromPublicId("communityPost", id);
    const p = await em.findOne(PostRow, { id: id as never });
    if (!p || !visiblePost(c, p)) throw notFound();
    return {
      type: "post",
      id,
      uuid: fromPublicId("communityPost", id),
      scopePath: p.scopePath,
      authorUserId: p.authorUserId as string,
      state: p.state as CommunityState,
      involvesMinor: p.involvesMinor,
      taggedAthleteIds: p.taggedAthleteIds,
      post: p,
      comment: null,
      live: null,
    };
  }
  if (type === "live") {
    const l = await memberLive(em, c, id);
    return {
      type: "live",
      id,
      uuid: fromPublicId("communityLive", id),
      scopePath: l.scopePath,
      authorUserId: l.startedBy as string,
      state: "published",
      involvesMinor: true,
      taggedAthleteIds: [],
      post: null,
      comment: null,
      live: l,
    };
  }
  if (type === "comment") {
    fromPublicId("communityComment", id);
    const m = await em.findOne(CommentRow, { id: id as never });
    if (!m || m.state === "removed") throw notFound();
    // The comment is as visible as the item it sits on.
    const parent = await parentOf(em, c, m);
    const mine = m.authorUserId === c.a.userID;
    if (!mine && m.state !== "published") throw notFound();
    if (!mine && c.viewer.blockedUserIds.has(m.authorUserId as string)) throw notFound();
    return {
      type: "comment",
      id,
      uuid: fromPublicId("communityComment", id),
      scopePath: parent.scopePath,
      authorUserId: m.authorUserId as string,
      state: m.state as CommunityState,
      involvesMinor: m.involvesMinor,
      taggedAthleteIds: parent.taggedAthleteIds,
      post: parent.post,
      comment: m,
      live: parent.live,
    };
  }
  throw APIError.invalidArgument("Unknown kind of item");
}

/** The post or live session a comment sits on, as the caller may see it. */
export async function parentOf(em: Em, c: Ctx, m: Comment): Promise<Target> {
  if (m.targetType === "post") {
    const p = await em.findOne(PostRow, { id: m.targetId as never });
    if (!p || !visiblePost(c, p)) throw notFound();
    return memberTarget(em, c, "post", p.id);
  }
  const l = await em.findOne(LiveRow, { id: m.targetId as never });
  if (!l) throw notFound();
  return memberTarget(em, c, "live", l.id);
}

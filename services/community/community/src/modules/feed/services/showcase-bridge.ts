import { fromPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { removePost } from "../actions/api-posts.action";
import { recordSystemAudit } from "../../../../../../academorix/messaging/src/modules/messaging/functions/audit-publish.function";
import { PostRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { reviewOf, underReview } from "../../moderation/functions/review.function";

/*
 * What Showcase (spec 059, services/comms/showcase) asks of the community. Internal, the tenant
 * from the caller's AuthData, ids only back:
 *
 *   communityMediaTags     the athletes a community photo's post is tagged with, and the post's
 *                          audience: a Showcase piece inherits them (requirement 2.2) and may
 *                          never go to a wider audience (3.4)
 *   removeShowcasePost     a Showcase output taken down (a consent withdrawn, a picture taken
 *                          down): the post made from it is removed through the community's own
 *                          removal path (requirement 6.4), kept for retention like any removal
 *   showcasePostsStanding  which posts made from Showcase outputs still stand: a post removed,
 *                          held, reported or escalated takes the output down (requirement 6.3)
 *   showcasePostsUnderReview  which of those posts are under review (an open report, a
 *                          child-safety hold, an escalation no decision closed), removed or not:
 *                          the output taken down with it is kept, hidden, with its objects, until
 *                          the review closes (requirement 6.6, CD-19)
 *
 * Each answers at most 500 ids a call; Showcase asks in chunks under that.
 */

const MAX = 500;

const postIdOf = (id: string) =>
  tryFromPublicId("communityPost", id) === null
    ? null
    : toPublicId("communityPost", fromPublicId("communityPost", id));

export const communityMediaTags = api(
  { expose: false, auth: true, method: "POST", path: "/internal/community/media-tags" },
  async (req: {
    items: { fileId: string; ownerId: string }[];
  }): Promise<{ items: { fileId: string; athleteIds: string[]; scopePath: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const items = req.items.slice(0, MAX);
      const ids = [...new Set(items.map((i) => postIdOf(i.ownerId)))].filter(
        (x): x is NonNullable<typeof x> => x !== null,
      );
      if (ids.length === 0) return { items: [] };
      const posts = await withTenant(await getOrm(), a, (em) =>
        em.find(PostRow, { id: { $in: ids } }),
      );
      const byId = new Map(posts.map((p) => [String(p.id), p]));
      const out: { fileId: string; athleteIds: string[]; scopePath: string }[] = [];
      for (const i of items) {
        const p = byId.get(i.ownerId);
        if (!p || !p.media.some((m) => m.kind === "image" && m.fileId === i.fileId)) continue;
        out.push({ fileId: i.fileId, athleteIds: [...p.taggedAthleteIds], scopePath: p.scopePath });
      }
      return { items: out };
    }),
);

export const removeShowcasePost = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/community/showcase-post/remove",
    tags: ["writes-as-caller"],
  },
  async (req: { postId: string; removedBy: string | null }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const id = postIdOf(req.postId);
      if (!id) throw coded.invalidArgument("showcase_invalid_id", "not a post id");
      const removed = await withTenant(await getOrm(), a, async (em) => {
        const p = await em.findOne(PostRow, { id });
        if (!p || p.state === "removed") return null;
        const by =
          req.removedBy && tryFromPublicId("user", req.removedBy) !== null
            ? req.removedBy
            : p.authorUserId;
        await removePost(em, p, by, "showcase_takedown");
        await em.flush();
        return p;
      });
      if (removed)
        await recordSystemAudit(a.tenantID, "Showcase", {
          action: "community_post.deleted",
          scopePath: removed.scopePath,
          target: { type: "community_post", id: removed.id, label: null },
          changes: [{ field: "by", after: "showcase_takedown", class: "internal" }],
          dedupeKey: `community_post.deleted:showcase:${removed.id}`,
        });
      return { removed: removed !== null };
    }),
);

export const showcasePostsStanding = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/community/showcase-posts/standing",
  },
  async (req: { postIds: string[] }): Promise<{ postIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.postIds.slice(0, MAX).map(postIdOf))].filter(
        (x): x is NonNullable<typeof x> => x !== null,
      );
      if (ids.length === 0) return { postIds: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const posts = await em.find(PostRow, { id: { $in: ids } });
        const standing: string[] = [];
        for (const p of posts) {
          if (p.state !== "published" || p.removedAt || p.mediaPurgedAt) continue;
          const review = await reviewOf(em, "post", fromPublicId("communityPost", p.id));
          if (underReview(review, p.holdReason ?? null)) continue;
          standing.push(p.id);
        }
        return { postIds: standing };
      });
    }),
);

/**
 * The posts among `postIds` under review now, removed or not (requirement 6.6). Ids only back.
 *
 * @param req.postIds - community post ids (`cpo_…`); at most 500 are read.
 * @returns the ids of those under an open report, a child-safety hold or an open escalation.
 */
export const showcasePostsUnderReview = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/community/showcase-posts/under-review",
  },
  async (req: { postIds: string[] }): Promise<{ postIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.postIds.slice(0, MAX).map(postIdOf))].filter(
        (x): x is NonNullable<typeof x> => x !== null,
      );
      if (ids.length === 0) return { postIds: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const posts = await em.find(PostRow, { id: { $in: ids } });
        const held: string[] = [];
        for (const p of posts) {
          const review = await reviewOf(em, "post", fromPublicId("communityPost", p.id));
          if (underReview(review, p.holdReason ?? null)) held.push(p.id);
        }
        return { postIds: held };
      });
    }),
);

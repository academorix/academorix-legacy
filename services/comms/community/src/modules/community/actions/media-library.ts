import { communityMediaConsent } from "@academorix/domain";
import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { AthleteFactRow, PostRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The media library's consent check for community photos (ACA-893). platform/files lists the
 * academy's `community_media` files in its media library only while this answers yes for them: the
 * photo is on a published post (not held, waiting, removed or purged; a story not yet expired), and
 * every child tagged on the post still has photo consent (`communityMediaConsent`: people's photo
 * consent and the Consent Centre's latest answer). A missing fact answers no (fail closed). The
 * tenant is named by files (internal, never reachable from outside); only ids go back.
 */

const MAX_ITEMS = 500;

/** Pure: which of these items the posts and the tagged children's consent allow. */
export function shownCommunityMedia(
  items: readonly { fileId: string; ownerId: string }[],
  posts: readonly {
    id: string;
    state: string;
    mediaPurgedAt?: Date | null;
    removedAt?: Date | null;
    expiresAt?: Date | null;
    taggedAthleteIds: readonly string[];
    media: readonly { kind: string; fileId?: string | null }[];
  }[],
  photoConsent: ReadonlyMap<string, boolean>,
  now = new Date(),
): string[] {
  const shown = new Map<string, Set<string>>();
  for (const p of posts) {
    if (p.state !== "published" || p.mediaPurgedAt || p.removedAt) continue;
    if (p.expiresAt && p.expiresAt <= now) continue;
    if (!p.taggedAthleteIds.every((id) => photoConsent.get(id) === true)) continue;
    shown.set(
      p.id,
      new Set(p.media.filter((m) => m.kind === "image" && m.fileId).map((m) => m.fileId!)),
    );
  }
  return items.filter((i) => shown.get(i.ownerId)?.has(i.fileId)).map((i) => i.fileId);
}

export const communityMediaShown = api(
  { expose: false, method: "POST", path: "/internal/community/media-shown" },
  async (req: {
    tenantId: string;
    items: { fileId: string; ownerId: string }[];
  }): Promise<{ fileIds: string[] }> =>
    guard(async () => {
      const items = req.items.slice(0, MAX_ITEMS);
      const postIds = [...new Set(items.map((i) => i.ownerId))].filter(
        (id) => tryFromPublicId("communityPost", id) !== null,
      );
      if (postIds.length === 0) return { fileIds: [] };
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const posts = await em.find(PostRow, { id: { $in: postIds as never[] } });
        const tagged = [...new Set(posts.flatMap((p) => p.taggedAthleteIds))];
        const facts = tagged.length
          ? await em.find(AthleteFactRow, { athleteId: { $in: tagged as never[] } })
          : [];
        const consent = new Map(
          facts.map((f) => [f.athleteId as string, communityMediaConsent(f).photo]),
        );
        return {
          fileIds: shownCommunityMedia(
            items,
            posts.map((p) => ({ ...p, id: p.id as string })),
            consent,
          ),
        };
      });
    }),
);

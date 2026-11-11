import { communityNotice, type CommunityNoticeKind } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { iam, notifications } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import type { Em } from "./context";
import { FollowRow } from "./entities";

/*
 * Community notifications (spec 055 Req 8): fixed wording per kind (`communityNotice`), ids in
 * `data`, never a caption, a comment, a child's name or media. A failed hand-off never fails
 * the write it follows.
 */

export interface Notice {
  kind: CommunityNoticeKind;
  recipientUserIds: readonly string[];
  /** Makes a redelivery a no-op: the item id (and the event, where one item notifies twice). */
  dedupe: string;
  data: Record<string, string>;
}

export async function sendNotices(
  notices: readonly Notice[],
  /** A background job has no request AuthData: it names the tenant with a system caller. */
  as?: { authData: AuthData },
): Promise<void> {
  const intents = notices.flatMap((n) => {
    const { title, body } = communityNotice(n.kind);
    return [...new Set(n.recipientUserIds)].map((userId) => ({
      category: "community",
      kind: n.kind,
      dedupeKey: `community.${n.kind}:${n.dedupe}:${userId}`,
      recipientUserId: userId,
      athleteId: null,
      title,
      body,
      createdAt: new Date().toISOString(),
      data: n.data as Record<string, string | number | boolean | null>,
    }));
  });
  if (intents.length === 0) return;
  try {
    for (let i = 0; i < intents.length; i += 500)
      await notifications.emitIntents({ intents: intents.slice(i, i + 500) }, as);
  } catch (e) {
    warn("community: notification hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/** Members who follow this node (opt-in), minus `except`. */
export async function followersOf(em: Em, scopePath: string, except: string): Promise<string[]> {
  const rows = await em.find(FollowRow, { scopePath }, { limit: 5000 });
  return [...new Set(rows.map((r) => r.userId as string))].filter((u) => u !== except);
}

/** Who to tell that the moderation queue has something new (console roles with the permission). */
export async function moderatorIds(except: string): Promise<string[]> {
  try {
    const r = await iam.permissionHolders({ permission: "community.moderate" });
    return r.holders.map((h) => h.userId).filter((u) => u !== except);
  } catch (e) {
    warn("community: moderator lookup failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    return [];
  }
}

/** The safeguarding lead rota (restricted `community.oversee`), minus `except`. */
export async function overseerIds(except: string): Promise<string[]> {
  try {
    const r = await iam.permissionHolders({ permission: "community.oversee" });
    return r.holders.map((h) => h.userId).filter((u) => u !== except);
  } catch (e) {
    warn("community: safeguarding lead lookup failed", {
      error: e instanceof Error ? e.message : String(e),
    });
    return [];
  }
}

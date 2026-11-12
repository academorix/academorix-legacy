import { communityNotice, type CommunityNoticeKind } from "@academorix/domain";
import { error, warn } from "encore.dev/log";
import { iam, notifications, safety } from "~encore/clients";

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

/** Kinds that must not be lost quietly: retried once, and a failure is logged as an error. */
const URGENT: ReadonlySet<CommunityNoticeKind> = new Set([
  "safety_review",
  // A child's post is still on a public channel until someone hears this (CD-22).
  "external_consent_withdrawn",
  "external_take_down",
]);

/**
 * Hand the notices to notifications. Answers whether they went: a failed hand-off never fails
 * the write it follows, so a caller whose notice must not be lost checks the answer.
 */
export async function sendNotices(
  notices: readonly Notice[],
  /** A background job has no request AuthData: it names the tenant with a system caller. */
  as?: { authData: AuthData },
): Promise<boolean> {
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
  if (intents.length === 0) return true;
  // A child-safety or take-down notice is retried once and its failure logged as an error
  // (finding E).
  const urgent = notices.some((n) => URGENT.has(n.kind));
  for (let attempt = 0; attempt < (urgent ? 2 : 1); attempt++) {
    try {
      for (let i = 0; i < intents.length; i += 500)
        await notifications.emitIntents({ intents: intents.slice(i, i + 500) }, as);
      return true;
    } catch (e) {
      (urgent && attempt === 1 ? error : warn)("community: notification hand-off failed", {
        attempt,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return false;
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

/**
 * The safeguarding lead rota (restricted `community.oversee`), minus `except`. Asked twice
 * before giving up; `null` = the lookup failed.
 */
export async function overseerIds(except: string): Promise<string[] | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // The academy's rota as safety keeps it (iam's holder lookup covers console roles only,
      // and the safeguarding lead is not one).
      const r = await safety.dslRotaMembers();
      return r.userIds.filter((u) => u !== except);
    } catch (e) {
      warn("community: safeguarding lead lookup failed", {
        attempt,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return null;
}

/**
 * Who hears a child-safety report (finding E): the lead rota. An academy with nobody on it, or a
 * lookup that failed, falls back to its moderators — a child-safety report never reaches nobody
 * — and is logged as an error so operations can name a lead (the flag's release gate needs one).
 */
export async function safetyRecipients(except: string): Promise<string[]> {
  const lead = await overseerIds(except);
  if (lead && lead.length) return lead;
  error("community: no safeguarding lead to tell; moderators told instead", {
    reason: lead === null ? "lookup_failed" : "no_rota",
  });
  return moderatorIds(except);
}

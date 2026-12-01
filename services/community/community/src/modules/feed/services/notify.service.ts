import {
  communityAthleteInAudience,
  communityNotice,
  type CommunityNoticeKind,
} from "@academorix/domain";
import { error, warn } from "encore.dev/log";
import { iam, notifications, people, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import type { Em } from "../../access/services/context.service";
import { authAs } from "#lib/synthetic-auth";
import { ownLoginOf } from "#lib/own-login";
import { AthleteFactRow, FollowRow } from "../../../database/entities/entities";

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

/**
 * Members who follow this node (opt-in), minus `except` — and only those who can still see it
 * NOW (review 2026-11-12, M5). A follow is checked when it is made; a guardian whose link was
 * suspended since (a custody dispute), a family whose child left the team, or staff whose access
 * was revoked must not hear "a live stream has started" for the child's team. Kept:
 *   - staff holding `community.view` on a current grant (iam);
 *   - an athlete with their own login who is in this audience now;
 *   - a guardian of an athlete in this audience now, by safety's care read model or people's
 *     active links, unless people holds that link as pending or suspended (people owns the status).
 * A lookup that fails drops the followers it could not confirm: a missed "new post" notice is
 * harmless, a notice to someone who lost access is not.
 */
export async function followersOf(
  em: Em,
  scopePath: string,
  except: string,
  tenantId: string,
): Promise<string[]> {
  const rows = await em.find(FollowRow, { scopePath }, { limit: 5000 });
  const followers = [...new Set(rows.map((r) => r.userId as string))].filter((u) => u !== except);
  if (followers.length === 0) return [];
  const as = { authData: authAs({ tenantID: tenantId, name: "Community" }) };
  const allowed = new Set<string>();

  try {
    const staff = await iam.permissionHolders({ permission: "community.view" }, as);
    for (const h of staff.holders) allowed.add(h.userId);
  } catch (e) {
    warn("community: follower staff lookup failed; staff followers are skipped", {
      error: e instanceof Error ? e.message : String(e),
    });
  }

  try {
    const facts = (await em.find(AthleteFactRow, { status: "active" })).filter((f) =>
      communityAthleteInAudience(f, scopePath),
    );
    const inAudience = new Set(facts.map((f) => f.athleteId as string));
    // G-1: an own login copied while an academy allowed 8 reaches nothing under 13.
    for (const f of facts) {
      const own = ownLoginOf(f.selfUserId, f.dateOfBirth);
      if (own) allowed.add(own);
    }
    if (inAudience.size) {
      const ids = [...inAudience];
      const pairs = new Set<string>();
      const [active, inactive] = await Promise.all([
        people.guardianChildrenInternal({ tenantId }),
        people.guardianChildrenInternal({ tenantId, inactive: true }),
      ]);
      for (const l of active.links)
        if (inAudience.has(l.athleteId)) pairs.add(`${l.userId}:${l.athleteId}`);
      for (let i = 0; i < ids.length && i < 5000; i += 500) {
        const care = await safety.careContext({ athleteIds: ids.slice(i, i + 500) }, as);
        for (const x of care.athletes) for (const g of x.guardianUserIds) pairs.add(`${g}:${x.id}`);
      }
      for (const l of inactive.links) pairs.delete(`${l.userId}:${l.athleteId}`);
      for (const pair of pairs) allowed.add(pair.slice(0, pair.indexOf(":")));
    }
  } catch (e) {
    warn("community: follower family lookup failed; family followers are skipped", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
  return followers.filter((u) => allowed.has(u));
}

/**
 * Who to tell that the moderation queue has something new (console roles with the permission).
 * With `scopePath`, only those whose grant covers the item's node (review S11): a moderator of
 * another branch can't open it and is not told about it.
 */
export async function moderatorIds(
  except: string,
  scopePath?: string,
  /** A background job has no request AuthData: it names the tenant with a system caller. */
  as?: { authData: AuthData },
): Promise<string[]> {
  try {
    const r = await iam.permissionHolders(
      {
        permission: "community.moderate",
        ...(scopePath ? { coversPath: scopePath } : {}),
      },
      as,
    );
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

import {
  communityAthleteInAudience,
  communityMediaDeleteCutoff,
  communityReplayDue,
  communityReplayUntil,
  communityRetention,
  communitySettings,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant, pgArrayLiteral } from "@academorix/db";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files, iam, people, safety, settings, tenancy } from "~encore/clients";

import {
  athleteUpdated,
  enrollmentChanged,
  type AthleteUpdatedV1,
  type EnrollmentChangedV1,
} from "../../../../../../academorix/people/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import {
  grantChanged,
  type GrantChangedV1,
} from "../../../../../../platform/iam/src/modules/grants/events/events.event";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import {
  flagOverrideChanged,
  type FlagOverrideChangedV1,
} from "../../../../../../platform/config/src/infra/topics";
import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { recordSystemAudit } from "../../community/functions/audit-publish.function";
import { reconcileConcerns } from "../../moderation/services/concerns.service";
import {
  AthleteFactRow,
  ExternalPublicationRow,
  LiveRow,
  PostRow,
  type Live,
  type Post,
} from "../../../database/entities/entities";
import {
  EXTERNAL_OPEN,
  markConsentWithdrawn,
  reconcileExternal,
  sendTakeDownNotices,
} from "../../external_publishing/services/external-records.service";
import { factsMode } from "../functions/athlete-order.function";
import { centreAnswerNewer, centreOrderOf } from "../../feed/services/consent-order";
import { hub } from "../../realtime/listeners/fanout.listener";
import { lockFacts } from "../../access/services/context.service";
import { communityOnForAcademy, forgetTenant } from "../../access/services/gate.service";
import { sendNotices } from "../../feed/services/notify.service";
import { getOrm } from "../../../database/orm";
import { holdForConsent } from "../functions/holds.function";
import { liveEvidenceHeld } from "../../moderation/functions/review.function";
import { MEDIA_PURPOSE } from "../../feed/services/views.service";
import { videoCleanupProvider } from "../../live/services/registry.service";

/*
 * What happens without a member asking: photo consent withdrawn, a member leaving, a story
 * expiring, retention running out, an account erased. Each runs per tenant inside `withTenant`
 * (RLS stays FORCE) and is safe to redeliver or rerun.
 */

const system = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, name: "Community" }),
});

/** The photos and clip of one post leave the bucket and the video provider. */
export async function dropMedia(tenantId: string, p: Pick<Post, "id" | "media">): Promise<void> {
  if (p.media.some((m) => m.kind === "image"))
    await files.removeOwnedFiles({ ownerId: p.id, purpose: MEDIA_PURPOSE }, system(tenantId));
  const provider = videoCleanupProvider();
  for (const m of p.media)
    if (m.kind === "video" && m.assetRef) await provider?.deleteAsset(m.assetRef);
}

// --- people.athlete-updated: the facts, and consent withdrawal ----------------------------------------

/**
 * Keep the athlete's facts (photo consent, date of birth, node, own login) — only for an academy
 * with the community on, or one that used it before (then existing facts only). When photo consent
 * is no longer on file — a guardian withdrew it, or the last consenting guardian was unlinked —
 * every published post and story that tags the athlete is held at once and its poster is told
 * to edit or remove it (spec 055 Req 3.2).
 */
export async function onAthleteUpdated(msg: AthleteUpdatedV1): Promise<{ held: number }> {
  if (msg.version !== 1) return { held: 0 };
  // Never used here: no copy of any child's facts (PR 874 review, finding 10), and no flag lookup
  // either (review 2026-11-12, F8): one local read is all an academy without the community pays.
  // Its first request copies every athlete from people (`syncFactsOnce`), and before that request
  // there is no post, stream or shared post a withdrawal could hold. Used before and switched off:
  // the facts were deleted (`onFlagOverrideChanged`) and are not copied again, but a withdrawal
  // still holds the academy's posts so they stay held when it comes back on.
  if (!(await isKnownTenant(msg.tenantId))) return { held: 0 };
  return applyAthleteFacts(msg);
}

/** What `people.athlete-updated` and the periodic re-read of `people.athleteFacts` both carry. */
type AthleteFactsUpdate = Pick<
  AthleteUpdatedV1,
  | "dedupeKey"
  | "tenantId"
  | "athleteId"
  | "scopePath"
  | "firstName"
  | "lastName"
  | "dateOfBirth"
  | "photoConsent"
  | "selfUserId"
  | "status"
  | "occurredAt"
  | "sourceSeq"
>;

/**
 * One athlete's facts from people applied: the copy, and the holds when consent is gone.
 *
 * Order. Pub/Sub has no order, so a versioned message (`sourceSeq`, people's commit-ordered
 * `athletes.facts_seq`) is ordered by that number alone, never by the wall clock, exactly as
 * development and safety do; the last applied one is kept per athlete in `athlete_facts.source_seq`:
 *  - seq greater than the stored one: applied in full;
 *  - seq equal (a redelivery): never turns consent back on, only a "no" lands (fail closed);
 *  - seq smaller: ignored.
 * An unversioned message (an older people instance during a rolling deploy) keeps the old clock
 * rule: one older than what is on file is ignored (even a "no"; the stored state is what the side
 * effects follow, and a newer versioned "no" is already applied), a newer one is applied; and once
 * a versioned snapshot was applied it may never grant consent over it. The periodic re-read and
 * the first-use copy are versioned (they carry `athletes.facts_seq`, read with the data).
 *
 * Side effects (holding posts, dropping replays, taking down shared posts) follow the consent
 * that is STORED after the order check, not the one this message carries. A late withdrawal that
 * is older than a newer grant is ignored and therefore must not hold posts that the newest state
 * allows; a late or redelivered message while the stored state is withdrawn runs them again (they
 * are idempotent, and it retries a step that failed after the row committed); a stale grant
 * arriving after a withdrawal finds consent withdrawn and changes nothing. Holds are never
 * released by a grant here. With no row on file (the community is off for the academy and
 * nothing is copied) there is no stored state to order against: the message is acted on as it is.
 */
async function applyAthleteFacts(msg: AthleteFactsUpdate): Promise<{ held: number }> {
  const posters: { postId: string; userId: string }[] = [];
  let withdrawnFor: { scopePath: string; teamPaths: readonly string[] } | null = null;
  // What is true for this athlete after the order check (stored state, else this message).
  let effective = { photoConsent: msg.photoConsent, status: msg.status };
  let noFacts = false;
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const tenant = fromPublicId("tenant", msg.tenantId);
    const at = new Date(msg.occurredAt);
    // One handler per athlete at a time: the seq check and the write below are one step.
    await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
      `community_athlete:${msg.athleteId}`,
    ]);
    const cur = await em.findOne(AthleteFactRow, { athleteId: msg.athleteId as never });
    const stored = cur?.sourceSeq ?? null;
    const mode = factsMode(cur, msg.sourceSeq, at, msg.photoConsent);
    noFacts = cur === null;
    if (cur && mode !== "full") {
      if (mode === "withdraw" && !msg.photoConsent && cur.photoConsent) {
        cur.photoConsent = false;
        cur.updatedAt = at > cur.updatedAt ? at : cur.updatedAt;
      }
      effective = { photoConsent: cur.photoConsent, status: cur.status };
      if (!effective.photoConsent) {
        const tagged = await em.find(PostRow, {
          state: "published",
          taggedAthleteIds: { $overlap: [msg.athleteId] },
        });
        for (const p of tagged) {
          holdForConsent(p);
          posters.push({ postId: p.id, userId: p.authorUserId as string });
        }
        withdrawnFor = { scopePath: cur.scopePath, teamPaths: cur.teamPaths ?? [] };
      }
      await em.flush();
      return;
    }
    // A new copy (review 2026-11-12, L1 / F7): only while the academy's own answer, read afresh
    // under the facts lock, is on. A 30-second cached "on" (another instance's, cleared on one
    // instance only) could otherwise put a child's name and date of birth back right after the
    // switch-off purge; the purge takes the same lock, so it runs wholly before or after this.
    let copy = cur !== null;
    if (!copy) {
      await lockFacts(em, msg.tenantId);
      copy = await communityOnForAcademy(msg.tenantId, { fresh: true });
    }
    // Off and not on file (new, or deleted at switch-off): not copied; the first request after
    // it is back on copies the academy's athletes again.
    if (!copy)
      await em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
        tenant,
      ]);
    // Unversioned over a versioned state never grants.
    const photoConsent =
      cur && msg.sourceSeq === undefined && stored !== null
        ? cur.photoConsent && msg.photoConsent
        : msg.photoConsent;
    effective = { photoConsent, status: msg.status };
    const facts = {
      scopePath: msg.scopePath,
      firstName: msg.firstName,
      lastName: msg.lastName,
      dateOfBirth: msg.dateOfBirth,
      photoConsent,
      selfUserId: msg.selfUserId as never,
      status: msg.status,
      updatedAt: at,
      // An unversioned message leaves the stored version alone.
      ...(msg.sourceSeq !== undefined ? { sourceSeq: msg.sourceSeq } : {}),
    };
    if (cur) Object.assign(cur, facts);
    else if (copy) {
      em.create(AthleteFactRow, {
        athleteId: msg.athleteId as never,
        tenantId: msg.tenantId as never,
        ...facts,
        teamPaths: [],
      });
    }
    if (!photoConsent) {
      const tagged = await em.find(PostRow, {
        state: "published",
        taggedAthleteIds: { $overlap: [msg.athleteId] },
      });
      for (const p of tagged) {
        holdForConsent(p);
        posters.push({ postId: p.id, userId: p.authorUserId as string });
      }
      withdrawnFor = { scopePath: msg.scopePath, teamPaths: cur?.teamPaths ?? [] };
    }
    await em.flush();
  });
  if (posters.length)
    await consentHeld(msg.tenantId, msg.scopePath, msg.athleteId, posters, msg.dedupeKey);
  await inTurn([
    async () => {
      if (!withdrawnFor) return;
      // No facts on file (deleted at switch-off, or not copied yet): the athlete's teams are
      // people's to say, or a team's replay would outlive the withdrawal (CD-19).
      const audience = noFacts
        ? await audienceFromPeople(msg.tenantId, msg.athleteId, msg.scopePath)
        : withdrawnFor;
      if (audience) await dropReplaysSafely(msg.tenantId, audience);
    },
    async () => {
      // ACA-893: photo consent withdrawn takes the held posts' photos down in files (hidden at
      // once everywhere, audited, deleted after the retention window). Idempotent, so a
      // redelivery while withdrawn finishes a take-down that failed.
      if (!effective.photoConsent) await takeDownConsentMedia(msg.tenantId, msg.athleteId);
    },
    async () => {
      // An archived athlete has no consent either (`communityMediaConsent`): a post already out
      // on a social channel must come down. Keyed on the stored truth (see above): never for a
      // message that is older than a newer grant, again for a redelivery while withdrawn.
      if (!effective.photoConsent || effective.status === "archived")
        await withdrawExternal(msg.tenantId, msg.athleteId, "photo", msg.dedupeKey);
    },
  ]);
  return { held: posters.length };
}

/**
 * ACA-893: every photo of the posts held because this child's consent was withdrawn is taken
 * down in files' media library (`takeDownOwnedMedia`), the same path a staff take-down uses.
 * Read from the held posts, not from this message's holds, so a redelivery retries it.
 */
async function takeDownConsentMedia(tenantId: string, athleteId: string): Promise<void> {
  const postIds = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) =>
    (
      await em.find(PostRow, {
        state: "held",
        holdReason: "consent_withdrawn",
        mediaPurgedAt: null,
        taggedAthleteIds: { $overlap: [athleteId] },
      })
    )
      .filter((p) => p.media.some((m) => m.kind === "image"))
      .map((p) => p.id as string),
  );
  for (let i = 0; i < postIds.length; i += 1000)
    await files.takeDownOwnedMedia(
      { ownerIds: postIds.slice(i, i + 1000), purpose: MEDIA_PURPOSE, reason: "consent_withdrawn" },
      system(tenantId),
    );
}

/** Run every step even when one fails, then fail with the first error (the message is redelivered). */
async function inTurn(steps: readonly (() => Promise<void>)[]): Promise<void> {
  let first: unknown;
  for (const step of steps) {
    try {
      await step();
    } catch (e) {
      first ??= e;
    }
  }
  if (first) throw first;
}

/**
 * Where an athlete with no facts here belongs (their node and teams), from people — asked only
 * when the academy has a replay that could go. Without it a withdrawal made while the community is
 * switched off (its facts copy deleted) would leave the child's team replays in place.
 */
async function audienceFromPeople(
  tenantId: string,
  athleteId: string,
  scopePath: string | null,
): Promise<{ scopePath: string; teamPaths: readonly string[] } | null> {
  const replays = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.count(LiveRow, { state: "ended", replayPurgedAt: null }),
  );
  if (replays === 0) return null;
  const { athletes } = await people.athleteFacts(system(tenantId));
  const x = athletes.find((a) => a.athleteId === athleteId);
  if (x) return { scopePath: x.scopePath, teamPaths: x.teamPaths };
  return scopePath ? { scopePath, teamPaths: [] } : null;
}

/**
 * Consent withdrawn for an athlete in a post that was shared to the academy's public social
 * channels (CD-22). We can't take it down there, so every such record still out (sent, sending or
 * unconfirmed) is marked "consent withdrawn" and the academy's owners and admins are told to
 * remove it on the channel. Photo and Marketing reach every shared post that tagged the athlete;
 * Video only one that carried a clip. Audit: ids and a count.
 *
 * The notice can't be lost: the records are marked first, and `notified_at` is set only once
 * notifications took the notice. A failed hand-off throws (the message is redelivered and finds
 * the records still unsent), and the 15-minute job sends whatever is left.
 */
export async function withdrawExternal(
  tenantId: string,
  athleteId: string,
  kind: string,
  dedupeKey: string,
): Promise<number> {
  const hit = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    markConsentWithdrawn(em, athleteId, kind),
  );
  if (hit)
    await recordSystemAudit(tenantId, "Community consent", {
      action: "community_post.external_consent_withdrawn",
      scopePath: "",
      target: { type: "athlete", id: athleteId, label: null, athleteId },
      changes: [
        { field: "publications", after: hit, class: "internal" },
        { field: "consent", after: kind, class: "internal" },
      ],
      reason: "Consent is no longer on file for a post shared to social channels",
      dedupeKey: `community.external-consent:${dedupeKey}`,
    });
  // Also on a redelivery that marked nothing: what an earlier, failed attempt left unsent goes now.
  await sendTakeDownNotices(tenantId, { must: true });
  return hit;
}

/**
 * Consent withdrawn (finding 8): replays of ended live sessions for an audience the athlete
 * belongs to are deleted at the provider. A replay can't be edited, so it goes.
 */
async function dropReplaysShowing(
  tenantId: string,
  athlete: { scopePath: string; teamPaths: readonly string[] },
): Promise<number> {
  const orm = await getOrm();
  // M4: first, in one write, every session the child may be in — running or ended — is marked
  // "no replay". The mark is what every read checks and what the hourly purge retries from, so
  // a stream still running, or a provider delete that fails below, can't leave a replay. (A
  // session not started yet is not marked: going live counts the children without consent then.)
  const rows = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const all = await em.find(LiveRow, {
      state: { $in: ["live", "ended"] },
      replayPurgedAt: null,
    });
    const hit = all.filter((l) => communityAthleteInAudience(athlete, l.scopePath));
    for (const l of hit) l.noReplay = true;
    await em.flush();
    return hit.filter((l) => l.state === "ended");
  });
  let n = 0;
  for (const l of rows) {
    if (!l.replayAssetRef && !l.streamRef) continue;
    // Evidence under child-safety review is never deleted by a job (N1); it has no public replay.
    if (liveEvidenceHeld(l)) continue;
    if (l.streamRef) await videoCleanupProvider()?.deleteStream(l.streamRef);
    else if (l.replayAssetRef) await videoCleanupProvider()?.deleteAsset(l.replayAssetRef);
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE live_sessions SET replay_asset_ref = NULL, replay_until = NULL, replay_purged_at = now()
          WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [fromPublicId("tenant", tenantId), fromPublicId("communityLive", l.id)],
      ),
    );
    n++;
  }
  return n;
}

/**
 * After the posts are held and their posters told (finding I): a provider error deleting a
 * replay never loses the notice or the audit. It is logged; the replay window purge and the
 * next withdrawal or reconciliation try again.
 */
async function dropReplaysSafely(
  tenantId: string,
  athlete: { scopePath: string; teamPaths: readonly string[] },
): Promise<void> {
  try {
    await dropReplaysShowing(tenantId, athlete);
  } catch (e) {
    error("community: replay deletion after consent withdrawal failed", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/** Posts held for withdrawn consent: one audit record (counts) and a notice to each poster. */
async function consentHeld(
  tenantId: string,
  scopePath: string,
  athleteId: string,
  posters: { postId: string; userId: string }[],
  dedupeKey: string,
): Promise<void> {
  await recordSystemAudit(tenantId, "Community photo consent", {
    action: "community_post.held",
    scopePath,
    target: { type: "athlete", id: athleteId, label: null, athleteId },
    changes: [{ field: "posts", after: posters.length, class: "internal" }],
    reason: "Photo consent is no longer on file",
    dedupeKey: `community.consent:${dedupeKey}`,
  });
  await sendNotices(
    posters.map((p) => ({
      kind: "consent_withdrawn" as const,
      recipientUserIds: [p.userId],
      dedupe: `${p.postId}:${dedupeKey}`,
      data: { postId: p.postId },
    })),
    system(tenantId),
  );
}

export const _athleteFacts = new Subscription(athleteUpdated, "community-athlete-facts", {
  handler: async (m) => {
    await onAthleteUpdated(m);
  },
});

// --- people.enrollment-changed: the athlete's teams ---------------------------------------------------

/**
 * An athlete joined or left a team (finding 6): their team nodes decide who can be tagged for a
 * team audience and who counts for a team's go-live check. Same gate as the facts.
 */
export async function onEnrollmentChanged(msg: EnrollmentChangedV1): Promise<void> {
  if (msg.version !== 1) return;
  // F8: only the facts on file change here, so the flag is never asked.
  if (!(await isKnownTenant(msg.tenantId))) return;
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const cur = await em.findOne(AthleteFactRow, { athleteId: msg.athleteId as never });
    if (!cur) {
      await em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
        fromPublicId("tenant", msg.tenantId),
      ]);
      return;
    }
    // Finding F: each enrolment is kept by its id, and an ended one is final. So an "ended"
    // that arrives before its "started" still wins, a redelivery changes nothing, and an athlete
    // enrolled on a team twice stays on it until both end.
    const enrolments = { ...cur.teamEnrolments };
    const known = enrolments[msg.enrollmentId];
    if (msg.kind === "ended") enrolments[msg.enrollmentId] = { path: msg.scopePath, ended: true };
    else if (!known) enrolments[msg.enrollmentId] = { path: msg.scopePath, ended: false };
    cur.teamEnrolments = enrolments;
    cur.teamPaths = [
      ...new Set(
        Object.values(enrolments)
          .filter((e) => !e.ended)
          .map((e) => e.path),
      ),
    ];
    await em.flush();
  });
}

export const _enrolments = new Subscription(enrollmentChanged, "community-athlete-teams", {
  handler: onEnrollmentChanged,
});

// --- safety.consent-changed: the Consent Centre --------------------------------------------------------

/**
 * A Consent Centre answer changed (PR 874 review, finding 1). The latest explicit Photo and
 * community video answers are kept on the athlete's facts; the strictest of people's consent and
 * these wins (`communityMediaConsent`). A Photo "no" holds every published post and story tagging
 * the athlete; a community video "no" (ACA-3163: `community_video`, never the coaching `video`)
 * holds those with a clip. Each poster is told to edit or remove it.
 * The Marketing answer is kept too (CD-22): it holds nothing inside the academy, and a "no" (like
 * a Photo or Video "no") marks every post already shared to social channels for taking down.
 */
export async function onConsentChanged(msg: ConsentChangedV1): Promise<{ held: number }> {
  if (msg.version !== 1 || !CENTRE_KINDS.has(msg.kind)) return { held: 0 };
  // F8: only the facts on file and the academy's own posts change here: the flag is never asked.
  if (!(await isKnownTenant(msg.tenantId))) return { held: 0 };
  // ACA-2584 (D-A): the answer IN FORCE (a lapsed unversioned or legacy photo yes is a no), as
  // people's mirror keeps it and `mediaConsents` answers it; an older event carries only `granted`.
  return applyConsentDecision({ ...msg, granted: msg.inForce ?? msg.granted });
}

/**
 * The Consent Centre answers the community follows: Marketing only for sharing outside (CD-22).
 * ACA-3163 (CTO ruling 2 Dec, FIG-88): clips, live and replays follow `community_video`; the
 * coaching `video` answer (venue cameras, analysis) no longer reaches the community.
 */
const CENTRE_KINDS = new Set(["photo", "community_video", "marketing"]);

/**
 * One Consent Centre answer applied to the facts and the posts (the event and the re-read). Kept
 * only over an answer with smaller (`decisionsThrough`, `resolvedAt`) (consent-order.ts, D-A).
 */
async function applyConsentDecision(msg: {
  tenantId: string;
  athleteId: string;
  kind: string;
  granted: boolean;
  occurredAt: string;
  decisionsThrough?: string | null;
  resolvedAt?: string | null;
  dedupeKey: string;
}): Promise<{ held: number }> {
  const order = centreOrderOf(msg);
  const { at, resolvedAt } = order;
  const posters: { postId: string; userId: string }[] = [];
  let withdrawnFor: { scopePath: string; teamPaths: readonly string[] } | null = null;
  let scopePath = "";
  let applied = false;
  let noFacts = false;
  // A Photo "no" holds every post tagging the athlete; a community video "no" those with a clip.
  const holdTagged = (tagged: readonly Post[]) => {
    for (const p of tagged) {
      if (msg.kind === "community_video" && !p.media.some((m) => m.kind === "video")) continue;
      holdForConsent(p);
      posters.push({ postId: p.id, userId: p.authorUserId as string });
    }
  };
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const cur = await em.findOne(AthleteFactRow, { athleteId: msg.athleteId as never });
    if (!cur) {
      // Facts not copied yet (or deleted at switch-off): the next request's backfill reads the
      // Consent Centre too.
      await em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
        fromPublicId("tenant", msg.tenantId),
      ]);
      noFacts = true;
      // A Photo or Video "no" still holds the child's published posts (review 2026-11-12, L1),
      // as people's withdrawal does: no copy of the facts is needed to know who is tagged.
      if (!msg.granted && msg.kind !== "marketing") {
        holdTagged(
          await em.find(PostRow, {
            state: "published",
            taggedAthleteIds: { $overlap: [msg.athleteId] },
          }),
        );
        await em.flush();
      }
      return;
    }
    scopePath = cur.scopePath;
    if (msg.kind === "photo") {
      const have = { at: cur.ccPhotoAt ?? null, resolvedAt: cur.ccPhotoResolvedAt ?? null };
      if (!centreAnswerNewer(have, order)) return;
      cur.ccPhoto = msg.granted;
      cur.ccPhotoAt = at;
      cur.ccPhotoResolvedAt = resolvedAt;
    } else if (msg.kind === "community_video") {
      const have = {
        at: cur.ccCommunityVideoAt ?? null,
        resolvedAt: cur.ccCommunityVideoResolvedAt ?? null,
      };
      if (!centreAnswerNewer(have, order)) return;
      cur.ccCommunityVideo = msg.granted;
      cur.ccCommunityVideoAt = at;
      cur.ccCommunityVideoResolvedAt = resolvedAt;
    } else {
      // Marketing decides only what may leave the academy: nothing inside it is held.
      const have = { at: cur.ccMarketingAt ?? null, resolvedAt: cur.ccMarketingResolvedAt ?? null };
      if (!centreAnswerNewer(have, order)) return;
      cur.ccMarketing = msg.granted;
      cur.ccMarketingAt = at;
      cur.ccMarketingResolvedAt = resolvedAt;
    }
    applied = true;
    if (!msg.granted && msg.kind !== "marketing") {
      holdTagged(
        await em.find(PostRow, {
          state: "published",
          taggedAthleteIds: { $overlap: [msg.athleteId] },
        }),
      );
      withdrawnFor = { scopePath: cur.scopePath, teamPaths: [...cur.teamPaths] };
    }
    await em.flush();
  });
  if (posters.length)
    await consentHeld(msg.tenantId, scopePath, msg.athleteId, posters, msg.dedupeKey);
  await inTurn([
    async () => {
      // No facts on file (deleted at switch-off): a Photo or Video "no" still deletes the replays
      // of the child's team or branch (CD-19); people says where the child belongs.
      const audience =
        noFacts && !msg.granted && msg.kind !== "marketing"
          ? await audienceFromPeople(msg.tenantId, msg.athleteId, null)
          : withdrawnFor;
      if (audience) await dropReplaysSafely(msg.tenantId, audience);
    },
    async () => {
      // ACA-893: a Consent Centre Photo "no" takes the held posts' photos down in files.
      if ((applied || noFacts) && !msg.granted && msg.kind === "photo")
        await takeDownConsentMedia(msg.tenantId, msg.athleteId);
    },
    async () => {
      // A post already shared to social channels must come down even when no facts are on file.
      if ((applied || noFacts) && !msg.granted)
        await withdrawExternal(msg.tenantId, msg.athleteId, msg.kind, msg.dedupeKey);
    },
  ]);
  return { held: posters.length };
}

export const _consentCentre = new Subscription(consentChanged, "community-consent-centre", {
  handler: async (m) => {
    await onConsentChanged(m);
  },
});

/**
 * The safety net for a lost event (PR 874 re-review, finding A; gate item N8), every 15 minutes:
 * first people's photo consent and status (`people.athleteFacts`, the answer
 * `people.athlete-updated` would have carried), then the Consent Centre's current photo, video and
 * marketing answers (`safety.mediaConsents`: the resolved answer in force, ACA-2584 D-A). Every
 * answer the facts don't already hold is applied exactly as its event would have been, ordered by
 * (`decisionsThrough`, `resolvedAt`), so a withdrawn child's posts come down within one run even if
 * the event never came, and a yes kept from a stale read never outlasts the no that stands.
 */
export async function reconcileConsents(
  tenantId: string,
): Promise<{ applied: number; held: number }> {
  const out = await reconcileAthleteFacts(tenantId);
  const { decisions } = await safety.mediaConsents(system(tenantId));
  const facts = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(AthleteFactRow, {}),
  );
  const by = new Map(facts.map((f) => [f.athleteId as string, f]));
  // Athletes tagged in a post still out on a social channel, read once (usually none).
  let shared: Set<string> | null = null;
  const isShared = async (athleteId: string) => {
    shared ??= await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const rows = await em.find(ExternalPublicationRow, { state: EXTERNAL_OPEN });
      return new Set(rows.flatMap((r) => r.taggedAthleteIds as string[]));
    });
    return shared.has(athleteId);
  };
  for (const d of decisions) {
    if (!CENTRE_KINDS.has(d.kind)) continue;
    const f = by.get(d.athleteId);
    const key = `reconcile:${d.athleteId}:${d.kind}:${d.decisionsThrough}:${d.granted}`;
    if (!f) {
      // No facts (not copied yet, or deleted at switch-off): the backfill reads the Consent
      // Centre itself. A "no" still reaches a post shared to social channels.
      if (!d.granted && (await isShared(d.athleteId)))
        await withdrawExternal(tenantId, d.athleteId, d.kind, key);
      continue;
    }
    const [have, haveAt] =
      d.kind === "photo"
        ? [f.ccPhoto, f.ccPhotoAt]
        : d.kind === "community_video"
          ? [f.ccCommunityVideo, f.ccCommunityVideoAt]
          : [f.ccMarketing, f.ccMarketingAt];
    // The same answer, kept on the same or later decisions: nothing to correct.
    if (haveAt && haveAt >= new Date(d.decisionsThrough) && have === d.granted) continue;
    const r = await applyConsentDecision({
      tenantId,
      athleteId: d.athleteId,
      kind: d.kind,
      granted: d.granted,
      occurredAt: d.at,
      decisionsThrough: d.decisionsThrough,
      resolvedAt: d.resolvedAt,
      dedupeKey: key,
    });
    out.applied++;
    out.held += r.held;
  }
  return out;
}

/**
 * People's side of the re-read (gate item N8): photo consent and status as people answers them
 * now. Only athletes already on file are compared (the backfill copies the rest); an athlete
 * people no longer lists is left alone; a fact changed by an event after the read began wins.
 */
export async function reconcileAthleteFacts(
  tenantId: string,
): Promise<{ applied: number; held: number }> {
  const out = { applied: 0, held: 0 };
  const facts = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(AthleteFactRow, {}),
  );
  // Nothing copied (never on, switched off, not synced yet): nothing to correct, nothing read.
  if (facts.length === 0) return out;
  const by = new Map(facts.map((f) => [f.athleteId as string, f]));
  const readAt = new Date();
  const { athletes } = await people.athleteFacts(system(tenantId));
  for (const x of athletes) {
    const f = by.get(x.athleteId);
    if (!f) continue;
    // Ordered by people's seq, read with the data: an equal or older read changes nothing (and
    // runs no side effect again); a greater one applies in full, a missed grant included. A row
    // with no version yet is only touched when its consent or status differs.
    if (f.sourceSeq != null) {
      if (x.factsSeq <= f.sourceSeq) continue;
    } else if (f.photoConsent === x.photoConsent && f.status === x.status) continue;
    const r = await applyAthleteFacts({
      dedupeKey: `reconcile:athlete:${x.athleteId}:${x.photoConsent}:${x.status}:${readAt.getTime()}`,
      tenantId,
      athleteId: x.athleteId,
      scopePath: x.scopePath,
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      photoConsent: x.photoConsent,
      selfUserId: x.selfUserId,
      status: x.status,
      sourceSeq: x.factsSeq,
      occurredAt: readAt.toISOString(),
    });
    out.applied++;
    out.held += r.held;
  }
  return out;
}

export const reconcileConsentsAll = api(
  { expose: false, method: "POST", path: "/internal/community/consents/reconcile" },
  async (): Promise<{ tenants: number; applied: number }> => {
    const out = { tenants: 0, applied: 0 };
    for (const tenantId of await knownTenants()) {
      // Sharing outside (CD-22): a send nobody answered, a take-down notice that never went.
      // On its own, so a failed consent re-read never delays a take-down notice.
      try {
        await reconcileExternal(tenantId);
      } catch (e) {
        error("community external reconcile failed for a tenant", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
      // M1: a child-safety report whose safeguarding case could not be opened is raised again.
      try {
        await reconcileConcerns(tenantId);
      } catch (e) {
        error("community concern reconcile failed for a tenant", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
      try {
        out.applied += (await reconcileConsents(tenantId)).applied;
        out.tenants++;
      } catch (e) {
        error("community consent reconcile failed for a tenant", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

// --- config.flag-override-changed: the community switched off for an academy ----------------------------

/**
 * Switched off for one academy (gate item 1): the operator set the academy's `community` override
 * to false or removed it, and the academy's own answer, read again without the cache, is now off.
 * Its copy of athlete facts (names, dates of birth, consents, team paths) is deleted; posts,
 * comments, reports, holds and evidence stay. The first request after it is switched back on
 * copies the facts again (`facts_synced_at = NULL`). A failed read of the flag throws, so the
 * message is redelivered rather than read as "off"; a redelivery deletes nothing more.
 */
export async function onFlagOverrideChanged(
  msg: FlagOverrideChangedV1,
): Promise<{ purged: number; liveEnded: number }> {
  const nothing = { purged: 0, liveEnded: 0 };
  if (msg.version !== 1 || msg.layer !== "tenant" || msg.key !== "community" || !msg.subject)
    return nothing;
  if (msg.after !== null && msg.after !== "false") return nothing;
  const tenantId = msg.subject;
  if (!(await isKnownTenant(tenantId))) return nothing;
  // Still on for the academy (another layer, or switched back on since): nothing goes.
  if (await communityOnForAcademy(tenantId, { fresh: true })) return nothing;
  // Members' 30-second answers on this instance go too, so no request copies the facts back.
  forgetTenant(tenantId);
  // F6: nothing keeps running once it is off. Every live stream is ended at the provider (the
  // recording follows the usual rules: evidence under review is kept), and every open stream
  // connection of the academy is closed on every instance; a reconnect is refused by the gate.
  // A failure here throws, so the message is redelivered and it is tried again.
  const running = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(LiveRow, { state: "live" }),
  );
  const liveEnded = await endLiveSessions(tenantId, running);
  await hub.closeTenant(tenantId);
  const purged = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    // The facts lock first (L1 / F7): a copy being made right now finishes before the delete
    // (and is deleted with the rest); one that starts after it reads the flag afresh: off.
    await lockFacts(em, tenantId);
    // Read again, now that the lock is ours: an operator who switched the community back on while the steps above
    // ran must not have the copy deleted under them (it would only be copied again, but nothing needs to go). An
    // unreadable store throws here too: nothing is deleted and the message is redelivered.
    if (await communityOnForAcademy(tenantId, { fresh: true })) return 0;
    await em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
      fromPublicId("tenant", tenantId),
    ]);
    return em.nativeDelete(AthleteFactRow, {});
  });
  if (purged || liveEnded)
    await recordSystemAudit(tenantId, "Community switched off", {
      action: "community_facts.purged",
      scopePath: "",
      target: { type: "settings", id: "flag:community", label: null },
      changes: [
        { field: "athleteFacts", after: purged, class: "internal" },
        { field: "liveSessionsEnded", after: liveEnded, class: "internal" },
      ],
      reason: "The community was switched off for the academy",
      dedupeKey: `community.facts-purged:${tenantId}:${msg.occurredAt}`,
    });
  return { purged, liveEnded };
}

export const _switchedOff = new Subscription(flagOverrideChanged, "community-switched-off", {
  handler: async (m) => {
    await onFlagOverrideChanged(m);
  },
});

// --- iam.grant-changed: a member leaves ------------------------------------------------------------------

/**
 * When a member's last grant in the academy is revoked, their published posts are held unless
 * the academy keeps leavers' posts (`community.keepLeaverPosts`).
 */
export async function onGrantChanged(msg: GrantChangedV1): Promise<{ held: number }> {
  if (msg.version !== 1 || msg.kind !== "revoked") return { held: 0 };
  // Only a member with published posts here is worth asking about (PR 874 review, finding 10):
  // every other revocation, in every academy, costs one local query and no cross-service call.
  if (!(await isKnownTenant(msg.tenantId))) return { held: 0 };
  const posted = await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
    em.count(PostRow, { authorUserId: msg.userId as never, state: "published" }),
  );
  if (posted === 0) return { held: 0 };
  const as = system(msg.tenantId);
  let stillMember = true;
  let keep = false;
  try {
    const root = await tenancy.rootScope(as);
    const holders = await iam.pathHolders({ scopePath: root.path }, as);
    stillMember = holders.holders.some((h) => h.userId === msg.userId);
    const set = await settings.effectiveInternal({ scope: "tenant" }, as);
    keep = communitySettings(
      Object.fromEntries(set.entries.map((e) => [e.key, e.value])),
    ).keepLeaverPosts;
  } catch (e) {
    // Can't tell: leave the posts as they are and let the redelivery try again.
    throw new Error(`community: leaver check failed: ${e instanceof Error ? e.message : e}`, {
      cause: e,
    });
  }
  if (stillMember || keep) return { held: 0 };
  const held = await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const rows = await em.find(PostRow, { authorUserId: msg.userId as never, state: "published" });
    for (const p of rows) {
      p.state = "held";
      p.holdReason = "member_left";
    }
    await em.flush();
    return rows.length;
  });
  if (held)
    await recordSystemAudit(msg.tenantId, "Community leavers", {
      action: "community_post.held",
      scopePath: msg.scopePath,
      target: { type: "user", id: msg.userId, label: null },
      changes: [{ field: "posts", after: held, class: "internal" }],
      reason: "The member left the academy",
      dedupeKey: `community.left:${msg.dedupeKey}`,
    });
  return { held };
}

export const _leavers = new Subscription(grantChanged, "community-leavers", {
  handler: async (m) => {
    await onGrantChanged(m);
  },
});

// --- purges: story expiry, removed media, retention, replays ----------------------------------------------

export interface PurgeResult {
  stories: number;
  media: number;
  posts: number;
  comments: number;
  replays: number;
  /** Live sessions nobody ended, ended by the job. */
  liveEnded: number;
  /** Team items given their sport key (Z3). */
  sportKeys: number;
}

/** Z3: team posts and live sessions without a sport key get their team's (300 per run). */
export async function backfillSportKeys(tenantId: string): Promise<number> {
  const orm = await getOrm();
  const t = fromPublicId("tenant", tenantId);
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ tbl: string; scope_path: string }[]>(
      `SELECT DISTINCT 'posts' AS tbl, scope_path FROM posts
         WHERE tenant_id = ?::uuid AND audience_kind = 'team' AND sport_key IS NULL
       UNION
       SELECT DISTINCT 'live_sessions' AS tbl, scope_path FROM live_sessions
         WHERE tenant_id = ?::uuid AND audience_kind = 'team' AND sport_key IS NULL
       LIMIT 300`,
      [t, t],
    ),
  );
  let n = 0;
  const sportOf = new Map<string, string | null>();
  for (const r of rows) {
    if (!sportOf.has(r.scope_path)) {
      try {
        const node = await tenancy.resolveScopePath({ path: r.scope_path }, system(tenantId));
        sportOf.set(r.scope_path, node.type === "team" ? (node.sportKey ?? null) : null);
      } catch {
        sportOf.set(r.scope_path, null); // the team is gone: nothing to show
      }
    }
    const sport = sportOf.get(r.scope_path);
    if (!sport) continue;
    const table = r.tbl === "posts" ? "posts" : "live_sessions";
    const res = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<{ n: number }[]>(
        `WITH u AS (UPDATE ${table} SET sport_key = ? WHERE tenant_id = ?::uuid
                      AND scope_path = ? AND sport_key IS NULL RETURNING 1)
         SELECT count(*)::int AS n FROM u`,
        [sport, t, r.scope_path],
      ),
    );
    n += res[0]?.n ?? 0;
  }
  return n;
}

/** A stream still "live" this long after it started was abandoned: the job ends it. */
export const STALE_LIVE_HOURS = 12;

const DEPENDENTS = `
  , c AS (DELETE FROM comments WHERE target_type = 'post' AND target_id IN (SELECT id FROM gone)
            AND tenant_id = ?::uuid RETURNING id)
  , r1 AS (DELETE FROM reactions WHERE tenant_id = ?::uuid AND (
             (target_type = 'post' AND target_id IN (SELECT id FROM gone))
             OR (target_type = 'comment' AND target_id IN (SELECT id FROM c))))
  , r2 AS (DELETE FROM reports WHERE tenant_id = ?::uuid AND (
             (target_type = 'post' AND target_id IN (SELECT id FROM gone))
             OR (target_type = 'comment' AND target_id IN (SELECT id FROM c))))
  , m AS (DELETE FROM moderation_actions WHERE tenant_id = ?::uuid AND (
             (target_type = 'post' AND target_id IN (SELECT id FROM gone))
             OR (target_type = 'comment' AND target_id IN (SELECT id FROM c))))
  , v AS (DELETE FROM story_views WHERE tenant_id = ?::uuid AND post_id IN (SELECT id FROM gone))`;

/**
 * End live sessions without their broadcaster: a stream nobody ended (the hourly job), and every
 * running stream when the community is switched off for the academy (F6). The provider stops the
 * broadcast; the recording follows the usual rules — evidence under review is kept (N1), no
 * replay after a consent withdrawal (M4), otherwise the academy's replay window.
 */
export async function endLiveSessions(
  tenantId: string,
  rows: readonly Live[],
  now = new Date(),
): Promise<number> {
  if (rows.length === 0) return 0;
  const orm = await getOrm();
  let n = 0;
  let replayDays = communitySettings({}).replayDays;
  try {
    const set = await settings.effectiveInternal({ scope: "tenant" }, system(tenantId));
    replayDays = communitySettings(
      Object.fromEntries(set.entries.map((e) => [e.key, e.value])),
    ).replayDays;
  } catch {
    // The default window applies; the replay purge still deletes it on time.
  }
  for (const l of rows) {
    const ended = l.streamRef
      ? ((await videoCleanupProvider()?.endStream(l.streamRef)) ?? { replayAssetRef: null })
      : { replayAssetRef: null };
    const held = liveEvidenceHeld(l);
    // No replay after a consent withdrawal during the stream (M4).
    const until = held || l.noReplay ? null : communityReplayUntil(now, replayDays);
    // Evidence under review keeps its recording (N1); otherwise the academy's window applies.
    let purged = false;
    if (!held && !until && l.streamRef) {
      try {
        await videoCleanupProvider()?.deleteStream(l.streamRef);
        purged = true;
      } catch (e) {
        // With `no_replay` the hourly purge deletes it; without, let the job fail and rerun.
        if (!l.noReplay) throw e;
      }
    }
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const row = await em.findOneOrFail(LiveRow, { id: l.id as never });
      row.state = "ended";
      row.endedAt = now;
      row.replayAssetRef = held || until || !purged ? ended.replayAssetRef : null;
      row.replayUntil = until;
      if (!held && !until && purged) row.replayPurgedAt = now;
      await em.flush();
    });
    n++;
  }
  return n;
}

/** One academy's due purges. */
export async function purgeTenant(tenantId: string, now = new Date()): Promise<PurgeResult> {
  const t = fromPublicId("tenant", tenantId);
  const orm = await getOrm();
  const out: PurgeResult = {
    stories: 0,
    media: 0,
    posts: 0,
    comments: 0,
    replays: 0,
    liveEnded: 0,
    sportKeys: 0,
  };

  // 1. Expired stories. One that is evidence — an open report, a child-safety hold or an
  //    escalation (finding 7) — is kept, held, with its media, until a moderator or the
  //    safeguarding lead decides; otherwise its media and row go.
  const expired = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      PostRow,
      { kind: "story", expiresAt: { $lte: now }, retainUntil: null },
      { limit: 500 },
    ),
  );
  for (const s of expired) {
    const kept = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const uuid = fromPublicId("communityPost", s.id);
      const [{ n } = { n: 0 }] = await em.execute<{ n: number }[]>(
        `SELECT (SELECT count(*) FROM reports
                  WHERE tenant_id = ?::uuid AND target_type = 'post' AND target_id = ?::uuid AND state = 'open')::int
              + (SELECT count(*) FROM moderation_actions
                  WHERE tenant_id = ?::uuid AND target_type = 'post' AND target_id = ?::uuid AND action = 'escalate')::int
             AS n`,
        [t, uuid, t, uuid],
      );
      if (n === 0 && s.holdReason !== "child_safety") return false;
      const row = await em.findOneOrFail(PostRow, { id: s.id as never });
      const keep = communityRetention({
        removedAt: now,
        involvesMinor: row.involvesMinor,
        hasOpenReport: true,
      });
      // Held, not removed: it stays in the queue so someone can close it.
      row.state = "held";
      row.holdReason = row.holdReason ?? "reports";
      row.retainUntil = keep.retainUntil;
      row.mediaPurgeAt = keep.mediaPurgeAt;
      await em.flush();
      return true;
    });
    if (kept) continue;
    await dropMedia(tenantId, s);
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `WITH gone AS (DELETE FROM posts WHERE tenant_id = ?::uuid AND id = ?::uuid
                         AND kind = 'story' AND expires_at <= now() AND retain_until IS NULL RETURNING id)
         ${DEPENDENTS}
         SELECT count(*)::int AS n FROM gone`,
        [t, fromPublicId("communityPost", s.id), t, t, t, t, t],
      ),
    );
    out.stories++;
  }

  // 2. Media of removed posts whose media window is over.
  const mediaDue = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      PostRow,
      { state: "removed", mediaPurgeAt: { $lte: now }, mediaPurgedAt: null },
      { limit: 500 },
    ),
  );
  for (const p of mediaDue) {
    await dropMedia(tenantId, p);
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const row = await em.findOneOrFail(PostRow, { id: p.id as never });
      row.media = [];
      row.mediaPurgedAt = now;
      await em.flush();
    });
    out.media++;
  }

  // 2b. Posts held for withdrawn consent whose author did nothing for 29 days (ACA-3163: inside
  //     the signed "deleted within 30 days" even with the job's lag): removed, and the media
  //     deleted now (finding 8).
  const consentDue = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      PostRow,
      {
        state: "held",
        holdReason: "consent_withdrawn",
        mediaPurgeAt: { $lte: now },
        mediaPurgedAt: null,
      },
      { limit: 500 },
    ),
  );
  for (const p of consentDue) {
    await dropMedia(tenantId, p);
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const row = await em.findOneOrFail(PostRow, { id: p.id as never });
      row.state = "removed";
      row.removedAt = now;
      row.removedReason = "Photo consent was withdrawn";
      row.retainUntil = communityRetention({
        removedAt: now,
        involvesMinor: row.involvesMinor,
        hasOpenReport: false,
      }).retainUntil;
      row.media = [];
      row.mediaPurgedAt = now;
      await em.flush();
    });
    out.media++;
  }

  // 3. Records past retention (the delete guard admits only these).
  const pastRetention = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(PostRow, { retainUntil: { $lte: now } }, { limit: 500 }),
  );
  for (const p of pastRetention) if (!p.mediaPurgedAt) await dropMedia(tenantId, p);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [{ n: posts } = { n: 0 }] = await em.execute<{ n: number }[]>(
      `WITH gone AS (DELETE FROM posts WHERE tenant_id = ?::uuid AND retain_until <= now() RETURNING id)
       , c0 AS (UPDATE comments SET retain_until = CASE
                    -- A minor's comment (or one involving a minor) keeps its own 7 years, even
                    -- on an adult-only post that goes at 2 (finding 7).
                    WHEN involves_minor OR author_minor
                      THEN GREATEST(now(), created_at + interval '7 years')
                    ELSE now() END
                  WHERE tenant_id = ?::uuid
                  AND target_type = 'post' AND target_id IN (SELECT id FROM gone)
                  -- never lowered: a removed comment keeps the date it was given
                  AND retain_until IS NULL)
       SELECT count(*)::int AS n FROM gone`,
      [t, t],
    );
    const [{ n: comments } = { n: 0 }] = await em.execute<{ n: number }[]>(
      `WITH gone AS (DELETE FROM comments WHERE tenant_id = ?::uuid AND retain_until <= now() RETURNING id)
       , r1 AS (DELETE FROM reactions WHERE tenant_id = ?::uuid AND target_type = 'comment'
                  AND target_id IN (SELECT id FROM gone))
       , r2 AS (DELETE FROM reports WHERE tenant_id = ?::uuid AND target_type = 'comment'
                  AND target_id IN (SELECT id FROM gone))
       SELECT count(*)::int AS n FROM gone`,
      [t, t, t],
    );
    // What pointed at posts that are gone.
    await em.execute(
      `DELETE FROM reactions x WHERE x.tenant_id = ?::uuid AND x.target_type = 'post'
          AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = x.target_id)`,
      [t],
    );
    await em.execute(
      `DELETE FROM reports x WHERE x.tenant_id = ?::uuid AND x.target_type = 'post'
          AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = x.target_id)`,
      [t],
    );
    await em.execute(
      `DELETE FROM story_views x WHERE x.tenant_id = ?::uuid
          AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = x.post_id)`,
      [t],
    );
    out.posts = posts;
    out.comments = comments;
  });

  // 3b. Clip uploads issued but never posted within a day: the video goes from the provider.
  const unused = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ asset_ref: string }[]>(
      `SELECT asset_ref FROM clip_uploads
        WHERE tenant_id = ?::uuid AND used_at IS NULL AND issued_at <= ?::timestamptz - interval '1 day'
        LIMIT 500`,
      [t, now],
    ),
  );
  for (const u of unused) {
    // The row goes first, and only if still unused (finding G): a post that took the clip in the
    // meantime keeps it.
    const gone = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<{ asset_ref: string }[]>(
        `DELETE FROM clip_uploads WHERE tenant_id = ?::uuid AND asset_ref = ? AND used_at IS NULL
         RETURNING asset_ref`,
        [t, u.asset_ref],
      ),
    );
    if (!gone.length) continue;
    await videoCleanupProvider()?.deleteAsset(u.asset_ref);
    out.media++;
  }
  // Used uploads whose post no longer exists: the record has nothing left to bind.
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `DELETE FROM clip_uploads c WHERE c.tenant_id = ?::uuid AND c.used_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = c.post_id)`,
      [t],
    ),
  );

  // 3c. Team posts and live sessions made before the sport key existed (Z3): the team's sport is
  //     read once per team and written on, so lists show its pictogram. A few hundred a run.
  out.sportKeys = await backfillSportKeys(tenantId);

  // 4. Live sessions nobody ended (finding 8): the stream is ended at the provider.
  const stale = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(LiveRow, {
      state: "live",
      startedAt: { $lte: new Date(now.getTime() - STALE_LIVE_HOURS * 3_600_000) },
    }),
  );
  out.liveEnded += await endLiveSessions(tenantId, stale, now);

  // 5. Live replays past the academy's window: every recording of the stream, and the stream
  //    itself, are deleted at the provider — found by the stream, so a recording the provider
  //    listed late (no replay reference on the row) goes too (finding 8). ACA-3163: with no replay
  //    date, due 29 days after the review closed or the stream ended (`communityMediaDeleteCutoff`),
  //    so the deletion lands inside the signed 30 days; each row is checked again against the
  //    domain rule (`communityReplayDue`) before anything is deleted.
  const replays = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<
      {
        id: string;
        stream_ref: string | null;
        replay_asset_ref: string | null;
        no_replay: boolean;
        replay_until: Date | null;
        ended_at: Date | null;
        review_hold: boolean;
        review_closed_at: Date | null;
      }[]
    >(
      `SELECT id::text AS id, stream_ref, replay_asset_ref, no_replay, replay_until, ended_at,
              review_hold, review_closed_at FROM live_sessions
        WHERE tenant_id = ?::uuid AND state IN ('ended', 'removed') AND replay_purged_at IS NULL
          AND (stream_ref IS NOT NULL OR replay_asset_ref IS NOT NULL)
          -- Evidence under child-safety review waits for the lead (N1).
          AND NOT (review_hold AND review_closed_at IS NULL)
          -- M4: consent withdrawn for a child of the audience: deleted now, retried every run.
          AND (no_replay OR replay_until <= ?
               OR (replay_until IS NULL AND COALESCE(review_closed_at, ended_at) <= ?))`,
      [t, now, communityMediaDeleteCutoff(now)],
    ),
  );
  const asDate = (v: Date | string | null): Date | null => (v === null ? null : new Date(v));
  for (const r of replays) {
    // The domain rule decides (N1 hold kept, M4, the replay date, 29 days): never more than SQL.
    if (
      !communityReplayDue(
        {
          noReplay: r.no_replay === true,
          replayUntil: asDate(r.replay_until),
          endedAt: asDate(r.ended_at),
          reviewHold: r.review_hold === true,
          reviewClosedAt: asDate(r.review_closed_at),
        },
        now,
      )
    )
      continue;
    if (r.stream_ref) await videoCleanupProvider()?.deleteStream(r.stream_ref);
    else if (r.replay_asset_ref) await videoCleanupProvider()?.deleteAsset(r.replay_asset_ref);
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE live_sessions SET replay_asset_ref = NULL, replay_until = NULL,
                replay_purged_at = now()
          WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [t, r.id],
      ),
    );
    out.replays++;
  }

  const total = out.stories + out.media + out.posts + out.comments + out.replays + out.liveEnded;
  if (total)
    await recordSystemAudit(tenantId, "Community retention", {
      action: "community_content.purged",
      scopePath: "",
      target: { type: "community_post", id: "retention", label: null },
      changes: [
        { field: "stories", after: out.stories, class: "internal" },
        { field: "media", after: out.media, class: "internal" },
        { field: "posts", after: out.posts, class: "internal" },
        { field: "comments", after: out.comments, class: "internal" },
        { field: "replays", after: out.replays, class: "internal" },
        { field: "liveEnded", after: out.liveEnded, class: "internal" },
      ],
      dedupeKey: `community.purged:${tenantId}:${now.toISOString().slice(0, 13)}`,
    });
  return out;
}

/** Has this academy ever used the community (a request, or facts copied while it was on)? */
async function isKnownTenant(tenantId: string): Promise<boolean> {
  const orm = await getOrm();
  // guard-queries: global known_tenants, one academy's row
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ n: number }[]>("SELECT count(*)::int AS n FROM known_tenants WHERE tenant_id = ?", [
      fromPublicId("tenant", tenantId),
    ]);
  return (rows[0]?.n ?? 0) > 0;
}

export async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every tenant for the cron
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export const purgeHourly = api(
  { expose: false, method: "POST", path: "/internal/community/purge/hourly" },
  async (): Promise<{ tenants: number; removed: number }> => {
    const out = { tenants: 0, removed: 0 };
    for (const tenantId of await knownTenants()) {
      try {
        const r = await purgeTenant(tenantId);
        out.removed += r.stories + r.media + r.posts + r.comments + r.replays + r.liveEnded;
        out.tenants++;
      } catch (e) {
        error("community purge failed for a tenant", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    }
    return out;
  },
);

// --- identity.account-erased ------------------------------------------------------------------------------

/**
 * Account erasure: in every academy, the member's posts are deleted with their media (a post
 * under an open report, or with a comment under it that is evidence, a minor's or a removed
 * one inside its retention, is kept, anonymised, until its retention ends: review 2026-11-12,
 * B2 and 1d), their comments stay with
 * the author shown as "Deleted user", and their reactions, follows, blocks, story views and
 * rules acceptance are deleted. Their name also leaves the moderation trail, the live sessions
 * they started and the posts they shared outside (the rows stay). Idempotent: a redelivery
 * changes zero rows.
 */
export async function onAccountErased(msg: AccountErasedV1): Promise<{ tenants: number }> {
  if (msg.version !== 1) return { tenants: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  let tenants = 0;
  for (const tenantId of await knownTenants()) {
    const t = fromPublicId("tenant", tenantId);
    // Evidence is anonymised, never deleted (finding 7): a post under an open report, held for
    // child safety or escalated keeps its media too; a removed post still inside its retention
    // keeps its text record and loses its media now.
    //
    // Review 2026-11-12, B2: deleting a post deletes every comment under it, with their reports
    // and moderation trail. So a post is ALSO kept, anonymised, when a comment under it is
    //   - evidence: held, under an open report, or escalated (the post keeps its media: it is the
    //     context of the review, and the item stays in the safeguarding lead's queue); or
    //   - a minor's, or involves a minor, and is still inside its 7 years (CD-19); or
    //   - removed by a moderator (or its author) and still inside its retention date: the
    //     removed text and its moderation trail stay for their 2 years even once the report is
    //     closed (re-review 2026-11-12, 1d).
    // Such a post is taken out of sight (removed, as if its author deleted it: never restored)
    // and given a retention date, so the purge deletes it later and gives each comment its own
    // date (`c0` in `purgeTenant`). Only a post with none of these is deleted now.
    const KEEP = `(
          p.id IN (SELECT target_id FROM reports WHERE tenant_id = p.tenant_id
                  AND target_type = 'post' AND state = 'open')
       OR p.id IN (SELECT target_id FROM moderation_actions WHERE tenant_id = p.tenant_id
                  AND target_type = 'post' AND action = 'escalate')
       OR COALESCE(p.hold_reason, '') = 'child_safety')`;
    const COMMENT_EVIDENCE = `EXISTS (SELECT 1 FROM comments cm
          WHERE cm.tenant_id = p.tenant_id AND cm.target_type = 'post' AND cm.target_id = p.id
            AND (cm.state = 'held'
              OR cm.id IN (SELECT target_id FROM reports WHERE tenant_id = p.tenant_id
                            AND target_type = 'comment' AND state = 'open')
              OR cm.id IN (SELECT target_id FROM moderation_actions WHERE tenant_id = p.tenant_id
                            AND target_type = 'comment' AND action = 'escalate')))`;
    const MINOR_COMMENTS = `EXISTS (SELECT 1 FROM comments cm
          WHERE cm.tenant_id = p.tenant_id AND cm.target_type = 'post' AND cm.target_id = p.id
            AND (cm.author_minor OR cm.involves_minor)
            AND COALESCE(cm.retain_until, cm.created_at + interval '7 years') > now())`;
    const RETAINED_COMMENTS = `EXISTS (SELECT 1 FROM comments cm
          WHERE cm.tenant_id = p.tenant_id AND cm.target_type = 'post' AND cm.target_id = p.id
            AND cm.retain_until IS NOT NULL AND cm.retain_until > now())`;
    const mine = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<
        {
          id: string;
          evidence: boolean;
          in_retention: boolean;
          comment_evidence: boolean;
          minor_comments: boolean;
          retained_comments: boolean;
        }[]
      >(
        `SELECT p.id::text AS id, ${KEEP} AS evidence,
                (p.state = 'removed' AND COALESCE(p.retain_until > now(), false)) AS in_retention,
                ${COMMENT_EVIDENCE} AS comment_evidence, ${MINOR_COMMENTS} AS minor_comments,
                ${RETAINED_COMMENTS} AS retained_comments
           FROM posts p WHERE p.tenant_id = ?::uuid AND p.author_user_id = ?::uuid`,
        [t, u],
      ),
    );
    const posts = mine.length
      ? await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.find(PostRow, { authorUserId: msg.userId as never }),
        )
      : [];
    // Kept as a row; kept with its media; taken out of sight now; kept 7 years, not 2.
    const keepRows = mine.filter(
      (m) =>
        m.evidence ||
        m.in_retention ||
        m.comment_evidence ||
        m.minor_comments ||
        m.retained_comments,
    );
    const keepMedia = mine.filter((m) => m.evidence || m.comment_evidence).map((m) => m.id);
    const hide = mine
      .filter(
        (m) =>
          !m.evidence &&
          !m.in_retention &&
          (m.comment_evidence || m.minor_comments || m.retained_comments),
      )
      .map((m) => m.id);
    const minorYears = mine.filter((m) => m.minor_comments).map((m) => m.id);
    const evidence = new Set(keepMedia.map((id) => toPublicId("communityPost", id)));
    for (const p of posts)
      if (!p.mediaPurgedAt && !evidence.has(p.id)) await dropMedia(tenantId, p);
    // Clips this member uploaded but never posted: deleted at the provider before the rows go
    // (finding G).
    const unposted = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<{ asset_ref: string }[]>(
        `SELECT asset_ref FROM clip_uploads
          WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND used_at IS NULL`,
        [t, u],
      ),
    );
    for (const x of unposted) await videoCleanupProvider()?.deleteAsset(x.asset_ref);
    const touched = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      await em.execute("select set_config('app.erasing', 'on', true)");
      const [{ n: kept } = { n: 0 }] = await em.execute<{ n: number }[]>(
        `WITH k AS (UPDATE posts SET author_name = 'Deleted user',
                      media = CASE WHEN id = ANY(?::uuid[]) THEN media ELSE '[]'::jsonb END,
                      media_purged_at = CASE WHEN id = ANY(?::uuid[]) THEN media_purged_at
                                             ELSE COALESCE(media_purged_at, now()) END,
                      state = CASE WHEN id = ANY(?::uuid[]) THEN 'removed' ELSE state END,
                      removed_at = CASE WHEN id = ANY(?::uuid[])
                                        THEN COALESCE(removed_at, now()) ELSE removed_at END,
                      removed_by = CASE WHEN id = ANY(?::uuid[])
                                        THEN COALESCE(removed_by, author_user_id) ELSE removed_by END,
                      retain_until = CASE WHEN id = ANY(?::uuid[]) THEN COALESCE(retain_until,
                                            now() + CASE WHEN involves_minor OR id = ANY(?::uuid[])
                                                         THEN interval '7 years'
                                                         ELSE interval '2 years' END)
                                          ELSE retain_until END
                      WHERE tenant_id = ?::uuid AND author_user_id = ?::uuid
                        AND author_name <> 'Deleted user'
                        AND id = ANY(?::uuid[]) RETURNING id)
         SELECT count(*)::int AS n FROM k`,
        [
          pgArrayLiteral(keepMedia),
          pgArrayLiteral(keepMedia),
          pgArrayLiteral(hide),
          pgArrayLiteral(hide),
          pgArrayLiteral(hide),
          pgArrayLiteral(hide),
          pgArrayLiteral(minorYears),
          t,
          u,
          pgArrayLiteral(keepRows.map((m) => m.id)),
        ],
      );
      const [{ n: deletedPosts } = { n: 0 }] = await em.execute<{ n: number }[]>(
        `WITH gone AS (DELETE FROM posts WHERE tenant_id = ?::uuid AND author_user_id = ?::uuid
                         AND NOT (id = ANY(?::uuid[]))
                         RETURNING id)
         ${DEPENDENTS}
         SELECT count(*)::int AS n FROM gone`,
        [t, u, pgArrayLiteral(keepRows.map((m) => m.id)), t, t, t, t, t],
      );
      const [{ n: comments } = { n: 0 }] = await em.execute<{ n: number }[]>(
        `WITH a AS (UPDATE comments SET author_name = 'Deleted user'
                      WHERE tenant_id = ?::uuid AND author_user_id = ?::uuid
                        AND author_name <> 'Deleted user' RETURNING id)
         SELECT count(*)::int AS n FROM a`,
        [t, u],
      );
      let rest = 0;
      for (const sql of [
        "DELETE FROM reactions WHERE tenant_id = ?::uuid AND user_id = ?::uuid",
        "DELETE FROM follows WHERE tenant_id = ?::uuid AND user_id = ?::uuid",
        "DELETE FROM story_views WHERE tenant_id = ?::uuid AND user_id = ?::uuid",
        "DELETE FROM rules_acceptances WHERE tenant_id = ?::uuid AND user_id = ?::uuid",
        "DELETE FROM clip_uploads WHERE tenant_id = ?::uuid AND user_id = ?::uuid",
        // Who shared a post to social channels: the record stays, the name goes (CD-22).
        `UPDATE external_publications SET published_by_name = 'Deleted user'
          WHERE tenant_id = ?::uuid AND published_by = ?::uuid AND published_by_name <> 'Deleted user'`,
        // The moderation trail and the live sessions they started: kept, the name goes (L2).
        `UPDATE moderation_actions SET actor_name = 'Deleted user'
          WHERE tenant_id = ?::uuid AND actor_user_id = ?::uuid AND actor_name <> 'Deleted user'`,
        `UPDATE live_sessions SET started_by_name = 'Deleted user'
          WHERE tenant_id = ?::uuid AND started_by = ?::uuid AND started_by_name <> 'Deleted user'`,
        "DELETE FROM blocks WHERE tenant_id = ?::uuid AND (user_id = ?::uuid OR blocked_user_id = ?::uuid)",
      ]) {
        const r = await em.execute<{ n: number }[]>(
          `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
          sql.includes("blocked_user_id") ? [t, u, u] : [t, u],
        );
        rest += r[0]?.n ?? 0;
      }
      return { kept, posts: deletedPosts, comments, rest };
    });
    if (touched.kept + touched.posts + touched.comments + touched.rest > 0) {
      tenants++;
      await recordSystemAudit(tenantId, "Account erasure", {
        action: "community_member.erased",
        scopePath: "",
        target: { type: "user", id: msg.userId, label: null },
        changes: [
          { field: "postsDeleted", after: touched.posts, class: "internal" },
          { field: "postsAnonymised", after: touched.kept, class: "internal" },
          { field: "commentsAnonymised", after: touched.comments, class: "internal" },
          { field: "otherRows", after: touched.rest, class: "internal" },
        ],
        dedupeKey: `community.erased:${tenantId}:${msg.userId}`,
      });
    }
  }
  return { tenants };
}

export const _accountErasure = new Subscription(accountErased, "community-account-erasure", {
  handler: async (m) => {
    await alertOnLastAttempt("community-account-erasure", m.userId, () => onAccountErased(m));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});

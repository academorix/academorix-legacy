import { communitySettings, communityRetention } from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files, iam, settings, tenancy } from "~encore/clients";

import {
  athleteUpdated,
  enrollmentChanged,
  type AthleteUpdatedV1,
  type EnrollmentChangedV1,
} from "../../academy/people/events";
import { authAs } from "../../lib/synthetic-auth";
import { grantChanged, type GrantChangedV1 } from "../../platform/iam/events";
import { consentChanged, type ConsentChangedV1 } from "../../care/safety/events";
import { accountErased, type AccountErasedV1 } from "../../platform/identity/events";
import { recordSystemAudit } from "./audit-publish";
import { AthleteFactRow, PostRow, type Post } from "./entities";
import { communityOnForAcademy } from "./gate";
import { sendNotices } from "./notify";
import { getOrm } from "./orm";
import { MEDIA_PURPOSE } from "./views";
import { videoProvider } from "./video/registry";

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
  const provider = videoProvider();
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
  const on = await communityOnForAcademy(msg.tenantId);
  // Off and never used: no copy of any child's facts (PR 874 review, finding 10). Off but used
  // before: existing facts still follow consent so held posts stay held when it comes back on.
  if (!on && !(await isKnownTenant(msg.tenantId))) return { held: 0 };
  const posters: { postId: string; userId: string }[] = [];
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const tenant = fromPublicId("tenant", msg.tenantId);
    if (on)
      await em.execute(
        "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
        [tenant],
      );
    const at = new Date(msg.occurredAt);
    const cur = await em.findOne(AthleteFactRow, { athleteId: msg.athleteId as never });
    // An older message redelivered after a newer one changes nothing.
    if (cur && cur.updatedAt > at) return;
    if (!on && !cur) {
      // A new athlete while off: not copied; the first request after it is back on syncs them.
      await em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
        tenant,
      ]);
      return;
    }
    const facts = {
      scopePath: msg.scopePath,
      firstName: msg.firstName,
      lastName: msg.lastName,
      dateOfBirth: msg.dateOfBirth,
      photoConsent: msg.photoConsent,
      selfUserId: msg.selfUserId as never,
      status: msg.status,
      updatedAt: at,
    };
    if (cur) Object.assign(cur, facts);
    else {
      em.create(AthleteFactRow, {
        athleteId: msg.athleteId as never,
        tenantId: msg.tenantId as never,
        ...facts,
        teamPaths: [],
      });
    }
    if (!msg.photoConsent) {
      const tagged = await em.find(PostRow, {
        state: "published",
        taggedAthleteIds: { $overlap: [msg.athleteId] },
      });
      for (const p of tagged) {
        p.state = "held";
        p.holdReason = "consent_withdrawn";
        posters.push({ postId: p.id, userId: p.authorUserId as string });
      }
    }
    await em.flush();
  });
  if (posters.length)
    await consentHeld(msg.tenantId, msg.scopePath, msg.athleteId, posters, msg.dedupeKey);
  return { held: posters.length };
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
  const on = await communityOnForAcademy(msg.tenantId);
  if (!on && !(await isKnownTenant(msg.tenantId))) return;
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const cur = await em.findOne(AthleteFactRow, { athleteId: msg.athleteId as never });
    if (!cur) {
      await em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
        fromPublicId("tenant", msg.tenantId),
      ]);
      return;
    }
    const paths = new Set(cur.teamPaths);
    if (msg.kind === "started") paths.add(msg.scopePath);
    else paths.delete(msg.scopePath);
    cur.teamPaths = [...paths];
    await em.flush();
  });
}

export const _enrolments = new Subscription(enrollmentChanged, "community-athlete-teams", {
  handler: onEnrollmentChanged,
});

// --- safety.consent-changed: the Consent Centre --------------------------------------------------------

/**
 * A Consent Centre answer changed (PR 874 review, finding 1). The latest explicit Photo and
 * Video answers are kept on the athlete's facts; the strictest of people's consent and these
 * wins (`communityMediaConsent`). A Photo "no" holds every published post and story tagging the
 * athlete; a Video "no" holds those with a clip. Each poster is told to edit or remove it.
 */
export async function onConsentChanged(msg: ConsentChangedV1): Promise<{ held: number }> {
  if (msg.version !== 1 || (msg.kind !== "photo" && msg.kind !== "video")) return { held: 0 };
  const on = await communityOnForAcademy(msg.tenantId);
  if (!on && !(await isKnownTenant(msg.tenantId))) return { held: 0 };
  const at = new Date(msg.occurredAt);
  const posters: { postId: string; userId: string }[] = [];
  let scopePath = "";
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const cur = await em.findOne(AthleteFactRow, { athleteId: msg.athleteId as never });
    if (!cur) {
      // Facts not copied yet: the next request's backfill reads the Consent Centre too.
      await em.execute("UPDATE known_tenants SET facts_synced_at = NULL WHERE tenant_id = ?", [
        fromPublicId("tenant", msg.tenantId),
      ]);
      return;
    }
    scopePath = cur.scopePath;
    if (msg.kind === "photo") {
      if (cur.ccPhotoAt && cur.ccPhotoAt > at) return;
      cur.ccPhoto = msg.granted;
      cur.ccPhotoAt = at;
    } else {
      if (cur.ccVideoAt && cur.ccVideoAt > at) return;
      cur.ccVideo = msg.granted;
      cur.ccVideoAt = at;
    }
    if (!msg.granted) {
      const tagged = await em.find(PostRow, {
        state: "published",
        taggedAthleteIds: { $overlap: [msg.athleteId] },
      });
      for (const p of tagged) {
        if (msg.kind === "video" && !p.media.some((m) => m.kind === "video")) continue;
        p.state = "held";
        p.holdReason = "consent_withdrawn";
        posters.push({ postId: p.id, userId: p.authorUserId as string });
      }
    }
    await em.flush();
  });
  if (posters.length)
    await consentHeld(msg.tenantId, scopePath, msg.athleteId, posters, msg.dedupeKey);
  return { held: posters.length };
}

export const _consentCentre = new Subscription(consentChanged, "community-consent-centre", {
  handler: async (m) => {
    await onConsentChanged(m);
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
    throw new Error(`community: leaver check failed: ${e instanceof Error ? e.message : e}`);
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
}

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

/** One academy's due purges. */
export async function purgeTenant(tenantId: string, now = new Date()): Promise<PurgeResult> {
  const t = fromPublicId("tenant", tenantId);
  const orm = await getOrm();
  const out: PurgeResult = { stories: 0, media: 0, posts: 0, comments: 0, replays: 0 };

  // 1. Expired stories. With an open report the story becomes a removed item (kept as
  //    evidence); otherwise its media and row go.
  const expired = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      PostRow,
      { kind: "story", expiresAt: { $lte: now }, retainUntil: null },
      { limit: 500 },
    ),
  );
  for (const s of expired) {
    const kept = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const [{ n } = { n: 0 }] = await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM reports
          WHERE tenant_id = ?::uuid AND target_type = 'post' AND target_id = ?::uuid AND state = 'open'`,
        [t, fromPublicId("communityPost", s.id)],
      );
      if (n === 0) return false;
      const row = await em.findOneOrFail(PostRow, { id: s.id as never });
      const keep = communityRetention({
        removedAt: now,
        involvesMinor: row.involvesMinor,
        hasOpenReport: true,
      });
      row.state = "removed";
      row.removedAt = now;
      row.removedReason = "Expired while under review";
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

  // 3. Records past retention (the delete guard admits only these).
  const pastRetention = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(PostRow, { retainUntil: { $lte: now } }, { limit: 500 }),
  );
  for (const p of pastRetention) if (!p.mediaPurgedAt) await dropMedia(tenantId, p);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const [{ n: posts } = { n: 0 }] = await em.execute<{ n: number }[]>(
      `WITH gone AS (DELETE FROM posts WHERE tenant_id = ?::uuid AND retain_until <= now() RETURNING id)
       , c0 AS (UPDATE comments SET retain_until = now() WHERE tenant_id = ?::uuid
                  AND target_type = 'post' AND target_id IN (SELECT id FROM gone)
                  AND (retain_until IS NULL OR retain_until > now()))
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
    await videoProvider()?.deleteAsset(u.asset_ref);
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute("DELETE FROM clip_uploads WHERE tenant_id = ?::uuid AND asset_ref = ?", [
        t,
        u.asset_ref,
      ]),
    );
    out.media++;
  }

  // 4. Live replays past the academy's window: every recording of the stream, and the stream
  //    itself, are deleted at the provider.
  const replays = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<{ id: string; stream_ref: string | null; replay_asset_ref: string }[]>(
      `SELECT id::text AS id, stream_ref, replay_asset_ref FROM live_sessions
        WHERE tenant_id = ?::uuid AND replay_asset_ref IS NOT NULL AND replay_until <= ?`,
      [t, now],
    ),
  );
  for (const r of replays) {
    if (r.stream_ref) await videoProvider()?.deleteStream(r.stream_ref);
    else await videoProvider()?.deleteAsset(r.replay_asset_ref);
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE live_sessions SET replay_asset_ref = NULL, replay_purged_at = now()
          WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [t, r.id],
      ),
    );
    out.replays++;
  }

  const total = out.stories + out.media + out.posts + out.comments + out.replays;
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

async function knownTenants(): Promise<string[]> {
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
        out.removed += r.stories + r.media + r.posts + r.comments + r.replays;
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

export const _purge = new CronJob("community-purge", {
  title: "Community: expire stories, drop removed media, purge past retention, delete old replays",
  schedule: "10 * * * *",
  endpoint: purgeHourly,
});

// --- identity.account-erased ------------------------------------------------------------------------------

/**
 * Account erasure: in every academy, the member's posts are deleted with their media (a post
 * under an open report is kept, anonymised, until its retention ends), their comments stay with
 * the author shown as "Deleted user", and their reactions, follows, blocks, story views and
 * rules acceptance are deleted. Idempotent: a redelivery changes zero rows.
 */
export async function onAccountErased(msg: AccountErasedV1): Promise<{ tenants: number }> {
  if (msg.version !== 1) return { tenants: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  let tenants = 0;
  for (const tenantId of await knownTenants()) {
    const t = fromPublicId("tenant", tenantId);
    const mine = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.find(PostRow, { authorUserId: msg.userId as never }),
    );
    for (const p of mine) if (!p.mediaPurgedAt) await dropMedia(tenantId, p);
    const touched = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      await em.execute("select set_config('app.erasing', 'on', true)");
      const [{ n: kept } = { n: 0 }] = await em.execute<{ n: number }[]>(
        `WITH k AS (UPDATE posts SET author_name = 'Deleted user', media = '[]', media_purged_at = now()
                      WHERE tenant_id = ?::uuid AND author_user_id = ?::uuid
                        AND id IN (SELECT target_id FROM reports WHERE tenant_id = ?::uuid
                                    AND target_type = 'post' AND state = 'open') RETURNING id)
         SELECT count(*)::int AS n FROM k`,
        [t, u, t],
      );
      const [{ n: posts } = { n: 0 }] = await em.execute<{ n: number }[]>(
        `WITH gone AS (DELETE FROM posts WHERE tenant_id = ?::uuid AND author_user_id = ?::uuid
                         AND id NOT IN (SELECT target_id FROM reports WHERE tenant_id = ?::uuid
                                         AND target_type = 'post' AND state = 'open') RETURNING id)
         ${DEPENDENTS}
         SELECT count(*)::int AS n FROM gone`,
        [t, u, t, t, t, t, t, t],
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
        "DELETE FROM blocks WHERE tenant_id = ?::uuid AND (user_id = ?::uuid OR blocked_user_id = ?::uuid)",
      ]) {
        const r = await em.execute<{ n: number }[]>(
          `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
          sql.includes("blocked_user_id") ? [t, u, u] : [t, u],
        );
        rest += r[0]?.n ?? 0;
      }
      return { kept, posts, comments, rest };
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
    await onAccountErased(m);
  },
});

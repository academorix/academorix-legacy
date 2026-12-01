import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { idem } from "#lib/testing";
import type {
  TenantErasureHandledV1,
  TenantErasureRequestedV1,
} from "../../../../../../../platform/identity/tenancy/src/infra/topics";
import { TENANT_TABLES } from "../../../database/entities/entities";
import { eraseCommunityTenant, onTenantErasure } from "../listeners/erasure.listener";
import { onAccountErased } from "../../data_lifecycle/actions/lifecycle.action";
import { getOrm } from "../../../database/orm";
import {
  acceptRules,
  communityWorld,
  post,
  setSetting,
  type CommunityWorld,
} from "../../../__tests__/test-world";
import { fakeVideo } from "../../live/services/registry.service";

/*
 * Erasure. Academy erasure (`due`) hard-deletes this academy's rows and only them — the
 * keep-guard admits the erasure path whatever `retain_until` says. Account erasure deletes the
 * member's posts, anonymises their comments and deletes their reactions, follows and blocks, in
 * every academy; a redelivery of either is a no-op.
 */

let A: CommunityWorld;
let B: CommunityWorld;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

/** Rows per tenant table. post_versions is read only under the oversight setting (S4). */
const counts = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    await em.execute("select set_config('app.community_oversight', 'on', true)");
    const out: Record<string, number> = {};
    for (const t of TENANT_TABLES)
      out[t] = (await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]!.n;
    return out;
  });
const rows = async (tenantId: string) =>
  Object.values(await counts(tenantId)).reduce((a, b) => a + b, 0);

beforeAll(async () => {
  A = await communityWorld("cmerasea");
  B = await communityWorld("cmeraseb");
  for (const w of [A, B]) {
    const p = await post(w.headCoach, w.u10.path, { body: "Kept until erased" });
    await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Lovely" },
      { authData: w.guardian },
    );
    await community.setReaction(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, emoji: "👏" },
      { authData: w.guardian },
    );
    // An edit leaves a version (DSL-only, behind the oversight policy).
    await community.updatePost(
      { idempotencyKey: idem(), postId: p.id, body: "Kept until erased (edited)" },
      { authData: w.headCoach },
    );
    // A removed post sits far inside its retention: only erasure may delete it.
    const gone = await post(w.headCoach, w.u10.path, { body: "Removed" });
    await community.deletePost(
      { idempotencyKey: idem(), postId: gone.id },
      { authData: w.headCoach },
    );
  }
});

describe("community account erasure", () => {
  it("deletes the member's posts, anonymises their comments, drops their reactions", async () => {
    const mine = await post(A.coach, A.u10.path, { body: "The coach's post" });
    const onOther = await post(A.headCoach, A.u10.path, { body: "Head coach's post" });
    await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: onOther.id, body: "From the coach" },
      { authData: A.coach },
    );
    await community.setReaction(
      { idempotencyKey: idem(), targetType: "post", targetId: onOther.id, emoji: "🔥" },
      { authData: A.coach },
    );
    await community.setFollow(
      { idempotencyKey: idem(), scopePath: A.u10.path, on: true },
      { authData: A.coach },
    );
    const r = await onAccountErased({ version: 1, userId: A.coach.userID });
    expect(r.tenants).toBe(1);
    const feed = await community.communityFeed({}, { authData: A.owner });
    expect(feed.items.map((p) => p.id)).not.toContain(mine.id);
    const kept = await community.communityComments(
      { targetType: "post", targetId: onOther.id },
      { authData: A.owner },
    );
    expect(kept.comments.map((c) => c.author.name)).toEqual(["Deleted user"]);
    const after = await community.communityPost({ postId: onOther.id }, { authData: A.owner });
    expect(after.reactions).toEqual([]);
    // Redelivery: nothing left to change.
    expect((await onAccountErased({ version: 1, userId: A.coach.userID })).tenants).toBe(0);
    // Someone who never used the community touches nothing.
    expect((await onAccountErased({ version: 1, userId: newPublicId("user") })).tenants).toBe(0);
  });
});

/*
 * Review 2026-11-12, B2: deleting a post deletes the comments under it. Account erasure therefore
 * keeps, anonymised and out of sight, a post with a comment that is evidence (held, reported,
 * escalated) or a minor's comment inside its 7 years (CD-19).
 */
describe("account erasure keeps evidence and minors' comments (B2)", () => {
  const sql = async <T>(tenantId: string, q: string, params: unknown[] = []) =>
    withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.execute<T[]>(q, params));
  const postRow = async (id: string) =>
    (
      await sql<{
        state: string;
        author_name: string;
        years: number | null;
        removed_by_author: boolean;
      }>(
        A.tenantId,
        `SELECT state, author_name, removed_by = author_user_id AS removed_by_author,
                round(extract(epoch FROM retain_until - now()) / 31557600)::int AS years
           FROM posts WHERE id = ?::uuid`,
        [fromPublicId("communityPost", id)],
      )
    )[0];
  const commentCount = async (postId: string) =>
    (
      await sql<{ n: number }>(
        A.tenantId,
        "SELECT count(*)::int AS n FROM comments WHERE target_type = 'post' AND target_id = ?::uuid",
        [fromPublicId("communityPost", postId)],
      )
    )[0]!.n;

  it("a comment held for a child-safety report survives its author's erasure, with the report and the queue item", async () => {
    const p = await post(A.headCoach, A.u10.path, { body: "The head coach's own post" });
    const reply = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "A reply to a child" },
      { authData: A.headCoach },
    );
    await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "A parent's comment" },
      { authData: A.guardian },
    );
    await community.reportContent(
      {
        idempotencyKey: idem(),
        targetType: "comment",
        targetId: reply.id,
        reason: "child_safety",
      },
      { authData: A.guardian },
    );
    expect((await onAccountErased({ version: 1, userId: A.headCoach.userID })).tenants).toBe(1);

    // The post is kept, anonymised and out of sight; nothing under it was deleted.
    const row = await postRow(p.id);
    expect(row).toMatchObject({
      state: "removed",
      author_name: "Deleted user",
      removed_by_author: true,
    });
    expect(row!.years).toBeGreaterThanOrEqual(2);
    expect(await commentCount(p.id)).toBe(2);
    expect(
      (
        await sql<{ n: number }>(
          A.tenantId,
          "SELECT count(*)::int AS n FROM reports WHERE target_type = 'comment' AND target_id = ?::uuid AND state = 'open'",
          [fromPublicId("communityComment", reply.id)],
        )
      )[0]!.n,
    ).toBe(1);
    // Still the safeguarding lead's to decide.
    const queue = await community.moderationQueue({ authData: A.dsl });
    const item = queue.items.find((i) => i.targetId === reply.id);
    expect(item?.author.name).toBe("Deleted user");
    // No member finds the post any more.
    const feed = await community.communityFeed({}, { authData: A.owner });
    expect(feed.items.map((x) => x.id)).not.toContain(p.id);
    // Redelivery changes nothing.
    expect((await onAccountErased({ version: 1, userId: A.headCoach.userID })).tenants).toBe(0);
    expect(await commentCount(p.id)).toBe(2);
  });

  it("a minor's comment keeps its 7 years when the post's author is erased", async () => {
    await setSetting(A, "community.minors.comments", true);
    await setSetting(A, "community.minors.holdForApproval", false);
    const p = await post(A.admin, A.rootPath, { body: "An admin's post, no minor in it" });
    const fromTeen = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Great session" },
      { authData: A.teen },
    );
    expect(fromTeen.state).toBe("published");
    const plain = await post(A.admin, A.rootPath, { body: "An admin's post, an adult's comment" });
    await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: plain.id, body: "Thanks" },
      { authData: A.guardian },
    );
    expect((await onAccountErased({ version: 1, userId: A.admin.userID })).tenants).toBe(1);

    const row = await postRow(p.id);
    expect(row).toMatchObject({ state: "removed", author_name: "Deleted user" });
    expect(row!.years).toBe(7);
    expect(await commentCount(p.id)).toBe(1);
    // A post with nothing to keep under it is still deleted, with its comments.
    expect(await postRow(plain.id)).toBeUndefined();
    expect(await commentCount(plain.id)).toBe(0);
  });

  // Re-review 2026-11-12, 1d: an adult's comment a moderator removed keeps its 2 years (and its
  // moderation trail) after the report is closed, so the post above it is kept too.
  it("a removed adult comment inside its retention keeps the post when its author is erased", async () => {
    const p = await post(A.owner, A.rootPath, { body: "The owner's post" });
    const c = await community.addComment(
      { idempotencyKey: idem(), targetType: "post", targetId: p.id, body: "Buy my boots" },
      { authData: A.guardian },
    );
    await community.reportContent(
      { idempotencyKey: idem(), targetType: "comment", targetId: c.id, reason: "spam" },
      { authData: A.otherGuardian },
    );
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "comment",
        targetId: c.id,
        action: "remove",
        reason: "Off topic",
      },
      { authData: A.owner },
    );
    const commentId = fromPublicId("communityComment", c.id);
    const facts = async () =>
      (
        await sql<{
          state: string;
          minor: boolean;
          retained: boolean;
          open_reports: number;
          actions: number;
        }>(
          A.tenantId,
          `SELECT cm.state, (cm.author_minor OR cm.involves_minor) AS minor,
                  cm.retain_until > now() AS retained,
                  (SELECT count(*)::int FROM reports WHERE target_type = 'comment'
                     AND target_id = cm.id AND state = 'open') AS open_reports,
                  (SELECT count(*)::int FROM moderation_actions WHERE target_type = 'comment'
                     AND target_id = cm.id) AS actions
             FROM comments cm WHERE cm.id = ?::uuid`,
          [commentId],
        )
      )[0];
    // Not evidence any more, not a minor's: only its retention date keeps it.
    const before = await facts();
    expect(before).toMatchObject({
      state: "removed",
      minor: false,
      retained: true,
      open_reports: 0,
    });
    expect(before!.actions).toBeGreaterThan(0);

    expect((await onAccountErased({ version: 1, userId: A.owner.userID })).tenants).toBe(1);

    const row = await postRow(p.id);
    expect(row).toMatchObject({ state: "removed", author_name: "Deleted user" });
    expect(row!.years).toBe(2);
    expect(await facts()).toEqual(before);
  });
});

/*
 * Review 2026-11-12, L2: the moderation trail and the live sessions keep their rows, but the
 * erased member's name leaves them.
 */
describe("account erasure anonymises the moderation trail and live sessions (L2)", () => {
  it("a moderator's and a broadcaster's name goes; the rows stay", async () => {
    const p = await post(B.coach, B.u10.path, { body: "Removed by the owner" });
    await community.decideModeration(
      {
        idempotencyKey: idem(),
        targetType: "post",
        targetId: p.id,
        action: "remove",
        reason: "Off topic",
      },
      { authData: B.owner },
    );
    const live = await community.startLiveSession(
      {
        idempotencyKey: idem(),
        scopePath: B.u10.path,
        title: "Started by the owner",
        cameraExcludesConfirmed: true,
      },
      { authData: B.owner },
    );
    await community.endLiveSession(
      { idempotencyKey: idem(), liveId: live.id },
      { authData: B.owner },
    );
    const names = async () =>
      withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => ({
        actions: await em.execute<{ actor_name: string }[]>(
          "SELECT actor_name FROM moderation_actions WHERE target_id = ?::uuid",
          [fromPublicId("communityPost", p.id)],
        ),
        lives: await em.execute<{ started_by_name: string }[]>(
          "SELECT started_by_name FROM live_sessions WHERE id = ?::uuid",
          [fromPublicId("communityLive", live.id)],
        ),
      }));
    const before = await names();
    expect(before.actions.length).toBeGreaterThan(0);
    expect(before.actions.every((x) => x.actor_name !== "Deleted user")).toBe(true);
    expect(before.lives[0]?.started_by_name).not.toBe("Deleted user");

    await onAccountErased({ version: 1, userId: B.owner.userID });
    const after = await names();
    expect(after.actions).toHaveLength(before.actions.length);
    expect(after.actions.every((x) => x.actor_name === "Deleted user")).toBe(true);
    expect(after.lives).toEqual([{ started_by_name: "Deleted user" }]);
  });
});

describe("community tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    const before = await rows(A.tenantId);
    await onTenantErasure(msg(A.tenantId, "requested"));
    await onTenantErasure(msg(A.tenantId, "cancelled"));
    expect(await rows(A.tenantId)).toBe(before);
    expect(before).toBeGreaterThan(0);
  });

  // Re-review 2026-11-12, 1b: a provider error other than "not found" throws before any row
  // goes, so the references survive for the subscription's retry.
  it("a failed provider delete keeps every row for the retry", async () => {
    await community.requestClipUpload({ idempotencyKey: idem() }, { authData: A.headCoach });
    const before = await counts(A.tenantId);
    const receipts: TenantErasureHandledV1[] = [];
    fakeVideo.failDeletes = 1;
    await expect(
      eraseCommunityTenant(msg(A.tenantId, "due"), async (m) => receipts.push(m)),
    ).rejects.toThrow();
    fakeVideo.failDeletes = 0;
    expect(await counts(A.tenantId)).toEqual(before);
    expect(receipts).toEqual([]);
  });

  it("due erases this academy only, reports one receipt, and a redelivery is a no-op", async () => {
    // A's earlier edit went with its author's erasure above: edit a fresh post here (the owner's
    // erasure also dropped their rules acceptance).
    await acceptRules(A.owner);
    const fresh = await post(A.owner, A.rootPath, { body: "Edited before erasure" });
    await community.updatePost(
      { idempotencyKey: idem(), postId: fresh.id, body: "Edited before erasure (2)" },
      { authData: A.owner },
    );
    const other = await counts(B.tenantId);
    const before = await counts(A.tenantId);
    // The edit's version is there, and is counted (it used to read as 0 without the setting).
    expect(before.post_versions).toBeGreaterThan(0);
    expect(other.post_versions).toBeGreaterThan(0);
    const receipts: TenantErasureHandledV1[] = [];
    const capture = async (m: TenantErasureHandledV1) => receipts.push(m);
    await eraseCommunityTenant(msg(A.tenantId, "due"), capture);
    expect(await rows(A.tenantId)).toBe(0);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({
      version: 1,
      tenantId: A.tenantId,
      service: "community",
      dedupeKey: `erasure-handled:${A.tenantId}:community`,
      retained: [],
    });
    expect(receipts[0]!.deleted).toBeGreaterThanOrEqual(
      Object.values(before).reduce((a, b) => a + b, 0),
    );
    // A redelivery deletes nothing and reports the same receipt again.
    await eraseCommunityTenant(msg(A.tenantId, "due"), capture);
    expect(await rows(A.tenantId)).toBe(0);
    expect(receipts).toHaveLength(2);
    expect(receipts[1]).toMatchObject({ dedupeKey: receipts[0]!.dedupeKey, deleted: 0 });
    await onTenantErasure(msg(A.tenantId, "due"));
    expect(await counts(B.tenantId)).toEqual(other);
  });
});

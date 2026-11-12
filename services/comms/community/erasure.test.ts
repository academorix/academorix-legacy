import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { idem } from "../../lib/testing";
import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { TENANT_TABLES } from "./entities";
import { onTenantErasure } from "./erasure";
import { onAccountErased } from "./lifecycle";
import { getOrm } from "./orm";
import { communityWorld, post, setSetting, type CommunityWorld } from "./test-world";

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

const rows = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    let n = 0;
    for (const t of TENANT_TABLES)
      n += (await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`))[0]!.n;
    return n;
  });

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

  it("due erases this academy only, and a redelivery is a no-op", async () => {
    const other = await rows(B.tenantId);
    await onTenantErasure(msg(A.tenantId, "due"));
    expect(await rows(A.tenantId)).toBe(0);
    await onTenantErasure(msg(A.tenantId, "due"));
    expect(await rows(A.tenantId)).toBe(0);
    expect(await rows(B.tenantId)).toBe(other);
  });
});

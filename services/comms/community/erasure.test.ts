import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { community } from "~encore/clients";

import { idem } from "../../lib/testing";
import type { TenantErasureRequestedV1 } from "../../platform/tenancy/events";
import { TENANT_TABLES } from "./entities";
import { onTenantErasure } from "./erasure";
import { onAccountErased } from "./lifecycle";
import { getOrm } from "./orm";
import { communityWorld, post, type CommunityWorld } from "./test-world";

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

import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { activity } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { verifyQrToken } from "../services/secrets";
import { activityWorld, type ActivityWorld } from "../../../__tests__/test-world";

/*
 * Activity + record identity: display ids (sequence, resolve), QR tokens (issue, resolve,
 * revoke, forgery), and comments — replies, mentions, reactions, edit / delete / resolve / pin
 * and who may do each.
 */

let W: ActivityWorld;
const as = (authData: ActivityWorld["owner"]) => ({ authData });

beforeAll(async () => {
  W = await activityWorld("acta");
});

describe("display ids", () => {
  it("assigns a per-type sequence once, and resolves it back", async () => {
    const a1 = newPublicId("athlete");
    const a2 = newPublicId("athlete");
    const team = newPublicId("team");
    const first = await activity.recordRefs({ publicIds: [a1, team] }, as(W.owner));
    expect(first.refs.map((r) => r.displayId)).toEqual(["ATH-000001", "TEM-000001"]);
    const again = await activity.recordRefs({ publicIds: [a2, a1] }, as(W.coach));
    expect(again.refs.map((r) => r.displayId)).toEqual(["ATH-000002", "ATH-000001"]);
    expect(await activity.resolveRecordRef({ displayId: "ath-2" }, as(W.admin))).toEqual({
      type: "athlete",
      publicId: a2,
      displayId: "ATH-000002",
    });
    await expect(
      activity.resolveRecordRef({ displayId: "ATH-000099" }, as(W.owner)),
    ).rejects.toMatchObject({ code: "not_found" });
    // The internal lookup (import files) finds assigned ids only and never assigns one.
    const found = await activity.lookupRecordRefs(
      { displayIds: ["ATH-000002", "ath-1", "ATH-000777", "nope"] },
      as(W.owner),
    );
    expect(found.refs.map((r) => r.displayId).sort()).toEqual(["ATH-000001", "ATH-000002"]);
    expect(
      (await activity.lookupRecordRefs({ displayIds: ["ATH-000003"] }, as(W.owner))).refs,
    ).toEqual([]);
  });

  it("numbers a guardian (their user id) GRD-…, and resolves it back (12.28)", async () => {
    const guardian = newPublicId("user");
    const refs = await activity.recordRefs({ publicIds: [guardian] }, as(W.owner));
    expect(refs.refs).toEqual([{ type: "guardian", publicId: guardian, displayId: "GRD-000001" }]);
    expect(await activity.resolveRecordRef({ displayId: "grd-1" }, as(W.admin))).toEqual({
      type: "guardian",
      publicId: guardian,
      displayId: "GRD-000001",
    });
  });

  it("refuses ids that are not records", async () => {
    await expect(
      activity.recordRefs({ publicIds: [newPublicId("person")] }, as(W.owner)),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      activity.recordRefs({ publicIds: ["ath_not-a-real-id"] }, as(W.owner)),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("QR tokens", () => {
  it("issue → resolve → revoke; the token carries no record id", async () => {
    const id = newPublicId("athlete");
    const qr = await activity.issueRecordQr({ idempotencyKey: idem(), publicId: id }, as(W.owner));
    expect(qr.token).not.toContain(id);
    expect(qr.token.startsWith(qr.id)).toBe(true);
    expect(verifyQrToken(W.tenantId, qr.token)).toBe(qr.id);
    expect(await activity.resolveRecordQr({ token: qr.token }, as(W.coach))).toMatchObject({
      publicId: id,
      type: "athlete",
    });
    expect((await activity.recordQrTokens({ publicId: id }, as(W.admin))).tokens).toHaveLength(1);
    await activity.revokeRecordQr({ id: qr.id, idempotencyKey: idem() }, as(W.admin));
    await expect(activity.resolveRecordQr({ token: qr.token }, as(W.owner))).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await activity.recordQrTokens({ publicId: id }, as(W.admin))).tokens).toEqual([]);
  });

  it("a forged signature is not recognised; a coach can't issue", async () => {
    const qr = await activity.issueRecordQr(
      { idempotencyKey: idem(), publicId: newPublicId("team") },
      as(W.owner),
    );
    await expect(
      activity.resolveRecordQr({ token: `${qr.id}.AAAA${qr.token.slice(-10)}` }, as(W.owner)),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      activity.issueRecordQr(
        { idempotencyKey: idem(), publicId: newPublicId("team") },
        as(W.coach),
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});

describe("comments", () => {
  const athlete = newPublicId("athlete");
  const add = (who: ActivityWorld["owner"], body: string, extra: Record<string, unknown> = {}) =>
    activity.addComment(
      { entityType: "athlete", entityId: athlete, idempotencyKey: idem(), body, ...extra },
      as(who),
    );

  it("adds, replies, mentions only mentionable members, and pages newest first", async () => {
    const people = (await activity.mentionable({}, as(W.owner))).people;
    expect(people.map((p) => p.name)).toEqual(["Ali Admin", "Reem Owner"]);
    const stranger = newPublicId("user");
    const c = await add(
      W.owner,
      `@[Ali Admin](${W.admin.userID}) please check, cc @[X](${stranger})`,
    );
    expect(c.mentions).toEqual([{ userId: W.admin.userID, name: "Ali Admin" }]);
    expect(c.author.name).toBe("Reem Owner");
    const r = await add(W.admin, "Done.", { parentId: c.id });
    expect(r.parentId).toBe(c.id);
    await expect(add(W.owner, "nested", { parentId: r.id })).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await add(W.admin, "Second thread");
    const page = await activity.recordActivity(
      { entityType: "athlete", entityId: athlete, limit: 1 },
      as(W.owner),
    );
    expect(page.displayId).toMatch(/^ATH-\d{6}$/);
    expect(page.comments.map((x) => x.body)).toEqual(["Second thread"]);
    expect(page.nextCursor).not.toBeNull();
    const older = await activity.recordActivity(
      { entityType: "athlete", entityId: athlete, limit: 1, cursor: page.nextCursor! },
      as(W.owner),
    );
    expect(older.comments.map((x) => x.id)).toEqual([c.id]);
    expect(older.replies.map((x) => x.body)).toEqual(["Done."]);
    expect(older.nextCursor).toBeNull();
  });

  it("validates the body, the record type and the id", async () => {
    await expect(add(W.owner, "   ")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(add(W.owner, "x".repeat(4001))).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      activity.addComment(
        { entityType: "team", entityId: athlete, idempotencyKey: idem(), body: "x" },
        as(W.owner),
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      activity.addComment(
        { entityType: "medical", entityId: athlete, idempotencyKey: idem(), body: "x" },
        as(W.owner),
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("replays the same Idempotency-Key", async () => {
    const key = idem();
    const args = { entityType: "athlete", entityId: athlete, idempotencyKey: key, body: "Once" };
    const one = await activity.addComment(args, as(W.owner));
    const two = await activity.addComment(args, as(W.owner));
    expect(two.id).toBe(one.id);
  });

  it("edit is the author's; delete is the author's or an admin's; resolve and pin for all", async () => {
    const c = await add(W.admin, "Draft");
    await expect(
      activity.editComment({ id: c.id, idempotencyKey: idem(), body: "Hijack" }, as(W.owner)),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const edited = await activity.editComment(
      { id: c.id, idempotencyKey: idem(), body: "Final" },
      as(W.admin),
    );
    expect(edited).toMatchObject({ body: "Final", canEdit: true });
    expect(edited.editedAt).not.toBeNull();

    const pinned = await activity.setCommentState(
      { id: c.id, idempotencyKey: idem(), action: "pin" },
      as(W.owner),
    );
    expect(pinned.pinnedBy).toBe("Reem Owner");
    const page = await activity.recordActivity(
      { entityType: "athlete", entityId: athlete },
      as(W.admin),
    );
    expect(page.pinned.map((x) => x.id)).toEqual([c.id]);
    const resolved = await activity.setCommentState(
      { id: c.id, idempotencyKey: idem(), action: "resolve" },
      as(W.admin),
    );
    expect(resolved.resolvedAt).not.toBeNull();
    expect(
      (
        await activity.setCommentState(
          { id: c.id, idempotencyKey: idem(), action: "reopen" },
          as(W.admin),
        )
      ).resolvedAt,
    ).toBeNull();

    // The owner (an admin-level moderator) may delete someone else's comment.
    const gone = await activity.setCommentState(
      { id: c.id, idempotencyKey: idem(), action: "delete" },
      as(W.owner),
    );
    expect(gone).toMatchObject({ deleted: true, body: "", pinnedAt: null, canDelete: false });
    await expect(
      activity.editComment({ id: c.id, idempotencyKey: idem(), body: "Back" }, as(W.admin)),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("reactions: a fixed set, one per user × emoji, on / off idempotent", async () => {
    const c = await add(W.owner, "React to me");
    const set = (who: ActivityWorld["owner"], emoji: string, on: boolean) =>
      activity.setReaction({ id: c.id, idempotencyKey: idem(), emoji, on }, as(who));
    // Two concurrent toggles of the same reaction both succeed and leave one row.
    await Promise.all([set(W.owner, "👍", true), set(W.owner, "👍", true)]);
    await set(W.owner, "👍", true);
    const r = await set(W.admin, "👍", true);
    expect(r.reactions).toEqual([{ emoji: "👍", count: 2, mine: true }]);
    expect((await set(W.admin, "👍", false)).reactions).toEqual([
      { emoji: "👍", count: 1, mine: false },
    ]);
    await expect(set(W.owner, "🤡", true)).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a coach (no workspace) can't read or write Activity", async () => {
    await expect(
      activity.recordActivity({ entityType: "athlete", entityId: athlete }, as(W.coach)),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(add(W.coach, "hi")).rejects.toMatchObject({ code: "permission_denied" });
    await expect(activity.mentionable({}, as(W.coach))).rejects.toMatchObject({
      code: "permission_denied",
    });
  });

  it("a branch-limited admin can't reach Activity (records may sit in another branch)", async () => {
    const branchAdmin = authAs({
      tenantID: W.tenantId,
      userID: newPublicId("user"),
      grants: [grant("admin", `${W.rootPath}.branch_a`)],
    });
    await expect(
      activity.recordActivity({ entityType: "athlete", entityId: athlete }, as(branchAdmin)),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(add(branchAdmin, "hi")).rejects.toMatchObject({ code: "permission_denied" });
  });
});

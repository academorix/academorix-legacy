import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { activity } from "~encore/clients";

import { authAs, grant, idem } from "../../../../lib/testing";
import { CommentRow, ReactionRow, RecordQrRow, RecordRefRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { activityWorld, type ActivityWorld } from "./test-world";

/*
 * Tenant isolation: academy B sees none of academy A's comments, display ids or QR codes —
 * list / get / update / delete answer empty or not_found — and RLS fails closed without the
 * tenant set.
 */

let A: ActivityWorld;
let B: ActivityWorld;
const athlete = newPublicId("athlete");
const team = newPublicId("team");
let commentId = "";
let qr = { id: "", token: "" };
let displayId = "";

beforeAll(async () => {
  A = await activityWorld("actiso");
  B = await activityWorld("actisob");
  commentId = (
    await activity.addComment(
      { entityType: "athlete", entityId: athlete, idempotencyKey: idem(), body: "A's note" },
      { authData: A.owner },
    )
  ).id;
  await activity.setReaction(
    { id: commentId, idempotencyKey: idem(), emoji: "👍", on: true },
    { authData: A.owner },
  );
  const q = await activity.issueRecordQr(
    { idempotencyKey: idem(), publicId: team },
    { authData: A.owner },
  );
  qr = { id: q.id, token: q.token };
  displayId = q.displayId;
});

describe("isolation", () => {
  const asB = () => ({ authData: B.owner });

  it("B reads none of A's activity on the same record id", async () => {
    const page = await activity.recordActivity({ entityType: "athlete", entityId: athlete }, asB());
    expect(page.comments).toEqual([]);
    expect(page.pinned).toEqual([]);
  });

  it("B can't edit, resolve, delete or react to A's comment (not_found)", async () => {
    await expect(
      activity.editComment({ id: commentId, idempotencyKey: idem(), body: "x" }, asB()),
    ).rejects.toMatchObject({ code: "not_found" });
    for (const action of ["resolve", "pin", "delete"])
      await expect(
        activity.setCommentState({ id: commentId, idempotencyKey: idem(), action }, asB()),
      ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      activity.setReaction({ id: commentId, idempotencyKey: idem(), emoji: "👍", on: true }, asB()),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      activity.addComment(
        {
          entityType: "athlete",
          entityId: athlete,
          idempotencyKey: idem(),
          body: "reply",
          parentId: commentId,
        },
        asB(),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("A's display ids and QR codes mean nothing in B", async () => {
    expect(displayId).toBe("TEM-000001");
    await expect(activity.resolveRecordRef({ displayId }, asB())).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(activity.resolveRecordQr({ token: qr.token }, asB())).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      activity.revokeRecordQr({ id: qr.id, idempotencyKey: idem() }, asB()),
    ).rejects.toMatchObject({ code: "not_found" });
    expect((await activity.recordQrTokens({ publicId: team }, asB())).tokens).toEqual([]);
    // B numbers the same record id in its own sequence.
    expect((await activity.recordRefs({ publicIds: [athlete] }, asB())).refs[0]!.displayId).toBe(
      "ATH-000001",
    );
  });

  it("a member of another academy holding A's user id still sees nothing", async () => {
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    const page = await activity.recordActivity(
      { entityType: "athlete", entityId: athlete },
      { authData: other },
    );
    expect(page.comments).toEqual([]);
  });

  it("RLS fails closed: without the tenant set, no rows", async () => {
    const orm = await getOrm();
    const conn = orm.em.fork().getConnection();
    for (const table of [
      "activity_comments",
      "activity_reactions",
      "record_refs",
      "record_qr_tokens",
    ]) {
      const rows = await conn.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
      expect(rows[0]!.n, table).toBe("0");
    }
    const mine = await withTenant(orm, { tenantID: A.tenantId }, async (em) => ({
      comments: await em.count(CommentRow, {}),
      reactions: await em.count(ReactionRow, {}),
      refs: await em.count(RecordRefRow, {}),
      qr: await em.count(RecordQrRow, {}),
    }));
    expect(mine.comments).toBeGreaterThan(0);
    expect(mine.reactions).toBeGreaterThan(0);
    expect(mine.refs).toBeGreaterThan(0);
    expect(mine.qr).toBeGreaterThan(0);
  });

  it("app_sessions: B's report sees none of A's sessions; RLS fails closed", async () => {
    await activity.appPing({ surface: "mobile" }, { authData: A.owner });
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const mid = new Date(Date.now() - 3_600_000).toISOString();
    const a = await activity.appActiveForReports({ tenantId: A.tenantId, since, mid });
    expect(a.current).toContain(A.owner.userID);
    const b = await activity.appActiveForReports({ tenantId: B.tenantId, since, mid });
    expect(b.current).toEqual([]);
    expect(b.previous).toEqual([]);

    const orm = await getOrm();
    const count = (em: EntityManager) =>
      em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM app_sessions`);
    expect((await withTenant(orm, { tenantID: B.tenantId }, count))[0]!.n).toBe("0");
    expect((await count(orm.em.fork()))[0]!.n).toBe("0");
    const inA = Number((await withTenant(orm, { tenantID: A.tenantId }, count))[0]!.n);
    expect(inA).toBe(1);

    // The same user id pinging inside B writes to B only; A's rows are unchanged.
    const other = authAs({
      tenantID: B.tenantId,
      userID: A.owner.userID,
      grants: [grant("owner", B.rootPath)],
    });
    await activity.appPing({ surface: "web" }, { authData: other });
    expect(Number((await withTenant(orm, { tenantID: A.tenantId }, count))[0]!.n)).toBe(inA);
    expect((await withTenant(orm, { tenantID: B.tenantId }, count))[0]!.n).toBe("1");
  });

  it("app_sessions: an unknown surface is refused", async () => {
    await expect(
      activity.appPing({ surface: "toaster" as never }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

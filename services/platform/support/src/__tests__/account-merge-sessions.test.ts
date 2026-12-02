import { randomUUID } from "node:crypto";

import { newPublicId, withGlobal } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { AccountGrantRow, ImpersonationSessionRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { MERGE_SESSION_END_REASON } from "../modules/support/functions/account-merge-sessions";
import { onAccountMerged } from "../modules/support/listeners/account-merged.listener";

/*
 * ACA-3117 (CTO triage): an account merge ends every open support session of the merged account B
 * at once (not after its grant's 72 hours), whichever side B is on; the kept account A's sessions and
 * everyone else's stay. Encore + DB (`encore test`; not run on the box). The rows are written
 * directly: account grants with no origin academy, so no audit line is due (the line itself:
 * account-merge-sessions-rule.test.ts).
 */
describe("account merge: support sessions end", () => {
  const A = newPublicId("user");
  const B = newPublicId("user");
  const X = newPublicId("user");
  const M = newPublicId("user");
  const sessions = { bMember: "", bOperator: "", aMember: "", other: "" };

  async function open(operator: string, member: string): Promise<string> {
    const grantId = newPublicId("supportGrant");
    const id = newPublicId("impersonationSession");
    const now = new Date();
    const later = new Date(now.getTime() + 4 * 3_600_000);
    await withGlobal(await getOrm(), async (em) => {
      em.create(AccountGrantRow, {
        id: grantId as never,
        grantorUserId: member as never,
        grantorName: "Member",
        originTenantId: null,
        originRootPath: null,
        reason: "A merge test grant",
        special: false,
        hours: 4,
        status: "active",
        createdAt: now,
        expiresAt: later,
        endedAt: null,
        endedBy: null,
      });
      em.create(ImpersonationSessionRow, {
        id: id as never,
        grantId: grantId as never,
        grantKind: "account",
        tenantId: null,
        rootPath: null,
        operatorUserId: operator as never,
        operatorName: "Operator",
        memberUserId: member as never,
        memberName: "Member",
        special: false,
        status: "active",
        startedAt: now,
        expiresAt: later,
        endedAt: null,
        endReason: null,
      });
      await em.flush();
    });
    return id;
  }

  const live = async (id: string) =>
    (await support.impersonationContext({ impersonationId: id })).active;

  const row = async (id: string) =>
    withGlobal(await getOrm(), (em) =>
      em.findOneOrFail(ImpersonationSessionRow, { id: id as never }),
    );

  const merged = () => ({
    version: 1 as const,
    mergeId: randomUUID(),
    keptUserId: A,
    mergedUserId: B,
    tenantIds: [],
    mergedAt: new Date().toISOString(),
  });

  beforeAll(async () => {
    sessions.bMember = await open(X, B);
    sessions.bOperator = await open(B, M);
    sessions.aMember = await open(X, A);
    sessions.other = await open(X, M);
  });

  it("ends B's sessions as member and as operator at the merge; A's and others' stay", async () => {
    for (const id of Object.values(sessions)) expect(await live(id)).toBe(true);
    const r = await onAccountMerged(merged());
    expect(r.sessionsEnded).toBe(2);
    for (const id of [sessions.bMember, sessions.bOperator]) {
      expect(await live(id)).toBe(false);
      expect(await row(id)).toMatchObject({ status: "ended", endReason: MERGE_SESSION_END_REASON });
    }
    for (const id of [sessions.aMember, sessions.other]) {
      expect(await live(id)).toBe(true);
      expect(await row(id)).toMatchObject({ status: "active", endReason: null });
    }
  });

  it("a redelivery ends nothing more", async () => {
    expect((await onAccountMerged(merged())).sessionsEnded).toBe(0);
    expect(await live(sessions.aMember)).toBe(true);
  });
});

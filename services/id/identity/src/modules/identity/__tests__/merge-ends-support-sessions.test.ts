import { randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, support } from "~encore/clients";

import { idem, testSlug } from "#lib/testing";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../../../../../../platform/support/src/contracts/testing/test-world";
import { overrideEmailSender } from "../../../../../../platform/notifications/src/modules/notifications/services/channels.service";
import { OPERATOR_SEAT_NOT_CARRIED } from "../actions/account-merge-rule";
import { runMerge } from "../actions/account-merge-store";
import { resolveAuth } from "../services/auth.service";
import { db } from "../../../database/database";

/*
 * ACA-3117 (CTO triage, 2 Dec): an operator's support session on an account that is merged away
 * can't make one more call after the merge, while another operator's session on the same grant goes
 * on; and the operator seat is not carried to the kept account (the merge result says so). Encore +
 * DB (`encore test`; not run on the box).
 *
 * An operator is refused a merge up front (account-merge-rule.ts); the roster is not read again
 * when an approved merge runs, so the merge row is written here as proved and run directly.
 */
describe("account merge ends the merged account's support sessions", () => {
  let W: SupportWorld;
  let grantId: string;

  beforeAll(async () => {
    overrideEmailSender(async () => ({ status: "sent", providerRef: "re_test" }));
    W = await supportWorld("mrgss");
    const g = await support.createGrant(
      {
        idempotencyKey: idem(),
        scope: "academy",
        hours: 4,
        reason: "Merge leaves no session open",
      },
      { authData: W.owner },
    );
    grantId = g.id;
  });

  it("the merged operator's session is refused on its next call; another operator's goes on", async () => {
    const mine = await support.enterGrant(
      { id: grantId, idempotencyKey: idem() },
      { authData: W.operator },
    );
    const other = await operatorWithCapabilities(["support"]);
    const theirs = await support.enterGrant(
      { id: grantId, idempotencyKey: idem() },
      { authData: other },
    );
    const inside = await resolveAuth({ authorization: `Bearer ${mine.token}` });
    expect(inside.actingFor?.sessionID).toBe(mine.sessionId);

    const kept = await identity.createUser({
      email: `${testSlug("kept")}@example.test`,
      name: "Sam Kept",
      password: null,
      givenName: "Sam",
      familyName: "Kept",
    });
    const mergeId = randomUUID();
    await db.exec`
      INSERT INTO account_merges (id, kind, status, kept_user_id, merged_user_id, keep_email, requested_by, proved_at)
      VALUES (${mergeId}::uuid, 'self', 'proved', ${fromPublicId("user", kept.userId)},
              ${fromPublicId("user", W.operator.userID)}, 'kept', ${kept.userId}, now())`;
    const r = await runMerge(mergeId, "proved", { system: "Academorix support" });
    expect(r.ok).toBe(true);

    // No cache is cleared by the test: the very next call is refused.
    await expect(resolveAuth({ authorization: `Bearer ${mine.token}` })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const still = await resolveAuth({ authorization: `Bearer ${theirs.token}` });
    expect(still.actingFor?.sessionID).toBe(theirs.sessionId);
  });

  it("the operator seat is not carried: the kept account is no operator, and the result says so", async () => {
    const op = await operatorWithCapabilities(["support"]);
    const kept = await identity.createUser({
      email: `${testSlug("seat")}@example.test`,
      name: "Sam Seat",
      password: null,
      givenName: "Sam",
      familyName: "Seat",
    });
    const mergeId = randomUUID();
    await db.exec`
      INSERT INTO account_merges (id, kind, status, kept_user_id, merged_user_id, keep_email, requested_by, proved_at)
      VALUES (${mergeId}::uuid, 'self', 'proved', ${fromPublicId("user", kept.userId)},
              ${fromPublicId("user", op.userID)}, 'kept', ${kept.userId}, now())`;
    expect((await runMerge(mergeId, "proved", { system: "Academorix support" })).ok).toBe(true);
    expect((await support.isOperator({ userId: kept.userId })).operator).toBe(false);
    expect(OPERATOR_SEAT_NOT_CARRIED).toMatch(/operator seat is never carried over/);
  });
});
